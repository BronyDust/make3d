import * as THREE from "three";

// PCSS soft shadows for the whole scene, including POINT lights.
//
// drei's <SoftShadows> only patches `getShadow` (directional/spot lights),
// while a point light's shadows go through `getPointShadow`, which stays
// plain PCF — so the penumbra never grows. This module patches both:
// the standard planar PCSS (same as drei) plus a cube-map adaptation for
// point lights.
//
// The penumbra grows with the distance between the receiver and the
// occluder, so shadows are sharp at contact and fade over a long tail.
// `size`/`samples` are baked into the GLSL as constants — changing them
// must go through a full shader recompile (ShadowSoftnessController
// debounces that).

export const pcssShadowGLSL = (size: number, samples: number) => `
#define PENUMBRA_FILTER_SIZE float(${size.toFixed(1)})
#define PCSS_SAMPLES ${samples | 0}
#define RGB_NOISE_FUNCTION(uv) (randRGB(uv))
vec3 randRGB(vec2 uv) {
  return vec3(
    fract(sin(dot(uv, vec2(12.75613, 38.12123))) * 13234.76575),
    fract(sin(dot(uv, vec2(19.45531, 58.46547))) * 43678.23431),
    fract(sin(dot(uv, vec2(23.67817, 78.23121))) * 93567.23423)
  );
}
vec3 lowPassRandRGB(vec2 uv) {
  vec3 result = vec3(0);
  result += RGB_NOISE_FUNCTION(uv + vec2(-1.0, -1.0));
  result += RGB_NOISE_FUNCTION(uv + vec2(-1.0,  0.0));
  result += RGB_NOISE_FUNCTION(uv + vec2(-1.0, +1.0));
  result += RGB_NOISE_FUNCTION(uv + vec2( 0.0, -1.0));
  result += RGB_NOISE_FUNCTION(uv + vec2( 0.0,  0.0));
  result += RGB_NOISE_FUNCTION(uv + vec2( 0.0, +1.0));
  result += RGB_NOISE_FUNCTION(uv + vec2(+1.0, -1.0));
  result += RGB_NOISE_FUNCTION(uv + vec2(+1.0,  0.0));
  result += RGB_NOISE_FUNCTION(uv + vec2(+1.0, +1.0));
  result *= 0.111111111;
  return result;
}
vec3 highPassRandRGB(vec2 uv) {
  return RGB_NOISE_FUNCTION(uv) - lowPassRandRGB(uv) + 0.5;
}
vec2 vogelDiskSample(int sampleIndex, int sampleCount, float angle) {
  const float goldenAngle = 2.399963;
  float r = sqrt(float(sampleIndex) + 0.5) / sqrt(float(sampleCount));
  float theta = float(sampleIndex) * goldenAngle + angle;
  return vec2(cos(theta), sin(theta)) * r;
}
float penumbraSize(const in float zReceiver, const in float zBlocker) {
  return (zReceiver - zBlocker) / zBlocker;
}
// ── planar shadows (directional / spot) ──
float pcssFindBlocker(sampler2D shadowMap, vec2 uv, float compare, float angle) {
  float texelSize = 1.0 / float(textureSize(shadowMap, 0).x);
  float blockerDepthSum = 0.0;
  float blockers = 0.0;
  for (int i = 0; i < PCSS_SAMPLES; i++) {
    vec2 offset = vogelDiskSample(i, PCSS_SAMPLES, angle) * texelSize * 2.0 * PENUMBRA_FILTER_SIZE;
    float depth = unpackRGBAToDepth(texture2D(shadowMap, uv + offset));
    if (depth < compare) {
      blockerDepthSum += depth;
      blockers++;
    }
  }
  if (blockers > 0.0) {
    return blockerDepthSum / blockers;
  }
  return -1.0;
}
float pcssVogelFilter(sampler2D shadowMap, vec2 uv, float zReceiver, float filterRadius, float angle) {
  float texelSize = 1.0 / float(textureSize(shadowMap, 0).x);
  float shadow = 0.0;
  for (int i = 0; i < PCSS_SAMPLES; i++) {
    vec2 offset = vogelDiskSample(i, PCSS_SAMPLES, angle) * texelSize * (1.0 + filterRadius * PENUMBRA_FILTER_SIZE);
    shadow += step(zReceiver, unpackRGBAToDepth(texture2D(shadowMap, uv + offset)));
  }
  return shadow / float(PCSS_SAMPLES);
}
float PCSS(sampler2D shadowMap, vec4 coords) {
  vec2 uv = coords.xy;
  float zReceiver = coords.z;
  float angle = highPassRandRGB(gl_FragCoord.xy).r * PI2;
  float avgBlockerDepth = pcssFindBlocker(shadowMap, uv, zReceiver, angle);
  if (avgBlockerDepth == -1.0) {
    return 1.0;
  }
  float penumbraRatio = penumbraSize(zReceiver, avgBlockerDepth);
  return pcssVogelFilter(shadowMap, uv, zReceiver, 1.25 * penumbraRatio, angle);
}
// ── cube-map shadows (point lights) ──
// local copy of the chunk's cubeToUV: it is declared later in the chunk
// than this insertion point, and GLSL needs it up front
vec2 pcssCubeToUV(vec3 v, float texelSizeY) {
  vec3 absV = abs(v);
  float scaleToCube = 1.0 / max(absV.x, max(absV.y, absV.z));
  absV *= scaleToCube;
  v *= scaleToCube * (1.0 - 2.0 * texelSizeY);
  vec2 planar = v.xy;
  float almostATexel = 1.5 * texelSizeY;
  float almostOne = 1.0 - almostATexel;
  if (absV.z >= almostOne) {
    if (v.z > 0.0)
      planar.x = 4.0 - v.x;
  } else if (absV.x >= almostOne) {
    // ±X face: only planar.x is remapped, planar.y stays v.y (matches the
    // chunk's cubeToUV exactly)
    float signX = sign(v.x);
    planar.x = v.z * signX + 2.0 * signX;
  } else if (absV.y >= almostOne) {
    float signY = sign(v.y);
    planar.x = v.x + 2.0 * signY + 2.0;
    planar.y = v.z * signY - 2.0;
  }
  return vec2(0.125, 0.25) * planar + vec2(0.375, 0.75);
}
// dp is the biased, normalized receiver depth; depth from the cube map is
// "farther = larger" (see texture2DCompare).
// Offsets are applied in DIRECTION space (rotating bd3D by tangent vectors,
// like three's own kernel does), never in atlas UV space: UV offsets cross
// the cube-face seams when the shadow points along ±X / ±Y and sample a
// neighbouring face — hard dark bands and speckle artifacts
float PCSSPointShadow(sampler2D shadowMap, vec3 bd3D, float dp, float texelSizeY) {
  float angle = highPassRandRGB(gl_FragCoord.xy).r * PI2;
  vec3 up = abs(bd3D.y) > 0.99 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
  vec3 tang1 = normalize(cross(bd3D, up));
  vec3 tang2 = normalize(cross(bd3D, tang1));
  float blockerDepthSum = 0.0;
  float blockers = 0.0;
  for (int i = 0; i < PCSS_SAMPLES; i++) {
    vec2 offset = vogelDiskSample(i, PCSS_SAMPLES, angle) * texelSizeY * 2.0 * PENUMBRA_FILTER_SIZE;
    vec3 dir = normalize(bd3D + tang1 * offset.x + tang2 * offset.y);
    float depth = unpackRGBAToDepth(texture2D(shadowMap, pcssCubeToUV(dir, texelSizeY)));
    if (depth < dp) {
      blockerDepthSum += depth;
      blockers++;
    }
  }
  if (blockers == 0.0) {
    return 1.0;
  }
  float avgBlocker = blockerDepthSum / blockers;
  float filterRadius = 1.25 * penumbraSize(dp, avgBlocker);
  float shadow = 0.0;
  for (int i = 0; i < PCSS_SAMPLES; i++) {
    vec2 offset = vogelDiskSample(i, PCSS_SAMPLES, angle) * texelSizeY * (1.0 + filterRadius * PENUMBRA_FILTER_SIZE);
    vec3 dir = normalize(bd3D + tang1 * offset.x + tang2 * offset.y);
    float depth = unpackRGBAToDepth(texture2D(shadowMap, pcssCubeToUV(dir, texelSizeY)));
    #ifdef USE_REVERSED_DEPTH_BUFFER
      shadow += step(depth, dp);
    #else
      shadow += step(dp, depth);
    #endif
  }
  return shadow / float(PCSS_SAMPLES);
}
`;

