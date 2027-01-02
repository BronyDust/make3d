import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  Suspense,
  useState,
  useSyncExternalStore,
} from "react";
import { Canvas, useThree, useFrame } from "@react-three/fiber/legacy";
import { OrbitControls } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three/examples/jsm/controls/OrbitControls.js";
import * as THREE from "three";
import { SimpleEnvironment } from "@/components/previews/environment-presets";
import type { EnvironmentPresetName } from "@/lib/types";
import { EffectComposer, type EffectSpec } from "./effect-composer";
import {
  BlendFunction,
  BloomEffect,
  BrightnessContrastEffect,
  ChromaticAberrationEffect,
  HueSaturationEffect,
  NoiseEffect,
} from "postprocessing";
import { MODEL_FACE_ROTATION, SVGModel } from "./svg-model";
import { useEditorStore } from "@/lib/store";
import {
  PLATE_LIGHT_SHADER,
  setLightDiffusion,
  setLightReflex,
} from "@/lib/light-diffusion";
import { memoryManager } from "@/lib/memory-manager";
import { acquirePcssShadow } from "@/lib/shadow-pcss";
import { clampTimelineDuration, quantizeTimelineTime } from "@/lib/keyframes";
import { applySampledValues } from "@/lib/animatable-params";
import { exportRenderBridge } from "@/lib/webm-exporter";

// Stable no-op subscription for useSyncExternalStore-based client detection
const subscribeNoop = () => () => {};

// Detect Safari mobile for performance optimizations
const isSafariMobile = (): boolean => {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  const isSafari = /Safari/.test(ua) && !/Chrome/.test(ua) && !/Edge/.test(ua);
  const isMobileDevice = /iPhone|iPad|iPod/.test(ua) || window.innerWidth < 768;
  return isSafari && isMobileDevice;
};

export interface ModelPreviewProps {
  svgData: string;
  modelGroupRef: React.RefObject<THREE.Group | null>;
  modelRef: React.RefObject<THREE.Group | null>;
  isMobile: boolean;
  canvasRef?: React.RefObject<HTMLCanvasElement | null>;
  onLoadStart?: () => void;
  onLoadComplete?: () => void;
  onError?: (error: Error) => void;
}

// string in the format #ffffff or #ffffff00
// output alpha from 0 to 1, or undefined if color has no alpha
const hexaToAlpha = (color: string) => {
  if (color.length < 9) return undefined;
  const alpha = color.slice(7, 9);
  return parseInt(alpha, 16) / 255;
};

const colorPart = (color: string) => {
  return color.slice(0, 7);
};

const CustomBackground = () => {
  const { gl, scene, camera } = useThree();

  const backgroundColor = useEditorStore((state) => state.backgroundColor);
  const useBloom = useEditorStore((state) => state.useBloom);

  useEffect(() => {
    const bg = backgroundColor || "#000000";
    const alpha = hexaToAlpha(bg);
    if (!useBloom) {
      // eslint-disable-next-line react-hooks/immutability -- R3F live renderer
      gl.autoClear = true;
    }

    gl.setClearColor(colorPart(bg), alpha);
    gl.render(scene, camera);
  }, [gl, scene, camera, backgroundColor, useBloom]);

  return null;
};

// Controls renderer toneMappingExposure from store
function ExposureController() {
  const { gl } = useThree();
  const exposure = useEditorStore((s) => s.exposure);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/immutability -- R3F live renderer
    gl.toneMappingExposure = exposure;
  }, [gl, exposure]);
  return null;
}

// Mobile's starting view sits slightly above the equator: position (0, 20, 180)
const MOBILE_START_POLAR = Math.acos(20 / Math.hypot(20, 180));

