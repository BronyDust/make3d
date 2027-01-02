// Project file serialization (lib uses kiwi-schema — evanw's compact binary
// format). A .kch file holds everything needed to restore the scene:
// the uploaded SVG, every editor setting, and the keyframe timeline.
//
// Efficiency notes:
// - Numerics are stored as deltas from the store's initial value (0 → omitted)
//   and booleans that default to true are stored inverted; pruneZeroFields
//   drops these zero-valued keys before encoding (kiwi only omits absent
//   keys, not zero-valued ones).
// - Colors are packed into a uint32 (0xRRGGBB) and XORed with their default,
//   so unchanged colors collapse to zero and disappear.
// - Preset-name strings are written as "" when they match the default, which
//   kiwi omits entirely.
// - Keyframe ids are regenerated on load; only times/values are stored, as
//   parallel float arrays.

import * as Kiwi from "kiwi-schema";
import { MATERIAL_PRESETS } from "@/lib/constants";
import { DEFAULT_LIGHT_INTENSITY, useEditorStore } from "@/lib/store";
import type { Track } from "@/lib/keyframes";

const SCHEMA = Kiwi.compileSchema(
  Kiwi.parseSchema(`
message ProjectFile {
  uint version = 1;
  string svgData = 2;
  string fileName = 3;
  Model model = 4;
  Timeline timeline = 5;
}
message Model {
  float depth = 1;
  bool hollow = 2;
  float rotX = 3;
  float rotY = 4;
  float rotZ = 5;
  bool bevelEnabled = 6;
  float bevelThickness = 7;
  float bevelSize = 8;
  float bevelSegments = 9;
  string bevelPreset = 10;
  string materialPreset = 11;
  float roughness = 12;
  float metalness = 13;
  float clearcoat = 14;
  float envMapIntensity = 15;
  float transmission = 16;
  bool useCustomColor = 17;
  uint customColor = 18;
  bool textureEnabled = 19;
  string texturePreset = 20;
  float textureScaleX = 21;
  float textureScaleY = 22;
  float textureDepth = 23;
  bool notUseEnvironment = 24;
  string environmentPreset = 25;
  string customHdriUrl = 26;
  bool userSelectedBackground = 27;
  uint backgroundColor = 28;
  string solidColorPreset = 29;
  bool useBloom = 30;
  float bloomIntensity = 31;
  bool notBloomMipmapBlur = 32;
  uint lightColor = 33;
  float lightIntensity = 34;
  float lightDistance = 35;
  float lightOffsetX = 36;
  float lightOffsetY = 37;
  bool notLightRenderShadows = 38;
  float lightDiffusion = 39;
  float lightShadowSoftness = 40;
  string effectType = 41;
  float asciiSize = 42;
  float asciiBrightness = 43;
  float asciiSpacing = 44;
  string asciiShape = 45;
  string asciiColorMode = 46;
  bool ppBloomEnabled = 47;
  float ppBloomStrength = 48;
  bool ppChromaticEnabled = 49;
  float ppChromaticOffset = 50;
  bool ppFilmEnabled = 51;
  float ppFilmIntensity = 52;
  float exposure = 53;
  float contrast = 54;
  float saturation = 55;
  float cameraFov = 56;
  float cameraTargetX = 57;
  float cameraTargetY = 58;
  float cameraDistance = 59;
  float cameraAzimuth = 60;
  float cameraPolar = 61;
  bool sceneGridEnabled = 62;
  bool plateEnabled = 63;
  float plateDistance = 64;
  string plateMaterialPreset = 65;
  float plateRoughness = 66;
  float plateMetalness = 67;
  float plateClearcoat = 68;
  float plateEnvMapIntensity = 69;
  bool plateUseCustomColor = 70;
  uint plateCustomColor = 71;
  float positionOffsetX = 72;
  float positionOffsetY = 73;
  float positionOffsetZ = 74;
}
message Timeline {
  float duration = 1;
  Track[] tracks = 2;
}
message Track {
  string paramId = 1;
  float[] times = 2;
  float[] values = 3;
}
`),
);

export const PROJECT_FILE_EXTENSION = ".kch";
/** Integer format version written into every file; bump when the schema changes. */
export const PROJECT_FORMAT_VERSION = 1;
const VERSION = PROJECT_FORMAT_VERSION;

// Store initial values that deltas/inversions are computed against. Kept in
// sync with the initial state in lib/store.ts.
const BASE_PRESET =
  MATERIAL_PRESETS.find((p) => p.name === "matte_metal") || MATERIAL_PRESETS[0];