// Penumbra half-width for a blocker `gap` units in front of the receiver, at
// softness 1: WIDTH_MAX * gap / (gap + WIDTH_GAP). It saturates instead of
// growing linearly, so a thick extrusion far from the plate still keeps a
// readable shadow (gap 10 → 2.5 units, 35 → 5.4, 140 → 8.2) while a crisp
// contact shadow stays crisp. Lower softness scales it down proportionally
const PCSS_WIDTH_MAX = 10.0;
const PCSS_WIDTH_GAP = 30.0;
// The same curve, much wider, for the ambient-occlusion pass: how far around
// the model the plate loses scattered light (gap 10 → 6.5, 35 → 12.5)
const PCSS_AO_WIDTH_MAX = 26.0;
const PCSS_AO_WIDTH_GAP = 30.0;
// Store softness 0–1 from shadowSoftnessToSize's 2..60
const pcssSoftnessOfSize = (size: number) =>
  Math.min(1, Math.max(0, (size - 2) / 58));
// Penumbra half-width (world units) a blocker at `gap` produces
const pcssPenumbra = (max: number, half: number, gap: number) =>
  (max * gap) / (gap + half) + 0.5;

// The blocker search widens through concentric rings, each wide enough to
// cover the penumbra of a blocker up to its gap; it stops at the first ring
// that finds one, so a receiver far from any shadow never pays for the
// widest search (and never picks up distant blockers as grain)
const PCSS_SEARCH_GAPS = [18, 60, 140];
const PCSS_SEARCH_TAPS = [8, 10, 12];
// Bisection steps for the blocker depth: 140 units / 2^6 ≈ 2 units
const PCSS_BISECT_STEPS = 6;