// Controls camera FOV, places the camera from its stored spherical settings,
// mirrors live camera movement (drag, zoom, autoRotate) back into the store,
// and handles reset requests
function CameraController({
  orbitRef,
  isMobile,
}: {
  orbitRef: React.RefObject<OrbitControlsImpl | null>;
  isMobile: boolean;
}) {
  const { camera } = useThree();
  const fov = useEditorStore((s) => s.cameraFov);
  const resetKey = useEditorStore((s) => s.cameraResetKey);
  const targetX = useEditorStore((s) => s.cameraTargetX);
  const targetY = useEditorStore((s) => s.cameraTargetY);
  const distance = useEditorStore((s) => s.cameraDistance);
  const azimuth = useEditorStore((s) => s.cameraAzimuth);
  const polar = useEditorStore((s) => s.cameraPolar);
  const firstRun = useRef(true);
  const initialRun = useRef(true);
  // Throttles store write-backs from the controls' change event (~10 Hz)
  const lastSync = useRef(0);
  const applying = useRef(false);

  useEffect(() => {
    if (camera instanceof THREE.PerspectiveCamera) {
      // eslint-disable-next-line react-hooks/immutability -- R3F live camera
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }, [camera, fov]);

  // Place the camera from its stored settings: spherical coordinates around
  // the look-at point (target X/Y at depth 0). Azimuth wraps around the
  // vertical axis, polar tilts from it.
  useEffect(() => {
    // On mount, adopt the Canvas's device-specific starting view into the
    // store (mobile starts slightly above and farther out), then let the
    // store values below place the camera.
    if (initialRun.current) {
      initialRun.current = false;
      if (isMobile) {
        const store = useEditorStore.getState();
        store.setCameraPolar(MOBILE_START_POLAR);
        store.setCameraDistance(180);
        return;
      }
    }
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    applying.current = true;
    const sinPolar = Math.sin(polar);
    camera.position.set(
      targetX + distance * sinPolar * Math.sin(azimuth),
      targetY + distance * Math.cos(polar),
      distance * sinPolar * Math.cos(azimuth),
    );
    if (orbitRef.current) {
      orbitRef.current.target.set(targetX, targetY, 0);
      orbitRef.current.update();
    }
    camera.updateProjectionMatrix();
    applying.current = false;
  }, [camera, orbitRef, targetX, targetY, distance, azimuth, polar, isMobile]);

  // Mirror the controls' live state (user drags, zoom, autoRotate) into the
  // store so the CAMERA section always shows the current view. Throttled to
  // avoid a store update on every frame.
  useEffect(() => {
    const controls = orbitRef.current;
    if (!controls) return;
    const sync = () => {
      if (applying.current) return;
      // During timeline playback the camera is keyframe-driven; writing the
      // controls' state back would fight the animation
      if (useEditorStore.getState().isTimelinePlaying) return;
      const now = performance.now();
      if (now - lastSync.current < 100) return;
      lastSync.current = now;
      const store = useEditorStore.getState();
      store.setCameraAzimuth(controls.getAzimuthalAngle());
      store.setCameraPolar(controls.getPolarAngle());
      store.setCameraDistance(camera.position.distanceTo(controls.target));
    };
    controls.addEventListener("change", sync);
    return () => controls.removeEventListener("change", sync);
  }, [orbitRef, camera]);

  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const store = useEditorStore.getState();
    store.setCameraTargetX(0);
    store.setCameraTargetY(0);
    store.setCameraAzimuth(0);
    store.setCameraPolar(isMobile ? MOBILE_START_POLAR : Math.PI / 2);
    store.setCameraDistance(isMobile ? 180 : 150);
    if (orbitRef.current && typeof orbitRef.current.reset === "function") {
      orbitRef.current.reset();
    }
  }, [resetKey, isMobile, orbitRef]);

  return null;
}

// The scene's single light source: a point light on a sphere around the
// model's centre. Offsets are radial angles in degrees — X rotates the light
// around the vertical axis, Y lifts or lowers it
const DEG = Math.PI / 180;

// PCSS renders the shadows: the penumbra grows with the distance between
// the receiver and the occluder, so the shadow is sharp at the contact and
// spreads into a long smooth fade. size/samples are baked into the GLSL —
// changing them recompiles every material and restarts the render, so
// ShadowSoftnessController debounces the SHADOW SOFTNESS slider first
const PCSS_SHADOW_SAMPLES = 17;
const SHADOW_SOFTNESS_DEBOUNCE_MS = 300;

// Store softness 0–1 → PCSS penumbra size: 0 keeps a crisp contact edge,
// 1 is a very wide fade
export const shadowSoftnessToSize = (softness: number) => 2 + softness * 58;

