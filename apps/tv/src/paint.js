import { Color, MeshBasicMaterial, Vector3 } from 'three';

/**
 * Hybrid cinematic shader tuned for 60 fps @ 1080p on Android TV (Mali-G52).
 *
 * - Big surfaces (Skin, Cape, Tunic, Hair, Lantern, etc.) compute the full
 *   6-term lighting model (hemisphere + warm key + skin SSS wrap + cool fill +
 *   dynamic flickering lantern + specular + dual moon rim) per vertex and
 *   multiply by 1024px Cycles-baked albedo/AO/micro-bump textures in 1 fragment
 *   FMA instruction.
 * - Tiny high-gloss hero surfaces (Eyes, Brass buttons & moon pendant — <1.5%
 *   of screen pixels) compute the same model per pixel for razor-sharp wet eye
 *   catchlights and metallic gleams.
 */
const LIGHT_UNIFORMS = /* glsl */ `
  uniform vec3 uSky, uGround, uUp;
  uniform vec3 uKeyColor, uKeyDir;
  uniform vec3 uFillColor, uFillDir;
  uniform vec3 uFlameColor, uFlamePos;
  uniform vec3 uSpellColor, uSpellPos;
  uniform vec3 uRimColor;
  uniform vec3 uGain;
  uniform float uWrap, uSss, uSpec, uShininess, uMetal, uMoon, uFlameGain;
`;

const VERT_LIT_PARS = /* glsl */ `
  ${LIGHT_UNIFORMS}
  varying vec3 vLit;
  varying vec3 vAdd;
`;

const VERT_LIT_BODY = /* glsl */ `
  #include <project_vertex>
  vec3 V = normalize(-mvPosition.xyz);
  vec3 N = normalize(transformedNormal);
  if (dot(N, V) < 0.0) N = -N;

  float nUp = dot(N, uUp);
  vec3 diffuse = mix(uGround, uSky, 0.5 + 0.5 * nUp);

  float kDot = dot(N, uKeyDir);
  diffuse += uKeyColor * max(0.0, (kDot + uWrap) / (1.0 + uWrap));
  if (uSss > 0.0) {
    float sssBand = smoothstep(-0.35, 0.45, kDot) * (1.0 - max(0.0, kDot));
    diffuse += uKeyColor * vec3(1.0, 0.36, 0.18) * (sssBand * uSss);
  }

  diffuse += uFillColor * max(0.0, (dot(N, uFillDir) + uWrap) / (1.0 + uWrap));

  vec3 toFlame = uFlamePos - mvPosition.xyz;
  float d2 = dot(toFlame, toFlame);
  vec3 Lf = toFlame * inversesqrt(max(d2, 0.0001));
  float fAtten = smoothstep(2.4, 0.0, d2) / (0.045 + d2);
  vec3 flameLight = uFlameColor * (fAtten * uFlameGain);
  diffuse += flameLight * max(0.0, (dot(N, Lf) + 0.25) / 1.25);

  vec3 toSpell = uSpellPos - mvPosition.xyz;
  float s2d = dot(toSpell, toSpell);
  vec3 Ls = toSpell * inversesqrt(max(s2d, 0.0001));
  vec3 spellLight = uSpellColor * (smoothstep(1.2, 0.0, s2d) / (0.03 + s2d));
  diffuse += spellLight * max(0.0, (dot(N, Ls) + 0.25) / 1.25);

  vec3 spec = vec3(0.0);
  if (uSpec > 0.0) {
    vec3 Hk = normalize(uKeyDir + V);
    float nhk = max(0.0, dot(N, Hk));
    float sk = nhk / (uShininess - uShininess * nhk + nhk);
    vec3 Hf = normalize(Lf + V);
    float nhf = max(0.0, dot(N, Hf));
    float s2 = uShininess * 0.8;
    float sf = nhf / (s2 - s2 * nhf + nhf);
    spec = (uKeyColor * sk + flameLight * sf * 1.35) * uSpec;
    if (uMetal > 0.0) {
      vec3 R = reflect(-V, N);
      float rHemi = 0.5 + 0.5 * dot(R, uUp);
      spec += mix(uGround * 1.4, uSky * 2.1, rHemi) * (0.38 * uMetal);
    }
  }

  float edge = 1.0 - max(0.0, dot(N, V));
  float fresnel = edge * edge * edge;
  float rimMask = clamp(0.25 + 0.75 * max(0.0, nUp) + 0.45 * abs(N.x), 0.0, 1.0);
  vec3 rim = uRimColor * (fresnel * rimMask * uMoon);
  #ifdef USE_COLOR
    float vLum = clamp(dot(vColor.rgb, vec3(0.3, 0.59, 0.11)) * 4.5 + 0.14, 0.0, 1.0);
    rim *= vLum;
  #endif

  vLit = diffuse * uGain * (1.0 - 0.65 * uMetal);
  // Metal tints specular by base color in fragment; dielectric adds directly
  vAdd = spec * (1.0 - uMetal) + rim;
  if (uMetal > 0.0) {
    vLit += spec * uMetal * uGain;
  }
`;