// Three ≥ 0.188 samples point-light shadows through a samplerCubeShadow:
// the depth test happens in hardware, so raw occluder depth can't be read
// and the classic PCSS blocker search is impossible. But a compare at ANY
// reference depth is free, so the occluder depth along a blocked direction
// is recovered by bisection: a probe stays "blocked" while its reference
// point is behind the occluder. Depth values are the face camera's
// non-linear depth (far / range − near·far / range·viewZ); larger = nearer
// to the light. They are converted here to and from a world distance.
//
// The penumbra width is a share of the receiver–occluder gap (not an angle),
// so moving the light further away keeps the blur instead of shrinking it.
const pcssPointGlsl = () => {
  const [t0, t1, t2] = PCSS_SEARCH_TAPS;
  return `
// searchRadii: widest penumbra per blocker-search ring, in world units at
// the receiver; widthMax/widthGap: the saturating penumbra curve; widthScale:
// the softness share of it
float pcssPointShadowImpl( samplerCubeShadow shadowMap, vec3 bd3D, float lightDistance, float depthA, float depthB, vec3 searchRadii, float widthMax, float widthGap, float widthScale ) {
  vec3 absDir = abs( bd3D );
  vec3 tangent = absDir.x > absDir.z ? vec3( 0.0, 1.0, 0.0 ) : vec3( 1.0, 0.0, 0.0 );
  tangent = normalize( cross( bd3D, tangent ) );
  vec3 bitangent = cross( bd3D, tangent );
  float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;

  float blockerSum = 0.0;
  float blockers = 0.0;
  for ( int ring = 0; ring < ${PCSS_SEARCH_GAPS.length}; ring ++ ) {
    int taps = ring == 0 ? ${t0} : ( ring == 1 ? ${t1} : ${t2} );
    // tangent-space offsets are angles: world width / distance to the light
    float radius = ( ring == 0 ? searchRadii.x : ( ring == 1 ? searchRadii.y : searchRadii.z ) ) / lightDistance;
    for ( int i = 0; i < taps; i ++ ) {
      vec2 offset = vogelDiskSample( i, taps, phi + float( ring ) * 2.1 ) * radius;
      vec3 dir = bd3D + ( tangent * offset.x + bitangent * offset.y );
      if ( pcssPointCompare( shadowMap, dir, depthA, depthB, lightDistance, lightDistance ) < 0.5 ) {
        blockerSum += pcssPointBlockerDepth( shadowMap, dir, depthA, depthB, lightDistance, lightDistance );
        blockers += 1.0;
      }
    }
    if ( blockers > 0.0 ) {
      break;
    }
  }
  if ( blockers == 0.0 ) {
    return 1.0;
  }
  float gap = lightDistance - blockerSum / blockers;
  // saturating penumbra (see PCSS_WIDTH_MAX); the +0.5 keeps a crisp edge antialiased
  float width = widthScale * widthMax * gap / ( gap + widthGap ) + 0.5;
  float radius = width / lightDistance;
  // wider penumbrae spread the same tap density over more pixels
  int taps = int( clamp( 8.0 + width * 6.0, 8.0, 64.0 ) );
  float shadow = 0.0;
  for ( int i = 0; i < taps; i ++ ) {
    vec2 offset = vogelDiskSample( i, taps, phi + 1.3 ) * radius;
    vec3 dir = bd3D + ( tangent * offset.x + bitangent * offset.y );
    shadow += pcssPointCompare( shadowMap, dir, depthA, depthB, lightDistance, lightDistance );
  }
  return shadow / float( taps );
}
`;
};