// Shared by the main viewport and the crop modal so both stay WYSIWYG.
// Own patch (not drei's SoftShadows) because drei only hooks `getShadow`
// (directional/spot) while our light is a point light — see shadow-pcss.ts
export function ShadowSoftnessController() {
  const softness = useEditorStore((s) => s.lightShadowSoftness);
  const [applied, setApplied] = useState(softness);
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);

  useEffect(() => {
    const t = setTimeout(
      () => setApplied(softness),
      SHADOW_SOFTNESS_DEBOUNCE_MS,
    );
    return () => clearTimeout(t);
  }, [softness]);

  useEffect(() => {
    // ref-counted singleton: the main viewport and the crop modal share one
    // global chunk patch (double-patching breaks the shader compile)
    return acquirePcssShadow(
      gl,
      scene,
      camera,
      shadowSoftnessToSize(applied),
      PCSS_SHADOW_SAMPLES,
    );
  }, [applied, gl, scene, camera]);

  return null;
}

export function LightController() {
  const color = useEditorStore((s) => s.lightColor);
  const intensity = useEditorStore((s) => s.lightIntensity);
  const distance = useEditorStore((s) => s.lightDistance);
  const offsetX = useEditorStore((s) => s.lightOffsetX);
  const offsetY = useEditorStore((s) => s.lightOffsetY);
  const diffusion = useEditorStore((s) => s.lightDiffusion);

  useEffect(() => {
    setLightDiffusion(diffusion);
  }, [diffusion]);

  const position = useMemo(() => {
    const ax = offsetX * DEG;
    const ay = offsetY * DEG;
    return [
      Math.sin(ax) * Math.cos(ay) * distance,
      Math.sin(ay) * distance,
      Math.cos(ax) * Math.cos(ay) * distance,
    ] as [number, number, number];
  }, [distance, offsetX, offsetY]);

  // Reflex: a fill mirrored around the key light (see light-diffusion.ts)
  const keyDir = useMemo(
    () => position.map((v) => v / distance) as [number, number, number],
    [position, distance],
  );
  useEffect(() => {
    setLightReflex(
      new THREE.Vector3(...keyDir),
      new THREE.Color(color),
      intensity,
    );
  }, [keyDir, color, intensity]);

  return (
    <pointLight
      position={position}
      intensity={intensity}
      color={color}
      decay={0}
      castShadow
      shadow-mapSize-width={2048}
      shadow-mapSize-height={2048}
      shadow-camera-near={0.5}
      shadow-camera-far={1000}
      // No depth bias on purpose: three ≥ 0.188 compares point-light
      // shadows in the face camera's non-linear depth, where the plate sits
      // only ~0.0003 in front of the model at lightDistance 148 (less the
      // further the light is) — a bias of that size erases the shadow.
      // Self-shadowing is handled by the normal bias alone
      shadow-bias={0}
      shadow-normalBias={1.5}
    />
  );
}

// Drives keyframe playback: advances the timeline clock each frame while
// playing and applies the sampled parameter values through the animatable
// registry. Also applies sampled values when the playhead is scrubbed
// (timelineTime changes while paused)
export function TimelineController() {
  const timelineTime = useEditorStore((s) => s.timelineTime);
  const isTimelinePlaying = useEditorStore((s) => s.isTimelinePlaying);
  // Raw (unquantized) clock: quantizing the accumulated value each frame
  // would stall playback whenever the frame delta is smaller than the
  // quantum (round(0.016 / 0.1) = 0 forever)
  const rawTimeRef = useRef(timelineTime);

  // Keep the clock in a ref so playback never re-renders on its own; the
  // store write per frame is what updates the playhead UI
  useEffect(() => {
    rawTimeRef.current = timelineTime;
  }, [timelineTime]);

  const applySampled = useCallback(
    () => applySampledValues(useEditorStore.getState().timelineTime),
    [],
  );

  // Scrubbing: when paused, any playhead change re-applies sampled values
  useEffect(() => {
    if (!isTimelinePlaying) applySampled();
  }, [timelineTime, isTimelinePlaying, applySampled]);

  useFrame((_, delta) => {
    if (!isTimelinePlaying) return;
    const store = useEditorStore.getState();
    const duration = clampTimelineDuration(store.timelineDuration);
    let raw = rawTimeRef.current + delta;
    if (raw >= duration) raw = 0; // loop
    rawTimeRef.current = raw;
    // The animation itself is sampled at the RAW time — the quantum only
    // applies to the playhead display, otherwise the scene would visibly
    // step at the quantum instead of moving smoothly
    applySampledValues(raw);
    // The playhead UI snaps to the quantum; only write the store when the
    // snapped value changes (roughly every 6th frame at a 0.1 s quantum)
    const next = quantizeTimelineTime(raw);
    if (next !== store.timelineTime) store.setTimelineTime(next);
  });
  return null;
}

