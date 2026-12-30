import {
  BufferAttribute,
  BufferGeometry,
  LinearFilter,
  Mesh,
  Scene,
  ShaderMaterial,
  WebGLRenderTarget,
} from 'three';
import { clamp, ease } from './motion.js';

/** Where the sun rises and sets: from the left and bottom of the picture. */
export const SUN = [0.735, 0.44];

/** What the air is like, for everything drawn in it. */
export const air = {
  /** 0 on a normal night, 1 under a blood moon. */
  blood: { value: 0 },
  /** 0 at night, 0.5 with the sun on the horizon, 1 in broad daylight. */
  sun: { value: 0 },
  stars: { value: 0 },
  time: { value: 0 },
};

/** Follows what the clips ask of the sky, and stays there in between. */
export class Sky {
  constructor() {
    this.sun = { from: 0, to: 0, at: 0, over: 1 };
    this.stars = { from: 0, to: 0, at: 0, over: 1 };
    this.plan = [];
    this.now = 0;
  }

  /** @param {{ at?: number, over?: number, sun?: number, stars?: number }[]} plan */
  follow(plan = []) {
    this.skip();
    this.plan = [...plan];
  }

  /** The clip is over: whatever it still had to do starts now. */
  skip() {
    for (const step of this.plan) this.start(step);
    this.plan = [];
  }

  rest() {
    this.plan = [{ sun: 0, stars: 0, over: 1.5 }];
    this.skip();
  }

  start({ over = 2, ...goals }) {
    for (const name of ['sun', 'stars']) {
      if (!(name in goals)) continue;
      const from = air[name].value;
      this[name] = { from, to: goals[name], at: this.now, over };
    }
  }

  update(said, dt) {
    this.now += dt;
    air.time.value = this.now;

    while (this.plan.length > 0 && said >= (this.plan[0].at ?? 0)) {
      this.start(this.plan.shift());
    }

    for (const name of ['sun', 'stars']) {
      const { from, to, at, over } = this[name];
      const k = ease(0, 1, clamp((this.now - at) / over, 0, 1));
      air[name].value = from + (to - from) * k;
    }
  }
}

const WHOLE_SCREEN = new BufferGeometry().setAttribute(
  'position',
  new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)
);

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.99999, 1.0);
  }
