import { Color, DoubleSide, ShaderMaterial } from 'three';
import { air } from '../sky.js';

/**
 * Small things in his hand, lit like he is.
 * @param {string} color
 * @param {object} [look]
 * @param {number} [look.glow] light of its own
 * @param {number} [look.shine] 0 for wood, 1 for polished metal
 * @param {boolean} [look.smooth] round instead of cut in facets
 */
export function clay(color, { glow = 0, shine = 0, smooth = false } = {}) {
  return new ShaderMaterial({
    side: DoubleSide,
    defines: smooth ? { SMOOTH: '' } : {},
    uniforms: {
      uColor: { value: new Color(color) },
      uGlow: { value: glow },
      uShine: { value: shine },
      uShown: { value: 1 },
      uBlood: air.blood,
      uSun: air.sun,
    },
    vertexShader: /* glsl */ `
      varying vec3 vSeen, vRound;
      void main() {
        vec4 seen = modelViewMatrix * vec4(position, 1.0);
        vSeen = seen.xyz;
        vRound = normalMatrix * normal;
        gl_Position = projectionMatrix * seen;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uGlow, uShine, uBlood, uSun;
      varying vec3 vSeen, vRound;
      void main() {
        #ifdef SMOOTH
          vec3 N = normalize(vRound);
          if (dot(N, vSeen) > 0.0) N = -N;
        #else
          vec3 N = normalize(cross(dFdx(vSeen), dFdy(vSeen)));
        #endif
        vec3 V = normalize(-vSeen);
        vec3 toKey = normalize(vec3(0.5, 0.35, 0.8));
        float key = max(0.0, dot(N, toKey));
        float sky = max(0.0, dot(N, normalize(vec3(-0.5, 0.75, -0.1))));
        vec3 light = mix(vec3(0.16, 0.2, 0.24), vec3(0.42, 0.42, 0.44), uSun);
        light += key * vec3(1.0, 0.78, 0.6) * (1.0 - 0.35 * uBlood);
        vec3 above = mix(vec3(0.35, 0.6, 0.7), vec3(1.1, 0.75, 0.45), uSun);
        light += sky * mix(above, vec3(1.1, 0.16, 0.1), uBlood);
        vec3 color = uColor * (light + uGlow);
        float gleam = pow(max(0.0, dot(N, normalize(toKey + V))), 28.0);
        float edge = pow(1.0 - max(0.0, dot(N, V)), 3.0);
        color += uShine * (mix(vec3(1.0), uColor, 0.4) * gleam * 1.1 + above * edge * 0.4);
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}