// Exposes the offline WebM renderer a way to render any timeline time through
// this canvas: sets the time, applies the sampled keyframe values, and lets
// r3f's render loop draw the committed state (the exporter waits for that)
function ExportRenderer() {
  const { gl } = useThree();
  useEffect(() => {
    exportRenderBridge.current = (time: number) => {
      const store = useEditorStore.getState();
      store.setTimelineTime(time);
      applySampledValues(time);
      return gl.domElement;
    };
    return () => {
      exportRenderBridge.current = null;
    };
  }, [gl]);
  return null;
}

// Exact bounds of a mesh's geometry expressed in the plate's frame.
// Computed from vertices and cached on the geometry together with the
// transform used: both the mesh and the plate live under the model group,
// so the result does not depend on the group's own rotation or position and
// is only recomputed when the mesh moves relative to the plate.
const _matrix = new THREE.Matrix4();
const _vertex = new THREE.Vector3();
const meshBoundsInPlateFrame = (mesh: THREE.Mesh, plate: THREE.Object3D) => {
  const geometry = mesh.geometry;
  _matrix.copy(plate.matrixWorld).invert().multiply(mesh.matrixWorld);
  const cached = geometry.userData.plateBounds as
    { matrix: THREE.Matrix4; bounds: THREE.Box3 } | undefined;
  if (cached && cached.matrix.equals(_matrix)) return cached.bounds;

  const bounds = new THREE.Box3();
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    _vertex.fromBufferAttribute(position, i).applyMatrix4(_matrix);
    bounds.expandByPoint(_vertex);
  }
  geometry.userData.plateBounds = { matrix: _matrix.clone(), bounds };
  return bounds;
};