const DEFAULTS = {
  depth: 1,
  bevelSegments: 1,
  roughness: BASE_PRESET.roughness,
  metalness: BASE_PRESET.metalness,
  clearcoat: BASE_PRESET.clearcoat,
  envMapIntensity: BASE_PRESET.envMapIntensity,
  transmission: BASE_PRESET.transmission,
  customColor: "#3498db",
  texturePreset: "oak",
  textureScale: 100,
  textureDepth: 100,
  backgroundColor: "#111114",
  solidColorPreset: "dark",
  bloomIntensity: 1,
  lightColor: "#ffffff",
  lightIntensity: DEFAULT_LIGHT_INTENSITY,
  lightDistance: 50,
  lightShadowSoftness: 0.5,
  asciiSize: 15,
  asciiBrightness: 2,
  ppBloomStrength: 1,
  ppChromaticOffset: 0.005,
  ppFilmIntensity: 0.35,
  exposure: 1,
  contrast: 1,
  saturation: 1,
  cameraFov: 50,
  cameraDistance: 150,
  cameraPolar: Math.PI / 2,
  plateRoughness: BASE_PRESET.roughness,
  plateMetalness: BASE_PRESET.metalness,
  plateClearcoat: BASE_PRESET.clearcoat,
  plateEnvMapIntensity: BASE_PRESET.envMapIntensity,
  plateCustomColor: "#ffffff",
  timelineDuration: 10,
} as const;

const hexToRgb = (hex: string): number => {
  const n = parseInt(hex.replace("#", ""), 16);
  return Number.isFinite(n) ? n & 0xffffff : 0;
};

const rgbToHex = (rgb: number): string =>
  `#${(rgb & 0xffffff).toString(16).padStart(6, "0")}`;

type EditorSnapshot = ReturnType<
  typeof import("@/lib/store").useEditorStore.getState
>;

/**
 * Kiwi omits a field only when its key is absent, so drop every key whose
 * value is the schema's zero value (0 / "" / false / empty array). An
 * all-defaults scene then collapses to an empty message of a few bytes.
 */
function pruneZeroFields<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (
      value === 0 ||
      value === "" ||
      value === false ||
      (Array.isArray(value) && value.length === 0)
    ) {
      continue;
    }
    out[key] = value;
  }
  return out as T;
}

type ModelDoc = ReturnType<typeof SCHEMA.decodeModel>;
type TimelineDoc = ReturnType<typeof SCHEMA.decodeTimeline>;
type TrackDoc = {
  paramId: string;
  times?: number[];
  values?: number[];
};