const pcssSearchRadii = (max: number, half: number) => {
  const r = PCSS_SEARCH_GAPS.map((g) => pcssPenumbra(max, half, g).toFixed(2));
  return `vec3( ${r.join(", ")} )`;
};

export const hardwareComparePointShadowGLSL = (size: number) => {
  const softness = pcssSoftnessOfSize(size).toFixed(4);
  return `
#define PCSS_POINT_SHADOWS
#define PCSS_SOFTNESS float(${softness})
#define PCSS_AO_STRENGTH 0.8
#define PCSS_AO_GAMMA 0.6
float pcssPointCompare( samplerCubeShadow shadowMap, vec3 dir, float depthA, float depthB, float lightDistance, float dist ) {
  vec3 absDir = abs( dir );
  float viewZ = dist * max( max( absDir.x, absDir.y ), absDir.z ) / length( dir );
  float dp = depthA + depthB * lightDistance / viewZ;
  return texture( shadowMap, vec4( dir, dp ) );
}
// dist is known to be blocked: walk towards the light until the probe is lit
float pcssPointBlockerDepth( samplerCubeShadow shadowMap, vec3 dir, float depthA, float depthB, float lightDistance, float dist ) {
  float lo = dist;
  float hi = max( lightDistance - ${PCSS_SEARCH_GAPS[2].toFixed(1)}, 1.0 );
  if ( pcssPointCompare( shadowMap, dir, depthA, depthB, lightDistance, hi ) < 0.5 ) {
    return hi;
  }
  for ( int i = 0; i < ${PCSS_BISECT_STEPS}; i ++ ) {
    float mid = 0.5 * ( lo + hi );
    if ( pcssPointCompare( shadowMap, dir, depthA, depthB, lightDistance, mid ) < 0.5 ) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return 0.5 * ( lo + hi );
}
${pcssPointGlsl()}
// 1 = fully lit, 0 = fully shadowed
float pcssPointShadow( samplerCubeShadow shadowMap, vec3 bd3D, float lightDistance, float depthA, float depthB ) {
  return pcssPointShadowImpl( shadowMap, bd3D, lightDistance, depthA, depthB, ${pcssSearchRadii(PCSS_WIDTH_MAX, PCSS_WIDTH_GAP)}, ${PCSS_WIDTH_MAX.toFixed(1)}, ${PCSS_WIDTH_GAP.toFixed(1)}, PCSS_SOFTNESS );
}
// Same, as a wide halo: how much of the scattered light around the shadow
// the model blocks (1 = none). Used by the plate as contact darkening
float pcssPointOcclusion( samplerCubeShadow shadowMap, vec3 bd3D, float lightDistance, float depthA, float depthB ) {
  return pcssPointShadowImpl( shadowMap, bd3D, lightDistance, depthA, depthB, ${pcssSearchRadii(PCSS_AO_WIDTH_MAX, PCSS_AO_WIDTH_GAP)}, ${PCSS_AO_WIDTH_MAX.toFixed(1)}, ${PCSS_AO_WIDTH_GAP.toFixed(1)}, 1.0 );
}
`;
};