// Infinite wall flush against the model's back; it lives inside the model
// group so it turns with it, and is yawed like the extruded shape so it is
// parallel to that shape's back face. The camera passes straight through it
// (no collision), so it is rendered double-sided
export function Plate({
  groupRef,
}: {
  groupRef: React.RefObject<THREE.Group | null>;
}) {
  const pivotRef = useRef<THREE.Group>(null);
  const meshRef = useRef<THREE.Mesh>(null);
  const box = useMemo(() => new THREE.Box3(), []);

  const distance = useEditorStore((s) => s.plateDistance);
  const roughness = useEditorStore((s) => s.plateRoughness);
  const metalness = useEditorStore((s) => s.plateMetalness);
  const clearcoat = useEditorStore((s) => s.plateClearcoat);
  const envMapIntensity = useEditorStore((s) => s.plateEnvMapIntensity);
  const useCustomColor = useEditorStore((s) => s.plateUseCustomColor);
  const customColor = useEditorStore((s) => s.plateCustomColor);
  const useEnvironment = useEditorStore((s) => s.useEnvironment);

  // The model's bounds change with material loading and geometry edits,
  // so track its back face every frame (in the group's own frame)
  useFrame(() => {
    const g = groupRef.current;
    const pivot = pivotRef.current;
    const mesh = meshRef.current;
    if (!g || !pivot || !mesh) return;
    g.updateWorldMatrix(true, true);
    box.makeEmpty();
    g.traverse((object) => {
      if (object instanceof THREE.Mesh && object !== mesh) {
        box.union(meshBoundsInPlateFrame(object, pivot));
      }
    });
    if (box.isEmpty()) return;
    mesh.position.z = box.min.z - distance;
    mesh.position.y = (box.min.y + box.max.y) / 2;
  });

  return (
    <group ref={pivotRef} rotation={[0, MODEL_FACE_ROTATION, 0]}>
      <mesh ref={meshRef} receiveShadow>
        <planeGeometry args={[4000, 4000]} />
        <meshPhysicalMaterial
          {...PLATE_LIGHT_SHADER}
          color={useCustomColor ? customColor : "#ffffff"}
          roughness={Math.max(0.01, roughness)}
          // A custom color is a coat of paint: a fully metallic surface has no
          // diffuse term, so the light and the cast shadow would be invisible
          metalness={useCustomColor ? 0 : metalness}
          clearcoat={clearcoat}
          clearcoatRoughness={Math.max(
            0.01,
            clearcoat > 0 ? roughness * 0.3 : 0.01,
          )}
          reflectivity={useCustomColor ? 0.5 : metalness > 0.5 ? 1.0 : 0.5}
          envMapIntensity={Math.max(
            0.1,
            useEnvironment ? envMapIntensity : 0.2,
          )}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}

// The editor's post-processing stack (bloom, chromatic aberration, film
// grain, contrast/saturation), driven by the store. Shared with the crop
// export modal so both canvases render the same look
export function EditorEffects({
  isMobile,
  isSafariMobileDevice,
}: {
  isMobile: boolean;
  isSafariMobileDevice: boolean;
}) {
  const useBloom = useEditorStore((state) => state.useBloom);
  const bloomIntensity = useEditorStore((state) => state.bloomIntensity);
  const bloomMipmapBlur = useEditorStore((state) => state.bloomMipmapBlur);
  const ppBloomEnabled = useEditorStore((s) => s.ppBloomEnabled);
  const ppBloomStrength = useEditorStore((s) => s.ppBloomStrength);
  const ppChromaticEnabled = useEditorStore((s) => s.ppChromaticEnabled);
  const ppChromaticOffset = useEditorStore((s) => s.ppChromaticOffset);
  const ppFilmEnabled = useEditorStore((s) => s.ppFilmEnabled);
  const ppFilmIntensity = useEditorStore((s) => s.ppFilmIntensity);
  const contrast = useEditorStore((s) => s.contrast);
  const saturation = useEditorStore((s) => s.saturation);

  const chromaticOffset = useMemo(
    () => new THREE.Vector2(ppChromaticOffset, ppChromaticOffset),
    [ppChromaticOffset],
  );

  return useMemo(() => {
    // Disable EffectComposer entirely on Safari mobile to prevent freezing
    if (isSafariMobileDevice) {
      return null;
    }

    const msaaSamples = isMobile ? 4 : 8;
    const effects: EffectSpec[] = [];
    if (useBloom) {
      effects.push({
        key: "bloom-main",
        effect: BloomEffect,
        props: {
          intensity: bloomIntensity * 0.8,
          luminanceThreshold: 0.9,
          luminanceSmoothing: 0.3,
          mipmapBlur: bloomMipmapBlur,
          radius: 0.4,
        },
      });
    }
    if (ppBloomEnabled) {
      effects.push({
        key: "bloom-pp",
        effect: BloomEffect,
        props: {
          intensity: ppBloomStrength,
          luminanceThreshold: 0.6,
          luminanceSmoothing: 0.4,
          mipmapBlur: true,
          radius: 0.7,
        },
      });
    }
    if (ppChromaticEnabled) {
      effects.push({
        key: "chromatic",
        effect: ChromaticAberrationEffect,
        options: { radialModulation: false, modulationOffset: 0 },
        props: { offset: chromaticOffset },
      });
    }
    if (ppFilmEnabled) {
      effects.push({
        key: "noise",
        effect: NoiseEffect,
        options: { blendFunction: BlendFunction.OVERLAY, premultiply: true },
        props: { "blendMode-opacity-value": ppFilmIntensity },
      });
    }
    effects.push({
      key: "brightness-contrast",
      effect: BrightnessContrastEffect,
      props: { brightness: 0, contrast: contrast - 1 },
    });
    effects.push({
      key: "hue-saturation",
      effect: HueSaturationEffect,
      props: { hue: 0, saturation: saturation - 1 },
    });

    return <EffectComposer effects={effects} multisampling={msaaSamples} />;
  }, [
    useBloom,
    bloomIntensity,
    bloomMipmapBlur,
    ppBloomEnabled,
    ppBloomStrength,
    ppChromaticEnabled,
    chromaticOffset,
    ppFilmEnabled,
    ppFilmIntensity,
    contrast,
    saturation,
    isMobile,
    isSafariMobileDevice,
  ]);
}

// Helper to attach context lost/restored listeners (Mindful Chase best-practice)
function WebGLContextEvents() {
  const { gl } = useThree();

  useEffect(() => {
    const canvas = gl.domElement;

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      console.warn("WebGL context lost – attempting cleanup and restore...");
      memoryManager.scheduleCleanup();
    };

    const handleContextRestored = () => {
      console.info("WebGL context restored");
    };

    canvas.addEventListener("webglcontextlost", handleContextLost, false);
    canvas.addEventListener(
      "webglcontextrestored",
      handleContextRestored,
      false,
    );

    return () => {
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      canvas.removeEventListener("webglcontextrestored", handleContextRestored);
    };
  }, [gl]);

  return null;
}

