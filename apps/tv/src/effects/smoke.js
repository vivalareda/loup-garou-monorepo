import {
  CanvasTexture,
  Color,
  CustomBlending,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
} from 'three';

/** Colors come multiplied by alpha: alpha 0 adds light, 1 hides what is behind. */
export const PREMULTIPLIED = {
  transparent: true,
  depthWrite: false,
  blending: CustomBlending,
  blendSrc: OneFactor,
  blendDst: OneMinusSrcAlphaFactor,
};

/** Both halves of a face from its right one. */
export const mirrored = (points) => [
  ...points,
  ...points.map(([x, y]) => [-x, y]).toReversed(),
];

/** Paints on a square canvas, in units of its width with 0, 0 in the middle. */
export function drawing(draw) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const context = canvas.getContext('2d');
  context.setTransform(330, 0, 0, -330, 256, 256);

  const blot = (color, blur, points) => {
    context.filter = `blur(${blur}px)`;
    context.fillStyle = color;
    context.beginPath();

    for (const [x, y] of points) context.lineTo(x, y);
    context.fill();
  };

  const both = (color, blur, points) => {
    blot(color, blur, points);
    blot(
      color,
      blur,
      points.map(([x, y]) => [-x, y])
    );
  };

  draw({ blot, both });

  return new CanvasTexture(canvas);
}

/** A drawing turned into living smoke. */
export function shadowMaterial(
  map,
  {
    body = [0.007, 0.004, 0.008],
    detail = [0.17, 0.02, 0.018],
    rim = [0.3, 0.018, 0.01],
    cover = 0.97,
    wild = 0.026,
  } = {}
) {
  return new ShaderMaterial({
    ...PREMULTIPLIED,
    uniforms: {
      uMap: { value: map },
      uTime: { value: 0 },
      uShown: { value: 0 },
      uBody: { value: new Color(...body) },
      uDetail: { value: new Color(...detail) },
      uRim: { value: new Color(...rim) },
      uCover: { value: cover },
      uWild: { value: wild },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uTime, uShown, uCover, uWild;
      uniform vec3 uBody, uDetail, uRim;
      varying vec2 vUv;

      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f *= f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
                   mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }

      void main() {
        vec2 flow = vUv * 11.0 - vec2(0.0, uTime * 1.6);
        vec2 push = vec2(noise(flow), noise(flow + 7.3)) - 0.5;
        float wild = uWild + 0.16 * (1.0 - uShown);
        vec4 ink = texture2D(uMap, vUv + push * wild);
        // It gathers out of the smoke
        float n = noise(vUv * 6.0 - vec2(0.0, uTime * 0.7));
        float a = ink.a * smoothstep(0.0, 0.45, uShown * 1.45 - n);
        float rim = smoothstep(0.1, 0.45, ink.a) * smoothstep(0.98, 0.6, ink.a);
        // Brighter on the moon's side, and uneven like fur
        rim *= (0.25 + 0.75 * smoothstep(0.3, 0.8, vUv.x * 0.6 + vUv.y * 0.5))
          * (0.35 + 0.9 * noise(vUv * 38.0));
        vec3 color = uBody + ink.r * uDetail;
        color += rim * uRim;
        gl_FragColor = vec4(color * a, a * uCover);
        #include <colorspace_fragment>
      }
    `,
  });
}