/** Build the kiwi document from the current editor state. */
function buildDocument(state: EditorSnapshot): {
  version: number;
  svgData: string;
  fileName: string;
  model: ModelDoc;
  timeline: TimelineDoc;
} {
  const d = DEFAULTS;
  const m = BASE_PRESET;
  return {
    version: VERSION,
    svgData: state.svgData ?? "",
    fileName: state.fileName,
    model: pruneZeroFields({
      depth: state.depth - d.depth,
      hollow: state.isHollowSvg,
      rotX: state.modelRotationX,
      rotY: state.modelRotationY,
      rotZ: state.modelRotationZ,
      bevelEnabled: state.bevelEnabled,
      bevelThickness: state.bevelThickness,
      bevelSize: state.bevelSize,
      bevelSegments: state.bevelSegments - d.bevelSegments,
      bevelPreset: state.bevelPreset === "none" ? "" : state.bevelPreset,
      materialPreset:
        state.materialPreset === "matte_metal" ? "" : state.materialPreset,
      roughness: state.roughness - m.roughness,
      metalness: state.metalness - m.metalness,
      clearcoat: state.clearcoat - m.clearcoat,
      envMapIntensity: state.envMapIntensity - m.envMapIntensity,
      transmission: state.transmission - m.transmission,
      useCustomColor: state.useCustomColor,
      customColor: hexToRgb(state.customColor) ^ hexToRgb(d.customColor),
      textureEnabled: state.textureEnabled,
      texturePreset:
        state.texturePreset === d.texturePreset ? "" : state.texturePreset,
      textureScaleX: state.textureScale.x - d.textureScale,
      textureScaleY: state.textureScale.y - d.textureScale,
      textureDepth: state.textureDepth - d.textureDepth,
      notUseEnvironment: !state.useEnvironment,
      environmentPreset:
        state.environmentPreset === "apartment" ? "" : state.environmentPreset,
      customHdriUrl: state.customHdriUrl ?? "",
      userSelectedBackground: state.userSelectedBackground,
      backgroundColor:
        hexToRgb(state.backgroundColor) ^ hexToRgb(d.backgroundColor),
      solidColorPreset:
        state.solidColorPreset === d.solidColorPreset
          ? ""
          : state.solidColorPreset,
      useBloom: state.useBloom,
      bloomIntensity: state.bloomIntensity - d.bloomIntensity,
      notBloomMipmapBlur: !state.bloomMipmapBlur,
      lightColor: hexToRgb(state.lightColor) ^ hexToRgb(d.lightColor),
      lightIntensity: state.lightIntensity - d.lightIntensity,
      lightDistance: state.lightDistance - d.lightDistance,
      lightOffsetX: state.lightOffsetX,
      lightOffsetY: state.lightOffsetY,
      notLightRenderShadows: !state.lightRenderShadows,
      lightDiffusion: state.lightDiffusion,
      lightShadowSoftness: state.lightShadowSoftness - d.lightShadowSoftness,
      effectType: state.effectType === "none" ? "" : state.effectType,
      asciiSize: state.asciiSize - d.asciiSize,
      asciiBrightness: state.asciiBrightness - d.asciiBrightness,
      asciiSpacing: state.asciiSpacing,
      asciiShape: state.asciiShape === "Mixed" ? "" : state.asciiShape,
      asciiColorMode:
        state.asciiColorMode === "original" ? "" : state.asciiColorMode,
      ppBloomEnabled: state.ppBloomEnabled,
      ppBloomStrength: state.ppBloomStrength - d.ppBloomStrength,
      ppChromaticEnabled: state.ppChromaticEnabled,
      ppChromaticOffset: state.ppChromaticOffset - d.ppChromaticOffset,
      ppFilmEnabled: state.ppFilmEnabled,
      ppFilmIntensity: state.ppFilmIntensity - d.ppFilmIntensity,
      exposure: state.exposure - d.exposure,
      contrast: state.contrast - d.contrast,
      saturation: state.saturation - d.saturation,
      cameraFov: state.cameraFov - d.cameraFov,
      cameraTargetX: state.cameraTargetX,
      cameraTargetY: state.cameraTargetY,
      cameraDistance: state.cameraDistance - d.cameraDistance,
      cameraAzimuth: state.cameraAzimuth,
      cameraPolar: state.cameraPolar - d.cameraPolar,
      sceneGridEnabled: state.sceneGridEnabled,
      plateEnabled: state.plateEnabled,
      plateDistance: state.plateDistance,
      plateMaterialPreset:
        state.plateMaterialPreset === "matte_metal"
          ? ""
          : state.plateMaterialPreset,
      plateRoughness: state.plateRoughness - d.plateRoughness,
      plateMetalness: state.plateMetalness - d.plateMetalness,
      plateClearcoat: state.plateClearcoat - d.plateClearcoat,
      plateEnvMapIntensity: state.plateEnvMapIntensity - d.plateEnvMapIntensity,
      plateUseCustomColor: state.plateUseCustomColor,
      plateCustomColor:
        hexToRgb(state.plateCustomColor) ^ hexToRgb(d.plateCustomColor),
      positionOffsetX: state.positionOffsetX,
      positionOffsetY: state.positionOffsetY,
      positionOffsetZ: state.positionOffsetZ,
    }),
    timeline: pruneZeroFields({
      duration: state.timelineDuration - d.timelineDuration,
      tracks: state.tracks.map((t: Track) => ({
        paramId: t.paramId,
        times: t.keyframes.map((k) => k.time),
        values: t.keyframes.map((k) => k.value),
      })),
    }),
  };
}

export type ProjectPatches = Partial<{
  [K in keyof EditorSnapshot]: EditorSnapshot[K];
}>;