// Component to capture the canvas reference
function CanvasCapture({
  canvasRef,
}: {
  canvasRef?: React.RefObject<HTMLCanvasElement | null>;
}) {
  const { gl } = useThree();

  useEffect(() => {
    if (canvasRef && gl.domElement) {
      canvasRef.current = gl.domElement;
    }
  }, [gl.domElement, canvasRef]);

  return null;
}

export const ModelPreview = React.memo<ModelPreviewProps>(
  ({ svgData, modelGroupRef, modelRef, isMobile, canvasRef }) => {
    // Detect Safari mobile for performance optimizations (client-only,
    // no setState-in-effect)
    const isSafariMobileDevice = useSyncExternalStore(
      subscribeNoop,
      isSafariMobile,
      () => false,
    );

    // Use fine-grained selectors for all state
    const depth = useEditorStore((state) => state.depth);
    const modelRotationY = useEditorStore((state) => state.modelRotationY);
    const modelRotationX = useEditorStore((state) => state.modelRotationX);
    const modelRotationZ = useEditorStore((state) => state.modelRotationZ);
    const bevelEnabled = useEditorStore((state) => state.bevelEnabled);
    const bevelThickness = useEditorStore((state) => state.bevelThickness);
    const bevelSize = useEditorStore((state) => state.bevelSize);
    const bevelSegments = useEditorStore((state) => state.bevelSegments);
    const isHollowSvg = useEditorStore((state) => state.isHollowSvg);
    const useCustomColor = useEditorStore((state) => state.useCustomColor);
    const customColor = useEditorStore((state) => state.customColor);
    const roughness = useEditorStore((state) => state.roughness);
    const metalness = useEditorStore((state) => state.metalness);
    const clearcoat = useEditorStore((state) => state.clearcoat);
    const transmission = useEditorStore((state) => state.transmission);
    const envMapIntensity = useEditorStore((state) => state.envMapIntensity);
    const textureEnabled = useEditorStore((state) => state.textureEnabled);
    const texturePreset = useEditorStore((state) => state.texturePreset);
    const textureScale = useEditorStore((state) => state.textureScale);
    const textureDepth = useEditorStore((state) => state.textureDepth);
    const useEnvironment = useEditorStore((state) => state.useEnvironment);
    const environmentPreset = useEditorStore(
      (state) => state.environmentPreset,
    );
    const customHdriUrl = useEditorStore((state) => state.customHdriUrl);
    const sceneGridEnabled = useEditorStore((s) => s.sceneGridEnabled);
    const plateEnabled = useEditorStore((s) => s.plateEnabled);
    const lightRenderShadows = useEditorStore((s) => s.lightRenderShadows);
    const positionOffsetX = useEditorStore((s) => s.positionOffsetX);
    const positionOffsetY = useEditorStore((s) => s.positionOffsetY);
    const positionOffsetZ = useEditorStore((s) => s.positionOffsetZ);

    const cameraRef = useRef(
      new THREE.PerspectiveCamera(
        50,
        typeof window !== "undefined"
          ? window.innerWidth / window.innerHeight
          : 1,
        1,
        1000,
      ),
    );

    const orbitRef = useRef<OrbitControlsImpl | null>(null);

    useEffect(() => {
      // Track the camera with memory manager
      const camera = cameraRef.current;
      if (camera) {
        memoryManager.track(camera);
      }

      const handleResize = () => {
        if (camera) {
          camera.aspect = window.innerWidth / window.innerHeight;
          camera.updateProjectionMatrix();
        }
      };
      if (typeof window !== "undefined") {
        window.addEventListener("resize", handleResize);
        handleResize();
        return () => {
          window.removeEventListener("resize", handleResize);
          // Cleanup camera when component unmounts
          if (camera) {
            memoryManager.untrack(camera);
          }
        };
      }
    }, []);

    const environment = useMemo(() => {
      if (!useEnvironment) return null;

      return (
        <SimpleEnvironment
          environmentPreset={environmentPreset as EnvironmentPresetName}
          customHdriUrl={customHdriUrl}
        />
      );
    }, [useEnvironment, environmentPreset, customHdriUrl]);

    // Safari mobile optimizations: lower DPR, demand frameloop
    const dpr = useMemo(() => {
      if (typeof window === "undefined") return 1.5;
      const deviceDpr = window.devicePixelRatio || 1.5;
      return isSafariMobileDevice ? Math.min(deviceDpr, 2) : deviceDpr;
    }, [isSafariMobileDevice]);

    if (!svgData) return null;

    return (
      <Canvas
        camera={{
          position: isMobile ? [0, 20, 180] : [0, 0, 150],
          fov: isMobile ? 65 : 50,
        }}
        dpr={dpr}
        frameloop={isSafariMobileDevice ? "demand" : "always"}
        performance={{ min: isSafariMobileDevice ? 0.3 : 0.5 }}
        gl={{
          shadows: !isSafariMobileDevice,
          antialias: !isSafariMobileDevice,
          outputColorSpace: "srgb",
          toneMapping: THREE.AgXToneMapping,
          toneMappingExposure: 1.0,
          preserveDrawingBuffer: true,
          powerPreference: isSafariMobileDevice
            ? "default"
            : "high-performance",
          alpha: true,
          logarithmicDepthBuffer: false,
          precision: isMobile ? "mediump" : "highp",
          stencil: false,
        }}
        style={{
          width: "100%",
          height: "100%",
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
        }}>
        <Suspense fallback={null}>
          <CustomBackground />
          <WebGLContextEvents />
          <CanvasCapture canvasRef={canvasRef} />
          <ExposureController />
          <CameraController orbitRef={orbitRef} isMobile={isMobile} />

          <LightController />

          {/* PCSS shadow patch (see ShadowSoftnessController above); the
              softness slider restarts the render through a 300ms debounce */}
          {!isSafariMobileDevice && <ShadowSoftnessController />}

          {/* Not a light source the user controls: a faint fill so that
              shadowed areas and unlit faces stay readable instead of black */}
          <ambientLight intensity={0.35} color="#ffffff" />

          {!isSafariMobileDevice && environment}

          {sceneGridEnabled && (
            <gridHelper
              args={[400, 40, "#ffffff", "#444444"]}
              position={[0, -40, 0]}
            />
          )}

          <group
            ref={modelGroupRef}
            rotation={[modelRotationX, modelRotationY, modelRotationZ]}
            position={[positionOffsetX, positionOffsetY, positionOffsetZ]}>
            <SVGModel
              svgData={svgData}
              depth={depth * 5}
              bevelEnabled={isSafariMobileDevice ? false : bevelEnabled}
              bevelThickness={bevelThickness}
              bevelSize={bevelSize}
              bevelSegments={
                isSafariMobileDevice ? 1 : isMobile ? 3 : bevelSegments
              }
              customColor={useCustomColor ? customColor : undefined}
              roughness={roughness}
              metalness={metalness}
              clearcoat={isSafariMobileDevice ? 0 : clearcoat}
              transmission={isSafariMobileDevice ? 0 : transmission}
              envMapIntensity={
                isSafariMobileDevice
                  ? 0
                  : useEnvironment
                    ? envMapIntensity
                    : 0.2
              }
              // The model always casts onto the plate; self-shadowing is optional
              receiveShadow={lightRenderShadows}
              castShadow={!isSafariMobileDevice}
              isHollowSvg={isHollowSvg}
              spread={0}
              isMobile={isMobile}
              ref={modelRef}
              textureEnabled={isSafariMobileDevice ? false : textureEnabled}
              texturePreset={texturePreset}
              textureScale={textureScale}
              textureDepth={textureDepth}
            />

            {plateEnabled && <Plate groupRef={modelGroupRef} />}
          </group>

          <TimelineController />
          <ExportRenderer />
        </Suspense>

        <EditorEffects
          isMobile={isMobile}
          isSafariMobileDevice={isSafariMobileDevice}
        />

        <OrbitControls
          ref={orbitRef}
          minDistance={isMobile ? 80 : 50}
          maxDistance={isMobile ? 500 : 400}
          enablePan={true}
          enableZoom={true}
          enableRotate={true}
        />
      </Canvas>
    );
  },
);

ModelPreview.displayName = "ModelPreview";

export default ModelPreview;