// ---- Per-pixel variant for tiny hero surfaces (Eyes, Brass buttons & pendant)

const PIXEL_VERT_PARS = /* glsl */ `
  varying vec3 vViewPos;
  varying vec3 vViewNormal;
`;

const PIXEL_VERT_BODY = /* glsl */ `
  #include <project_vertex>
  vViewPos = -mvPosition.xyz;
  vViewNormal = normalize(transformedNormal);
`;

const PIXEL_FRAG_PARS = /* glsl */ `
  ${LIGHT_UNIFORMS}
  varying vec3 vViewPos;
  varying vec3 vViewNormal;
`;

const PIXEL_FRAG_BODY = /* glsl */ `
  mediump vec3 V = normalize(vViewPos);
  mediump vec3 N = normalize(vViewNormal);
  if (!gl_FrontFacing) N = -N;

  mediump vec3 base = diffuseColor.rgb * uGain;
  mediump vec3 diffColor = base * (1.0 - 0.65 * uMetal);
  mediump vec3 specTint = mix(vec3(1.0), base, uMetal);

  mediump float nUp = dot(N, uUp);
  mediump vec3 diffuse = mix(uGround, uSky, 0.5 + 0.5 * nUp);
  mediump float kDot = dot(N, uKeyDir);
  diffuse += uKeyColor * max(0.0, (kDot + uWrap) / (1.0 + uWrap));
  diffuse += uFillColor * max(0.0, (dot(N, uFillDir) + uWrap) / (1.0 + uWrap));

  mediump vec3 toFlame = uFlamePos + vViewPos;
  mediump float d2 = dot(toFlame, toFlame);
  mediump vec3 Lf = toFlame * inversesqrt(max(d2, 0.0001));
  mediump float fAtten = smoothstep(2.4, 0.0, d2) / (0.045 + d2);
  mediump vec3 flameLight = uFlameColor * (fAtten * uFlameGain);
  diffuse += flameLight * max(0.0, (dot(N, Lf) + 0.25) / 1.25);

  mediump vec3 toSpell = uSpellPos + vViewPos;
  mediump float s2d = dot(toSpell, toSpell);
  mediump vec3 Ls = toSpell * inversesqrt(max(s2d, 0.0001));
  mediump vec3 spellLight = uSpellColor * (smoothstep(1.2, 0.0, s2d) / (0.03 + s2d));
  diffuse += spellLight * max(0.0, (dot(N, Ls) + 0.25) / 1.25);

  mediump vec3 Hk = normalize(uKeyDir + V);
  mediump float sk = pow(max(0.0, dot(N, Hk)), uShininess);
  mediump vec3 Hf = normalize(Lf + V);
  mediump float sf = pow(max(0.0, dot(N, Hf)), uShininess * 0.8);
  mediump float ss = pow(max(0.0, dot(N, normalize(Ls + V))), uShininess * 0.8);
  mediump vec3 spec = (uKeyColor * sk + flameLight * sf * 1.35 + spellLight * ss) * uSpec;
  if (uMetal > 0.0) {
    mediump vec3 R = reflect(-V, N);
    mediump float rHemi = 0.5 + 0.5 * dot(R, uUp);
    spec += mix(uGround * 1.4, uSky * 2.1, rHemi) * (0.38 * uMetal);
  }
  spec *= specTint;

  mediump float edge = 1.0 - max(0.0, dot(N, V));
  mediump float fresnel = edge * edge * edge;
  mediump float rimMask = clamp(0.25 + 0.75 * max(0.0, nUp) + 0.45 * abs(N.x), 0.0, 1.0);
  mediump vec3 rim = uRimColor * (fresnel * rimMask * uMoon);

  vec3 outgoingLight = diffColor * diffuse + spec + rim;
`;

/** The light from above, at dawn and by day. */
const DAWN = [
  new Color('#d08a72').multiplyScalar(0.6),
  new Color('#cfe2ea').multiplyScalar(0.72),
];

const DAWN_RIM = new Color('#ffa869');
const BLOOD_RIM = new Color('#ff4a36');
const BLOOD_FLAME = new Color('#ff2a14').multiplyScalar(0.26);

const WORLD_UP = new Vector3(0, 1, 0);

/** Shared lighting rig matched to narrator.blend's Cycles lights. */
export class Lights {
  constructor() {
    this.key = new Vector3(1.0, 0.35, 1.7).normalize();
    this.fill = new Vector3(-1.3, 0.12, 1.9).normalize();
    this.uniforms = {
      uSky: { value: new Color('#5f8f9c').multiplyScalar(0.45) },
      uGround: { value: new Color('#241610').multiplyScalar(0.55) },
      uUp: { value: new Vector3(0, 1, 0) },
      uKeyColor: { value: new Color('#ffd4ad').multiplyScalar(1.35) },
      uKeyDir: { value: new Vector3() },
      uFillColor: { value: new Color('#80add9').multiplyScalar(0.42) },
      uFillDir: { value: new Vector3() },
      uFlameColor: { value: new Color('#ff8533').multiplyScalar(0.22) },
      uFlamePos: { value: new Vector3() },
      // Whatever he conjures in his hand (see effects/); black when nothing is
      uSpellColor: { value: new Color(0, 0, 0) },
      uSpellPos: { value: new Vector3() },
      uRimColor: { value: new Color('#7ec0d8') },
    };
    this.flameColor = this.uniforms.uFlameColor.value.clone();
    this.flame = this.flameColor.clone();
    this.rimColor = this.uniforms.uRimColor.value.clone();
    this.skyColor = this.uniforms.uSky.value.clone();
    this.fillColor = this.uniforms.uFillColor.value.clone();
    this.keyColor = this.uniforms.uKeyColor.value.clone();
  }