// Patches three's shadowmap chunk. Three 0.188 rewrote the shadow pipeline:
// planar shadows use sampler2DShadow and point shadows samplerCubeShadow —
// depth comparison happens in hardware, so the classic PCSS blocker search
// (unpackRGBAToDepth on raw depth texels) is impossible. The patch instead
// scales the built-in vogel-disk kernels' radius (and the point light's tap
// count) by the softness setting, and keeps the GLSL-injection path for
// older three versions whose chunks still expose raw depth texels.
export const patchShadowChunk = (
  chunk: string,
  size: number,
  samples: number,
) => {
  // Hard guard: injecting twice breaks GLSL compilation ("function already
  // has a body"), so patching an already-patched chunk is a no-op
  if (chunk.includes(PATCH_MARKER) || chunk.includes(SOFTNESS_MARKER))
    return chunk;

  // ── three ≥ 0.188 pipeline (hardware depth-compare shadow samplers) ──
  if (!chunk.includes("unpackRGBAToDepth")) {
    // needs vogelDiskSample / interleavedGradientNoise, declared just above
    // the point-light shadow function in this chunk
    const glsl = hardwareComparePointShadowGLSL(size);
    let scaled = chunk.replace(
      "float getPointShadow( samplerCubeShadow",
      glsl + "\nfloat getPointShadow( samplerCubeShadow",
    );
    // point light: hand the receiver over to the PCSS function
    scaled = scaled.replace(
      "float texelSize = shadowRadius / shadowMapSize.x;",
      `return pcssPointShadow( shadowMap, bd3D, lightDistance, depthA, depthB );\n\t\t\tfloat texelSize = shadowRadius / shadowMapSize.x;`,
    );
    // planar (PCF/PCF_SOFT): widen the vogel disk radius
    scaled = scaled.replace(
      "vec2 radius = shadowRadius * texelSize;",
      `vec2 radius = shadowRadius * texelSize * float(${(size / 10).toFixed(2)});`,
    );
    // Marker comment keeps the idempotency guard working for this path
    return scaled.replace(
      "#ifdef USE_SHADOWMAP",
      "// PCSS_SOFTNESS_PATCH\n#ifdef USE_SHADOWMAP",
    );
  }

  // ── legacy pipeline (raw depth texels, unpackRGBAToDepth available) ──
  const glsl = pcssShadowGLSL(size, samples);
  let out = chunk.replace(
    "#ifdef USE_SHADOWMAP",
    "#ifdef USE_SHADOWMAP\n" + glsl,
  );
  // planar: early return before the per-type branches
  out = out.replace(
    "#if defined( SHADOWMAP_TYPE_PCF )",
    "\nreturn PCSS(shadowMap, shadowCoord);\n#if defined( SHADOWMAP_TYPE_PCF )",
  );
  // point: run PCSS and skip the fixed kernel via a dead #elif branch
  // (the kernel line is nested 4 tabs deep inside getPointShadow)
  out = out.replace(
    "#if defined( SHADOWMAP_TYPE_PCF ) || defined( SHADOWMAP_TYPE_PCF_SOFT ) || defined( SHADOWMAP_TYPE_VSM )\n\t\t\t\tvec2 offset = vec2( - 1, 1 ) * shadowRadius * texelSize.y;",
    "#if 1\n\t\t\t\tshadow = PCSSPointShadow( shadowMap, bd3D, dp, texelSize.y );\n\t\t\t#elif 0\n\t\t\t\tvec2 offset = vec2( - 1, 1 ) * shadowRadius * texelSize.y;",
  );
  return out;
};

