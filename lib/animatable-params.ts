import { useEditorStore } from "@/lib/store";
import { sampleAllTracks } from "@/lib/keyframes";

export interface AnimatableParam {
  id: string;
  label: string;
  group: string;
  min: number;
  max: number;
  step: number;
  get: () => number;
  set: (v: number) => void;
  // UI sliders may display a different unit than the store (angles are
  // stored in radians but shown in degrees); keyframes must always be
  // written in STORE units, so the conversion lives in the registry
  toStore?: (v: number) => number;
  fromStore?: (v: number) => number;
}

const DEG = 180 / Math.PI;

const param = (
  id: string,
  label: string,
  group: string,
  min: number,
  max: number,
  step: number,
  key: keyof ReturnType<typeof useEditorStore.getState>,
  angle = false,
): AnimatableParam => ({
  id,
  label,
  group,
  min,
  max,
  step,
  get: () => useEditorStore.getState()[key] as number,
  set: (v) =>
    (useEditorStore.setState as (partial: Record<string, number>) => void)({
      [key]: v,
    }),
  // Angle params are stored in radians but displayed in degrees
  ...(angle
    ? { toStore: (v: number) => v / DEG, fromStore: (v: number) => v * DEG }
    : {}),
});

export const ANIMATABLE_PARAMS: AnimatableParam[] = [
  // Transform — rotation (radians, matching the store)
  param(
    "modelRotationX",
    "Rotation X",
    "Transform",
    -Math.PI,
    Math.PI,
    0.01,
    "modelRotationX",
    true,
  ),
  param(
    "modelRotationY",
    "Rotation Y",
    "Transform",
    -Math.PI,
    Math.PI,
    0.01,
    "modelRotationY",
    true,
  ),
  param(
    "modelRotationZ",
    "Rotation Z",
    "Transform",
    -Math.PI,
    Math.PI,
    0.01,
    "modelRotationZ",
    true,
  ),
  // Transform — position offset
  param(
    "positionOffsetX",
    "Position X",
    "Transform",
    -100,
    100,
    1,
    "positionOffsetX",
  ),
  param(
    "positionOffsetY",
    "Position Y",
    "Transform",
    -100,
    100,
    1,
    "positionOffsetY",
  ),
  param(
    "positionOffsetZ",
    "Position Z",
    "Transform",
    -100,
    100,
    1,
    "positionOffsetZ",
  ),

  // Camera (azimuth/polar are radians, matching the store)
  param(
    "cameraAzimuth",
    "Camera Azimuth",
    "Camera",
    -Math.PI,
    Math.PI,
    0.01,
    "cameraAzimuth",
    true,
  ),
  param(
    "cameraPolar",
    "Camera Polar",
    "Camera",
    0,
    Math.PI,
    0.01,
    "cameraPolar",
    true,
  ),
  param(
    "cameraDistance",
    "Camera Distance",
    "Camera",
    10,
    500,
    1,
    "cameraDistance",
  ),
  param("cameraFov", "Camera FOV", "Camera", 20, 120, 1, "cameraFov"),

  // Light
  param(
    "lightIntensity",
    "Light Intensity",
    "Light",
    0,
    10,
    0.05,
    "lightIntensity",
  ),
  param("lightDistance", "Light Distance", "Light", 0, 200, 1, "lightDistance"),
  param(
    "lightOffsetX",
    "Light Offset X",
    "Light",
    -180,
    180,
    1,
    "lightOffsetX",
  ),
  param(
    "lightOffsetY",
    "Light Offset Y",
    "Light",
    -180,
    180,
    1,
    "lightOffsetY",
  ),

  // Material
  param("roughness", "Roughness", "Material", 0, 1, 0.01, "roughness"),
  param("metalness", "Metalness", "Material", 0, 1, 0.01, "metalness"),
  param("clearcoat", "Clearcoat", "Material", 0, 1, 0.01, "clearcoat"),
  param("transmission", "Transmission", "Material", 0, 1, 0.01, "transmission"),
  param(
    "envMapIntensity",
    "Env Intensity",
    "Material",
    0,
    5,
    0.05,
    "envMapIntensity",
  ),

  // Adjustments
  param("exposure", "Exposure", "Adjustments", 0.1, 3, 0.05, "exposure"),
  param("contrast", "Contrast", "Adjustments", 0, 2, 0.05, "contrast"),
  param("saturation", "Saturation", "Adjustments", 0, 2, 0.05, "saturation"),

  // Effects / post-processing
  param(
    "bloomIntensity",
    "Bloom Intensity",
    "Effects",
    0,
    5,
    0.05,
    "bloomIntensity",
  ),
  param(
    "ppBloomStrength",
    "PP Bloom Strength",
    "Effects",
    0,
    3,
    0.05,
    "ppBloomStrength",
  ),
  param(
    "ppChromaticOffset",
    "Chromatic Offset",
    "Effects",
    0,
    0.02,
    0.0005,
    "ppChromaticOffset",
  ),
  param(
    "ppFilmIntensity",
    "Film Intensity",
    "Effects",
    0,
    1,
    0.01,
    "ppFilmIntensity",
  ),
];

const REGISTRY = new Map(ANIMATABLE_PARAMS.map((p) => [p.id, p]));

export const getAnimatableParam = (id: string) => REGISTRY.get(id);

/**
 * Apply the timeline's sampled values at `time` to the store. Shared by
 * playback (TimelineController), scrubbing and offline WebM rendering so all
 * three go through the exact same code path.
 */
export function applySampledValues(time: number) {
  const store = useEditorStore.getState();
  const sampled = sampleAllTracks(store.tracks, time);
  for (const [paramId, value] of Object.entries(sampled)) {
    const p = REGISTRY.get(paramId);
    if (p) p.set(Math.min(p.max, Math.max(p.min, value)));
  }
}