  /**
   * @param {number} blood 0 on a normal night, 1 under a blood moon
   * @param {number} sun 0 at night, 0.5 on the horizon, 1 in broad daylight
   */
  tint(blood, sun) {
    const { uRimColor, uKeyColor, uSky, uFillColor } = this.uniforms;
    const low = Math.min(1, sun * 2);
    const high = Math.max(0, sun * 2 - 1);

    const mix = (value, night) =>
      value.copy(night).lerp(DAWN[0], low).lerp(DAWN[1], high);

    mix(uSky.value, this.skyColor);
    uRimColor.value
      .copy(this.rimColor)
      .lerp(DAWN_RIM, low * (1 - 0.35 * high))
      .lerp(BLOOD_RIM, blood);
    uKeyColor.value
      .copy(this.keyColor)
      .multiplyScalar((1 - 0.3 * blood) * (1 + 0.12 * high));
    uFillColor.value.copy(this.fillColor).multiplyScalar(1 + 0.8 * high);
    this.flame.copy(this.flameColor).lerp(BLOOD_FLAME, blood);
  }

  /** Updates view-space light directions and dynamic lantern position each frame. */
  update(camera, flameAnchor, flicker) {
    const { uUp, uKeyDir, uFillDir, uFlamePos, uFlameColor } = this.uniforms;
    uUp.value.copy(WORLD_UP).transformDirection(camera.matrixWorldInverse);
    uKeyDir.value.copy(this.key).transformDirection(camera.matrixWorldInverse);
    uFillDir.value
      .copy(this.fill)
      .transformDirection(camera.matrixWorldInverse);
    flameAnchor
      .getWorldPosition(uFlamePos.value)
      .applyMatrix4(camera.matrixWorldInverse);
    uFlameColor.value.copy(this.flame).multiplyScalar(flicker);
  }

  /**
   * Lights him from what he conjured.
   * @param {Color} color black turns it off
   * @param {Vector3} at in the world
   */
  cast(color, at, camera) {
    this.uniforms.uSpellColor.value.copy(color);
    this.uniforms.uSpellPos.value
      .copy(at)
      .applyMatrix4(camera.matrixWorldInverse);
  }

  /** Builds a painted material: vertex-lit for large surfaces, per-pixel for tiny glossy heroes. */
  paint(
    material,
    {
      gain = [1, 1, 1],
      wrap = 0.1,
      sss = 0,
      spec = 0,
      shininess = 24,
      metal = 0,
      moon = 0.3,
      flameGain = 1.0,
      alphaTest = 0,
      perPixel = false,
    } = {}
  ) {
    const painted = new MeshBasicMaterial({
      name: material.name,
      color: material.color,
      map: material.map,
      side: material.side,
      vertexColors: material.vertexColors,
      transparent: alphaTest > 0 ? false : material.transparent,
      alphaTest: alphaTest || material.alphaTest,
    });

    const own = {
      uGain: { value: new Vector3(...gain) },
      uWrap: { value: wrap },
      uSss: { value: sss },
      uSpec: { value: spec },
      uShininess: { value: shininess },
      uMetal: { value: metal },
      uMoon: { value: moon },
      uFlameGain: { value: flameGain },
    };

    painted.own = own;
    painted.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms, painted.own);

      if (perPixel) {
        shader.vertexShader = shader.vertexShader
          .replace('void main() {', `${PIXEL_VERT_PARS}\nvoid main() {`)
          .replace('#include <project_vertex>', PIXEL_VERT_BODY);
        shader.fragmentShader = shader.fragmentShader
          .replace('void main() {', `${PIXEL_FRAG_PARS}\nvoid main() {`)
          .replace(
            'vec3 outgoingLight = reflectedLight.indirectDiffuse;',
            PIXEL_FRAG_BODY
          );
      } else {
        shader.vertexShader = shader.vertexShader
          .replace('void main() {', `${VERT_LIT_PARS}\nvoid main() {`)
          .replace('#include <project_vertex>', VERT_LIT_BODY);
        shader.fragmentShader = shader.fragmentShader
          .replace('void main() {', 'varying vec3 vLit, vAdd;\nvoid main() {')
          .replace(
            'vec3 outgoingLight = reflectedLight.indirectDiffuse;',
            'vec3 outgoingLight = diffuseColor.rgb * vLit + vAdd;'
          );
      }
    };

    painted.customProgramCacheKey = () =>
      perPixel ? 'painted-px' : 'painted-vx';

    return painted;
  }
}
