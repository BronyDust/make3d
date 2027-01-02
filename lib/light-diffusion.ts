import * as THREE from "three";

// Shared by every lit material in the scene: how much the light wraps around
// a surface (0 = hard terminator, higher = softer)
export const LIGHT_WRAP = { value: 0 };

// Highest wrap at Diffusion 1
const MAX_WRAP = 0.6;

// Patch for MeshPhysicalMaterial: a point light has a razor-sharp
// light/shadow terminator, while a diffused source (softbox) shades faces
// gradually. Wraps the diffuse term so faces turn into shade smoothly
export const LIGHT_DIFFUSION_SHADER = {
  onBeforeCompile: (shader: {
    uniforms: Record<string, THREE.IUniform>;
    fragmentShader: string;
  }) => {
    shader.uniforms.lightWrap = LIGHT_WRAP;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform float lightWrap;",
      )
      .replace(
        "float dotNL = saturate( dot( geometryNormal, directLight.direction ) );",
        "float dotNL = saturate( ( dot( geometryNormal, directLight.direction ) + lightWrap ) / ( 1.0 + lightWrap ) );",
      );
  },
  customProgramCacheKey: () => "light-diffusion",
};

export const setLightDiffusion = (diffusion: number) => {
  LIGHT_WRAP.value = Math.min(1, Math.max(0, diffusion)) * MAX_WRAP;
};

// ─── Realistic shading layers ───────────────────────────────────────────────
// Both are shader-only (no extra lights or passes) so the scene keeps its
// single key light and the export stays WYSIWYG.

// Reflex: light bouncing off the surroundings back onto the model. A virtual
// fill from the opposite side of the key light, slightly below, at a share
// of its intensity. It only reaches faces the key light turns away from
// (1 − key term), so the core shadow between the two stays the darkest zone
const REFLEX_SHARE = 0.18;
export const REFLEX_KEY_DIR = { value: new THREE.Vector3(0, 0, 1) };
export const REFLEX_DIR = { value: new THREE.Vector3(0, -0.2, 1) };
export const REFLEX_COLOR = { value: new THREE.Color(0, 0, 0) };

// keyDir: unit vector from the model towards the key light (world space)
export const setLightReflex = (
  keyDir: THREE.Vector3,
  color: THREE.Color,
  intensity: number,
) => {
  REFLEX_KEY_DIR.value.copy(keyDir).normalize();
  const reflex = REFLEX_DIR.value;
  reflex.set(-keyDir.x, keyDir.y >= 0 ? -0.2 : 0.2, keyDir.z).normalize();
  REFLEX_COLOR.value.copy(color).multiplyScalar(REFLEX_SHARE * intensity);
};

const REFLEX_GLSL = `
{
  float reflexKey = saturate( dot( geometryNormal, normalize( reflexKeyDir ) ) );
  float reflexWrap = saturate( ( dot( geometryNormal, normalize( reflexDir ) ) + 0.25 ) / 1.25 );
  reflectedLight.directDiffuse += reflexColor * ( reflexWrap * ( 1.0 - reflexKey ) ) * BRDF_Lambert( material.diffuseColor );
}`;

const REFLEX_EXPORT = `
  shader.uniforms.reflexKeyDir = reflexKeyDir;
  shader.uniforms.reflexDir = reflexDir;
  shader.uniforms.reflexColor = reflexColor;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\\nuniform vec3 reflexKeyDir;\\nuniform vec3 reflexDir;\\nuniform vec3 reflexColor;')
    .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\\n' + ${JSON.stringify(REFLEX_GLSL)});
`;

type Shader = {
  uniforms: Record<string, THREE.IUniform>;
  fragmentShader: string;
};

const withReflex = (shader: Shader) => {
  shader.uniforms.reflexKeyDir = REFLEX_KEY_DIR;
  shader.uniforms.reflexDir = REFLEX_DIR;
  shader.uniforms.reflexColor = REFLEX_COLOR;
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      "#include <common>\nuniform vec3 reflexKeyDir;\nuniform vec3 reflexDir;\nuniform vec3 reflexColor;",
    )
    .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>\n${REFLEX_GLSL}`);
};

// Model materials: light diffusion + reflex
export const MODEL_LIGHT_SHADER = {
  onBeforeCompile: (shader: Shader) => {
    LIGHT_DIFFUSION_SHADER.onBeforeCompile(shader);
    withReflex(shader);
  },
  customProgramCacheKey: () => "light-diffusion+reflex",
};

// Plate material: light diffusion + contact darkening. The model blocks the
// scattered light around its shadow too, so the plate loses part of its
// ambient term in a wide halo (pcssPointOcclusion from the shadow-map patch,
// three ≥ 0.188 only). A gamma < 1 gives thin strokes a visible halo too
export const PLATE_LIGHT_SHADER = {
  onBeforeCompile: (shader: Shader) => {
    LIGHT_DIFFUSION_SHADER.onBeforeCompile(shader);
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <lights_fragment_end>",
      `#include <lights_fragment_end>
#if defined( PCSS_POINT_SHADOWS ) && NUM_POINT_LIGHT_SHADOWS > 0
{
  // point light 0 is the key light
  vec3 lightToPosition = vPointShadowCoord[ 0 ].xyz;
  float lightDistance = length( lightToPosition );
  // depthA / depthB as getPointShadow derives them (depthB is per unit of
  // distance to the light)
  float range = pointLightShadows[ 0 ].shadowCameraFar - pointLightShadows[ 0 ].shadowCameraNear;
  float occlusion = pcssPointOcclusion(
    pointShadowMap[ 0 ],
    lightToPosition / lightDistance,
    lightDistance,
    pointLightShadows[ 0 ].shadowCameraFar / range + pointLightShadows[ 0 ].shadowBias,
    - pointLightShadows[ 0 ].shadowCameraNear * pointLightShadows[ 0 ].shadowCameraFar / ( range * lightDistance )
  );
  reflectedLight.indirectDiffuse *= 1.0 - PCSS_AO_STRENGTH * pow( 1.0 - occlusion, PCSS_AO_GAMMA );
}
#endif`,
    );
  },
  customProgramCacheKey: () => "light-diffusion+plate-occlusion",
};

// The same patch as the source string for the Get Code export
export const LIGHT_DIFFUSION_EXPORT = `
// Diffused light: wraps the diffuse term so the light/shadow terminator is soft
const lightWrap = { value: ${MAX_WRAP.toFixed(2)} * LIGHT_DIFFUSION_VALUE };
const applyLightDiffusion = (material) => {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.lightWrap = lightWrap;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\\nuniform float lightWrap;')
      .replace(
        'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );',
        'float dotNL = saturate( ( dot( geometryNormal, directLight.direction ) + lightWrap ) / ( 1.0 + lightWrap ) );',
      );
  };
${REFLEX_EXPORT}
  material.customProgramCacheKey = () => 'light-diffusion+reflex';
};
// Reflex: light bouncing back onto the model from the opposite side of the
// key light — set it from the light's direction, color and intensity
const reflexKeyDir = { value: new THREE.Vector3(0, 0, 1) };
const reflexDir = { value: new THREE.Vector3(0, -0.2, 1) };
const reflexColor = { value: new THREE.Color(0, 0, 0) };
const setLightReflex = (keyDir, color, intensity) => {
  reflexKeyDir.value.copy(keyDir).normalize();
  reflexDir.value.set(-keyDir.x, keyDir.y >= 0 ? -0.2 : 0.2, keyDir.z).normalize();
  reflexColor.value.copy(color).multiplyScalar(${REFLEX_SHARE} * intensity);
};
`;

