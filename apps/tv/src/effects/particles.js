import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CustomBlending,
  DynamicDrawUsage,
  OneFactor,
  OneMinusSrcAlphaFactor,
  Points,
  ShaderMaterial,
  Vector2,
} from 'three';
import { once } from '../motion.js';

const pixels = new Vector2();

/** A round white glow, to tint. */
export const softDot = once(() => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);

  for (let i = 0; i <= 8; i++) {
    gradient.addColorStop(i / 8, `rgba(255,255,255,${(1 - i / 8) ** 2.4})`);
  }

  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);

  return new CanvasTexture(canvas);
});

/** Soft glowing dots: sparks, embers and ashes. A fixed pool, one draw call. */
export class Particles {
  constructor(count) {
    this.count = count;
    this.next = 0;
    this.alive = 0;
    this.dots = Array.from({ length: count }, () => ({
      age: 1,
      life: 0,
      at: [0, 0, 0],
      speed: [0, 0, 0],
    }));
    this.position = new Float32Array(count * 3);
    this.color = new Float32Array(count * 4);
    this.scale = new Float32Array(count);

    const geometry = new BufferGeometry();

    const attribute = (name, array, items) =>
      geometry.setAttribute(
        name,
        new BufferAttribute(array, items).setUsage(DynamicDrawUsage)
      );

    attribute('position', this.position, 3);
    attribute('dotColor', this.color, 4);
    attribute('dotSize', this.scale, 1);

    const material = new ShaderMaterial({
      uniforms: { uPixels: { value: 1 } },
      vertexShader: /* glsl */ `
        uniform float uPixels;
        attribute vec4 dotColor;
        attribute float dotSize;
        varying vec4 vColor;
        void main() {
          vColor = dotColor;
          vec4 seen = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * seen;
          gl_PointSize = dotSize * uPixels / -seen.z;
        }
      `,
      // Premultiplied: alpha 0 adds light, alpha 1 covers what is behind
      fragmentShader: /* glsl */ `
        varying vec4 vColor;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float soft = max(0.0, 1.0 - r);
          soft *= soft;
          gl_FragColor = vec4(vColor.rgb * soft, vColor.a * soft);
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
    });

    this.object = new Points(geometry, material);
    this.object.frustumCulled = false;
    this.object.renderOrder = 102;
    this.object.onBeforeRender = (renderer, _scene, camera) => {
      renderer.getDrawingBufferSize(pixels);
      material.uniforms.uPixels.value =
        (pixels.y * camera.projectionMatrix.elements[5]) / 2;
    };
  }

  /**
   * @param {import('three').Vector3} at
   * @param {object} dot
   * @param {number[]} dot.speed metres per second
   * @param {number} dot.life seconds
   * @param {number} dot.size metres
   * @param {number[]} dot.color linear red, green and blue
   * @param {number} [dot.cover] 0 adds light, 1 hides what is behind
   * @param {number} [dot.lift] upward pull, metres per second squared
   * @param {number} [dot.drag] how fast it slows down
   * @param {number} [dot.spread] random distance from `at`
   */
  emit(
    at,
    { speed, life, size, color, cover = 0, lift = 0, drag = 1, spread = 0 }
  ) {
    const dot = this.dots[this.next];
    this.next = (this.next + 1) % this.count;
    const off = () => (Math.random() - 0.5) * 2 * spread;
    dot.at = [at.x + off(), at.y + off(), at.z + off()];
    Object.assign(dot, { speed: [...speed], life, size, color, cover });
    Object.assign(dot, { lift, drag, age: 0, seed: Math.random() * 100 });
  }

  update(dt) {
    this.alive = 0;

    for (let i = 0; i < this.count; i++) {
      const dot = this.dots[i];
      dot.age += dt;

      if (dot.age >= dot.life) {
        this.scale[i] = 0;
        this.color.fill(0, i * 4, i * 4 + 4);
        continue;
      }

      this.alive += 1;
      const slow = Math.exp(-dot.drag * dt);
      const { at, speed, seed, age } = dot;
      speed[1] += dot.lift * dt;

      for (let k = 0; k < 3; k++) {
        speed[k] *= slow;
        at[k] += speed[k] * dt;
      }

      // They drift like smoke, not in straight lines
      at[0] += 0.02 * Math.sin(age * 3.1 + seed) * dt;
      const left = 1 - age / dot.life;
      const shown = Math.min(1, age / 0.06) * left * (2 - left);
      const twinkle = 0.8 + 0.2 * Math.sin(age * 19 + seed);
      this.position.set(at, i * 3);
      this.scale[i] = dot.size * (0.5 + 0.5 * left);
      this.color.set(
        [
          dot.color[0] * shown * twinkle,
          dot.color[1] * shown * twinkle,
          dot.color[2] * shown * twinkle,
          dot.cover * shown,
        ],
        i * 4
      );
    }

    const { position, dotColor, dotSize } = this.object.geometry.attributes;
    position.needsUpdate = dotColor.needsUpdate = dotSize.needsUpdate = true;
  }

  dispose() {
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}