// drei's SoftShadows reset: dispose every material and recompile, so the
// patched chunk takes effect
export const resetShadowMaterials = (
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
) => {
  scene.traverse((object) => {
    const material = (object as THREE.Mesh).material as
      THREE.Material | THREE.Material[] | undefined;
    if (!material) return;
    gl.properties.remove(material as unknown as object);
    const materials = Array.isArray(material) ? material : [material];
    materials.forEach((m) => m.dispose());
  });
  if (gl.info.programs) gl.info.programs.length = 0;
  gl.compile(scene, camera);
};

// The chunk patch is GLOBAL to the THREE module, and several canvases share
// it (main viewport + crop modal): patching twice injects the GLSL twice and
// the shader fails to compile with "function already has a body". So the
// patch is applied once per size and reference-counted; it is restored only
// when the last user unmounts.
//
// The pristine chunk and applied-size are stored ON the THREE module, not in
// module-level variables: dev HMR re-evaluates this module (resetting its
// variables) while THREE keeps its state — without this, the next patch
// would inject the GLSL into the already-patched chunk and shaders would
// fail to compile until a full reload.
const PRISTINE_KEY = "__pcssPristineShadowmapChunk";
const PATCH_MARKER = "PCSSPointShadow";
// Marker for the three ≥ 0.188 softness-scale path (no GLSL injection)
const SOFTNESS_MARKER = "PCSS_SOFTNESS_PATCH";

// Recover a pristine chunk from one that was patched before the pristine
// copy was saved (e.g. a hot reload reset this module's state, or a
// duplicated module instance patched a second time): strip every injected
// GLSL block. Each block starts at the PENUMBRA_FILTER_SIZE define and ends
// with the tail of the injected template.
const stripInjectedBlocks = (chunk: string) => {
  const header =
    "float PCSSPointShadow(sampler2D shadowMap, vec3 bd3D, float dp, float texelSizeY) {";
  const tail = "  return shadow / float(PCSS_SAMPLES);\n}\n";
  let out = chunk;
  for (;;) {
    const start = out.indexOf("#define PENUMBRA_FILTER_SIZE float(");
    if (start < 0) break;
    const headerIdx = out.indexOf(header, start);
    const tailIdx = headerIdx >= 0 ? out.indexOf(tail, headerIdx) : -1;
    if (tailIdx < 0) break; // unexpected shape — leave the chunk alone
    out = out.slice(0, start) + out.slice(tailIdx + tail.length);
  }
  return out;
};

const shadowChunkState = () => {
  const store = THREE.ShaderChunk as unknown as Record<string, unknown>;
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  if (!store[PRISTINE_KEY]) {
    store[PRISTINE_KEY] = chunk.includes(PATCH_MARKER)
      ? stripInjectedBlocks(chunk)
      : chunk;
  }
  return {
    pristine: store[PRISTINE_KEY] as string,
    get appliedSize() {
      return (store.__pcssAppliedSize as number) ?? -1;
    },
    set appliedSize(v: number) {
      store.__pcssAppliedSize = v;
    },
    isPatched: () => {
      const c = THREE.ShaderChunk.shadowmap_pars_fragment;
      return c.includes(PATCH_MARKER) || c.includes(SOFTNESS_MARKER);
    },
  };
};

let pcssRefCount = 0;

export const acquirePcssShadow = (
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  size: number,
  samples: number,
) => {
  pcssRefCount++;
  ensurePatched(size, samples);
  // this canvas's materials may still be compiled against an older chunk
  // (e.g. the other canvas applied a new softness) — always recompile here
  resetShadowMaterials(gl, scene, camera);
  return () => {
    pcssRefCount--;
    if (pcssRefCount <= 0) {
      pcssRefCount = 0;
      const state = shadowChunkState();
      if (state.isPatched()) {
        THREE.ShaderChunk.shadowmap_pars_fragment = state.pristine;
        state.appliedSize = -1;
        resetShadowMaterials(gl, scene, camera);
      }
    }
  };
};

const ensurePatched = (size: number, samples: number) => {
  const state = shadowChunkState();
  // Idempotent: skip only when the live chunk is actually the patch we want
  if (size === state.appliedSize && state.isPatched()) return;
  THREE.ShaderChunk.shadowmap_pars_fragment = patchShadowChunk(
    state.pristine,
    size,
    samples,
  );
  state.appliedSize = size;
};