`;

/**
 * The sky from dawn to dusk, painted small and stretched behind the trees: it
 * is all soft, and too much work for a TV to paint pixel by pixel.
 */
class Daylight {
  constructor() {
    this.target = new WebGLRenderTarget(480, 270, { depthBuffer: false });

    const material = new ShaderMaterial({
      uniforms: { uSun: air.sun, uTime: air.time },
      vertexShader: VERTEX,
      fragmentShader: /* glsl */ `
      uniform float uSun, uTime;
      varying vec2 vUv;

      vec3 daySky(float far) {
        float up = clamp((vUv.y - 0.4) / 0.6, 0.0, 1.0);
        vec3 low = mix(vec3(0.96, 0.5, 0.26), vec3(0.86, 0.9, 0.84), smoothstep(0.55, 1.0, uSun));
        vec3 high = mix(vec3(0.28, 0.25, 0.42), vec3(0.4, 0.66, 0.8), smoothstep(0.5, 1.0, uSun));
        vec3 sky = mix(low, high, smoothstep(0.0, 0.85, up));
        vec3 warm = mix(vec3(1.0, 0.5, 0.2), vec3(1.0, 0.92, 0.7), smoothstep(0.5, 1.0, uSun));
        sky += warm * (0.42 * exp(-3.2 * far) + 0.3 * exp(-11.0 * far));
        sky = mix(sky, mix(vec3(1.0, 0.8, 0.5), vec3(1.0, 0.97, 0.86), uSun),
          smoothstep(0.079, 0.075, far));
        // Long flat clouds
        float band = sin(vUv.y * 38.0 + 1.3 * sin(vUv.x * 5.0 + uTime * 0.02))
          * sin(vUv.x * 7.0 - uTime * 0.03 + vUv.y * 9.0);
        sky += warm * 0.1 * smoothstep(0.45, 0.95, band) * smoothstep(0.02, 0.3, up);
        return min(sky, vec3(1.0));
      }

      void main() {
        float lift = -0.17 + 0.32 * uSun + 0.24 * uSun * uSun;
        vec2 toSun = (vUv - vec2(${SUN[0]}, ${SUN[1]} + lift)) * vec2(16.0 / 9.0, 1.0);
        float far = length(toSun);
        // And how much of the sun gets into the trees
        gl_FragColor = vec4(daySky(far), exp(-4.0 * far));
      }
    `,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });

    const mesh = new Mesh(WHOLE_SCREEN, material);
    mesh.frustumCulled = false;
    this.scene = new Scene().add(mesh);
  }

  /** Before the picture itself, not in the middle of it. */
  paint(renderer, camera) {
    if (air.sun.value === 0) return;
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, camera);
    renderer.setRenderTarget(null);
  }
}

/**
 * Full-screen forest backdrop drawn at z = 1.0 AFTER the opaque narrator so
 * Early-Z rejects the ~40% of screen pixels hidden behind him.
 *
 * `forest` is the night painted by Cycles, `trees` tells sky and trees apart
 * (see export_sky.py): the other skies are painted here.
 */
export function paintBackdrop(forest, trees) {
  for (const texture of [forest, trees]) {
    texture.generateMipmaps = false;
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;
  }

  const daylight = new Daylight();

  const material = new ShaderMaterial({
    uniforms: {
      uForest: { value: forest },
      uTrees: { value: trees },
      uDay: { value: daylight.target.texture },
      uBlood: air.blood,
      uSun: air.sun,
      uStars: air.stars,
      uTime: air.time,
    },
    vertexShader: VERTEX,
    // forest.jpg is already sRGB and tone-mapped by Cycles: it is drawn as it is
    fragmentShader: /* glsl */ `
      uniform sampler2D uForest, uTrees, uDay;
      uniform float uBlood, uSun, uStars, uTime;
      varying vec2 vUv;

      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      vec3 bloodNight(vec3 color) {
        // From the middle of the moon, in moon radiuses
        vec2 off = (vUv - vec2(0.318, 0.814)) * vec2(16.0 / 9.0, 1.0) / 0.236;
        float light = dot(color, vec3(0.3, 0.59, 0.11));
        float haze = exp(-0.55 * max(0.0, length(off) - 0.6));
        vec3 night = mix(color * vec3(0.6, 0.55, 0.62), light * vec3(1.3, 0.3, 0.26), haze);
        // The red slides over the moon like an eclipse
        float red = smoothstep(0.0, 0.5, uBlood * 2.6 - 1.05 - off.x);
        float rim = smoothstep(0.2, 1.0, length(off));
        vec3 moon = color * mix(vec3(0.98, 0.3, 0.17), vec3(0.72, 0.1, 0.07), rim);
        float isMoon = smoothstep(0.55, 0.68, light) * step(length(off), 1.06);
        return mix(mix(color, night, uBlood), mix(color, moon, red), isMoon);
      }

      vec3 stars(vec2 uv) {
        vec2 cell = uv * vec2(64.0, 36.0);
        vec2 id = floor(cell);
        float pick = hash(id);
        vec2 at = 0.2 + 0.6 * vec2(hash(id + 3.1), hash(id + 7.7));
        float twinkle = 0.65 + 0.35 * sin(uTime * (1.0 + 3.0 * pick) + pick * 40.0);
        float dot_ = smoothstep(0.09 * (0.5 + pick), 0.0, length(fract(cell) - at));
        return vec3(0.85, 0.92, 1.0) * dot_ * step(0.8, pick) * twinkle;
      }

      void main() {
        vec3 color = texture2D(uForest, vUv).rgb;

        if (uSun > 0.0 || uStars > 0.0) {
          float tree = texture2D(uTrees, vUv).r;
          float isTree = smoothstep(0.02, 0.42, tree);

          if (uStars > 0.0) {
            float light = dot(color, vec3(0.3, 0.59, 0.11));
            color += stars(vUv) * uStars * (1.0 - isTree) * (1.0 - smoothstep(0.4, 0.6, light));
          }

          if (uSun > 0.0) {
            vec4 day = texture2D(uDay, vUv);
            vec3 sky = day.rgb;
            // The further the tree, the more air in front of it
            float near = smoothstep(0.4, 1.0, tree);
            vec3 wood = mix(vec3(0.1, 0.085, 0.12), vec3(0.1, 0.22, 0.17), smoothstep(0.5, 1.0, uSun));
            vec3 mist = mix(sky, vec3(0.62, 0.42, 0.42), 0.55 * (1.0 - smoothstep(0.55, 1.0, uSun)));
            vec3 trees = mix(mist * 0.72, wood, 0.32 + 0.66 * near);
            trees += vec3(1.0, 0.6, 0.3) * 0.1 * day.a * (1.0 - near);
            color = mix(color, mix(sky, trees, isTree), smoothstep(0.02, 0.42, uSun));
          }
        }

        if (uBlood > 0.0) color = bloodNight(color);
        gl_FragColor = vec4(color, 1.0);
      }
    `,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
  });

  const mesh = new Mesh(WHOLE_SCREEN, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 50;
  mesh.paint = (renderer, camera) => daylight.paint(renderer, camera);

  return mesh;
}