/** Decode a saved project into store patches (excluding transient state). */
export function decodeProject(bytes: Uint8Array): ProjectPatches {
  const doc = SCHEMA.decodeProjectFile(bytes);
  const version = doc.version ?? 0;
  if (version !== PROJECT_FORMAT_VERSION) {
    throw new Error(`Unsupported project file version: ${version}`);
  }
  const m = doc.model ?? ({} as Partial<ModelDoc>);
  const t = doc.timeline ?? ({} as Partial<TimelineDoc>);
  const d = DEFAULTS;
  const bp = BASE_PRESET;

  const tracks: Track[] = ((t.tracks ?? []) as TrackDoc[]).map((track, ti) => ({
    paramId: track.paramId,
    // Ids are not stored; regenerate deterministic ones on load
    keyframes: (track.times ?? []).map((time, i) => ({
      id: `kf_${ti}_${i}`,
      time,
      value: (track.values ?? [])[i] ?? 0,
    })),
  }));

  return {
    svgData: doc.svgData || null,
    fileName: doc.fileName,
    isModelLoading: false,
    svgProcessingError: null,

    depth: m.depth !== undefined ? m.depth + d.depth : d.depth,
    isHollowSvg: m.hollow ?? false,
    modelRotationX: m.rotX ?? 0,
    modelRotationY: m.rotY ?? 0,
    modelRotationZ: m.rotZ ?? 0,

    bevelEnabled: m.bevelEnabled ?? false,
    bevelThickness: m.bevelThickness ?? 0,
    bevelSize: m.bevelSize ?? 0,
    bevelSegments:
      m.bevelSegments !== undefined
        ? m.bevelSegments + d.bevelSegments
        : d.bevelSegments,
    bevelPreset: m.bevelPreset || "none",

    materialPreset: m.materialPreset || "matte_metal",
    roughness:
      m.roughness !== undefined ? m.roughness + bp.roughness : bp.roughness,
    metalness:
      m.metalness !== undefined ? m.metalness + bp.metalness : bp.metalness,
    clearcoat:
      m.clearcoat !== undefined ? m.clearcoat + bp.clearcoat : bp.clearcoat,
    envMapIntensity:
      m.envMapIntensity !== undefined
        ? m.envMapIntensity + bp.envMapIntensity
        : bp.envMapIntensity,
    transmission:
      m.transmission !== undefined
        ? m.transmission + bp.transmission
        : bp.transmission,
    useCustomColor: m.useCustomColor ?? false,
    customColor: rgbToHex((m.customColor ?? 0) ^ hexToRgb(d.customColor)),

    textureEnabled: m.textureEnabled ?? false,
    texturePreset: m.texturePreset || d.texturePreset,
    textureScale: {
      x:
        m.textureScaleX !== undefined
          ? m.textureScaleX + d.textureScale
          : d.textureScale,
      y:
        m.textureScaleY !== undefined
          ? m.textureScaleY + d.textureScale
          : d.textureScale,
    },
    textureDepth:
      m.textureDepth !== undefined
        ? m.textureDepth + d.textureDepth
        : d.textureDepth,

    useEnvironment: !(m.notUseEnvironment ?? false),
    environmentPreset: m.environmentPreset || "apartment",
    customHdriUrl: m.customHdriUrl || null,

    userSelectedBackground: m.userSelectedBackground ?? false,
    backgroundColor: rgbToHex(
      (m.backgroundColor ?? 0) ^ hexToRgb(d.backgroundColor),
    ),
    solidColorPreset: m.solidColorPreset || d.solidColorPreset,

    useBloom: m.useBloom ?? false,
    bloomIntensity:
      m.bloomIntensity !== undefined
        ? m.bloomIntensity + d.bloomIntensity
        : d.bloomIntensity,
    bloomMipmapBlur: !(m.notBloomMipmapBlur ?? false),

    lightColor: rgbToHex((m.lightColor ?? 0) ^ hexToRgb(d.lightColor)),
    lightIntensity:
      m.lightIntensity !== undefined
        ? m.lightIntensity + d.lightIntensity
        : d.lightIntensity,
    lightDistance:
      m.lightDistance !== undefined
        ? m.lightDistance + d.lightDistance
        : d.lightDistance,
    lightOffsetX: m.lightOffsetX ?? 0,
    lightOffsetY: m.lightOffsetY ?? 0,
    lightRenderShadows: !(m.notLightRenderShadows ?? false),
    lightDiffusion: m.lightDiffusion ?? 0,
    lightShadowSoftness:
      m.lightShadowSoftness !== undefined
        ? m.lightShadowSoftness + d.lightShadowSoftness
        : d.lightShadowSoftness,

    effectType: (m.effectType as "none" | "ascii") || "none",
    asciiSize:
      m.asciiSize !== undefined ? m.asciiSize + d.asciiSize : d.asciiSize,
    asciiBrightness:
      m.asciiBrightness !== undefined
        ? m.asciiBrightness + d.asciiBrightness
        : d.asciiBrightness,
    asciiSpacing: m.asciiSpacing ?? 0,
    asciiShape: m.asciiShape || "Mixed",
    asciiColorMode: m.asciiColorMode || "original",

    ppBloomEnabled: m.ppBloomEnabled ?? false,
    ppBloomStrength:
      m.ppBloomStrength !== undefined
        ? m.ppBloomStrength + d.ppBloomStrength
        : d.ppBloomStrength,
    ppChromaticEnabled: m.ppChromaticEnabled ?? false,
    ppChromaticOffset:
      m.ppChromaticOffset !== undefined
        ? m.ppChromaticOffset + d.ppChromaticOffset
        : d.ppChromaticOffset,
    ppFilmEnabled: m.ppFilmEnabled ?? false,
    ppFilmIntensity:
      m.ppFilmIntensity !== undefined
        ? m.ppFilmIntensity + d.ppFilmIntensity
        : d.ppFilmIntensity,

    exposure: m.exposure !== undefined ? m.exposure + d.exposure : d.exposure,
    contrast: m.contrast !== undefined ? m.contrast + d.contrast : d.contrast,
    saturation:
      m.saturation !== undefined ? m.saturation + d.saturation : d.saturation,

    cameraFov:
      m.cameraFov !== undefined ? m.cameraFov + d.cameraFov : d.cameraFov,
    cameraTargetX: m.cameraTargetX ?? 0,
    cameraTargetY: m.cameraTargetY ?? 0,
    cameraDistance:
      m.cameraDistance !== undefined
        ? m.cameraDistance + d.cameraDistance
        : d.cameraDistance,
    cameraAzimuth: m.cameraAzimuth ?? 0,
    cameraPolar:
      m.cameraPolar !== undefined
        ? m.cameraPolar + d.cameraPolar
        : d.cameraPolar,

    sceneGridEnabled: m.sceneGridEnabled ?? false,

    plateEnabled: m.plateEnabled ?? false,
    plateDistance: m.plateDistance ?? 0,
    plateMaterialPreset: m.plateMaterialPreset || "matte_metal",
    plateRoughness:
      m.plateRoughness !== undefined
        ? m.plateRoughness + d.plateRoughness
        : d.plateRoughness,
    plateMetalness:
      m.plateMetalness !== undefined
        ? m.plateMetalness + d.plateMetalness
        : d.plateMetalness,
    plateClearcoat:
      m.plateClearcoat !== undefined
        ? m.plateClearcoat + d.plateClearcoat
        : d.plateClearcoat,
    plateEnvMapIntensity:
      m.plateEnvMapIntensity !== undefined
        ? m.plateEnvMapIntensity + d.plateEnvMapIntensity
        : d.plateEnvMapIntensity,
    plateUseCustomColor: m.plateUseCustomColor ?? false,
    plateCustomColor: rgbToHex(
      (m.plateCustomColor ?? 0) ^ hexToRgb(d.plateCustomColor),
    ),

    positionOffsetX: m.positionOffsetX ?? 0,
    positionOffsetY: m.positionOffsetY ?? 0,
    positionOffsetZ: m.positionOffsetZ ?? 0,

    timelineDuration:
      t.duration !== undefined
        ? t.duration + d.timelineDuration
        : d.timelineDuration,
    tracks,
  };
}

/** Serialize the given editor snapshot to compact kiwi bytes. */
export function encodeProject(state: EditorSnapshot): Uint8Array {
  // The bundled kiwi build returns the encoded bytes directly
  return SCHEMA.encodeProjectFile(
    buildDocument(state),
  ) as unknown as Uint8Array;
}

/** Trigger a browser download of the current project. */
export function saveProjectFile(state: EditorSnapshot): void {
  const bytes = encodeProject(state);
  const blob = new Blob([bytes as unknown as BlobPart], {
    type: "application/octet-stream",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${state.fileName || "project"}${PROJECT_FILE_EXTENSION}`;
  a.click();
  URL.revokeObjectURL(url);
}

/** Read and decode a .vecto3d File chosen by the user. */
export async function openProjectFile(file: File): Promise<ProjectPatches> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return decodeProject(bytes);
}

/** Apply decoded patches on top of a clean editor. */
export function applyProjectPatches(patches: ProjectPatches): void {
  // Restore on top of a clean editor so fields not present in older files
  // fall back to defaults
  useEditorStore.getState().resetEditor();
  useEditorStore.setState({
    ...patches,
    timelineTime: 0,
    isTimelinePlaying: false,
    selectedKeyframe: null,
  });
}

/** Decode a project file and restore it into the editor store. */
export async function restoreProjectFile(file: File): Promise<void> {
  applyProjectPatches(await openProjectFile(file));
}
