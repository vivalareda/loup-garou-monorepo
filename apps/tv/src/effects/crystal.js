import {
  CanvasTexture,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import { ease } from '../motion.js';
import { clay } from './clay.js';
import { Effect, spring } from './effect.js';

const VIOLET = [0.55, 0.3, 1];

/** The mist inside, and the eye that opens in it. */
function ballMaterial() {
  return new ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uEye: { value: 0 },
      uDark: { value: 0 },
      uLook: { value: new Vector3() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vSpot, vRound, vSeen;
      void main() {
        vSpot = position;
        vRound = normalMatrix * normal;
        vec4 seen = modelViewMatrix * vec4(position, 1.0);
        vSeen = -seen.xyz;
        gl_Position = projectionMatrix * seen;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime, uEye, uDark;
      uniform vec3 uLook;
      varying vec3 vSpot, vRound, vSeen;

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
        vec3 N = normalize(vRound);
        vec3 V = normalize(vSeen);
        float facing = max(0.0, dot(N, V));
        // Seen from the front, whatever way the ball turns
        vec2 p = N.xy;
        float r = length(p);

        // Mist, swirling around the middle
        float turn = 2.2 * (1.0 - r) + uTime * 0.35;
        vec2 q = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * p * (0.7 + 0.5 * r);
        float mist = noise(q * 3.2 + uTime * 0.12);
        mist = 0.6 * mist + 0.4 * noise(q * 7.0 + mist * 2.2 - uTime * 0.2);
        vec3 deep = vec3(0.025, 0.012, 0.09);
        vec3 color = mix(deep, vec3(0.3, 0.12, 0.8), smoothstep(0.3, 0.75, mist));
        color += vec3(0.25, 0.55, 0.95) * smoothstep(0.62, 0.95, mist) * 0.8;
        color *= 0.45 + 0.75 * facing;

        if (uEye > 0.01) {
          vec2 e = p / vec2(0.72, 0.5);
          float lid = max(0.0, 1.0 - e.x * e.x);
          float edge = lid * uEye - abs(e.y);
          float inside = smoothstep(0.0, 0.07, edge) * step(abs(e.x), 1.0);
          vec2 at = p - uLook.xy * 0.13;
          float d = length(at);
          float a = atan(at.y, at.x);
          float rays = 0.55 + 0.45 * sin(a * 22.0 + 3.0 * noise(vec2(a * 4.0, uTime * 0.4)));
          vec3 iris = mix(vec3(0.2, 0.95, 1.0), vec3(0.35, 0.12, 0.95), smoothstep(0.1, 0.29, d));
          iris *= 0.5 + 0.7 * rays;
          vec3 white = vec3(0.72, 0.7, 0.95) * (0.55 + 0.45 * facing);
          vec3 eye = mix(iris, white, smoothstep(0.28, 0.31, d));
          eye *= smoothstep(0.085, 0.105, d);
          eye += vec3(1.0) * smoothstep(0.05, 0.02, length(at - vec2(0.08, 0.09)));
          eye *= smoothstep(0.0, 0.3, edge) * 0.6 + 0.4;
          color = mix(color, eye, inside);
          color += vec3(0.4, 0.6, 1.0) * exp(-22.0 * abs(edge)) * 0.55 * uEye;
        }

        color = mix(color, color * vec3(0.12, 0.1, 0.2), uDark);
        float rim = pow(1.0 - facing, 2.6);
        color += vec3(0.5, 0.62, 1.0) * rim * (0.9 - 0.5 * uDark);
        color += vec3(1.0, 0.92, 0.85) * pow(max(0.0, dot(N, normalize(normalize(vec3(0.55, 0.65, 0.7)) + V))), 160.0) * 1.6;
        color += vec3(0.5, 0.7, 1.0) * pow(max(0.0, dot(N, normalize(normalize(vec3(-0.7, 0.3, 0.5)) + V))), 60.0) * 0.35;
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/** The back of the game's cards: nobody learns anything from them. */
function cardTexture() {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [180, 256];
  const context = canvas.getContext('2d');
  context.fillStyle = '#1b1440';
  context.fillRect(0, 0, 180, 256);
  context.strokeStyle = '#d9b36a';
  context.lineWidth = 6;
  context.strokeRect(12, 12, 156, 232);
  context.lineWidth = 2;
  context.strokeRect(22, 22, 136, 212);
  context.fillStyle = '#ecd59a';
  context.beginPath();
  context.arc(90, 128, 40, 0, 2 * Math.PI);
  context.fill();
  context.fillStyle = '#1b1440';
  context.beginPath();
  context.arc(106, 118, 36, 0, 2 * Math.PI);
  context.fill();
  context.fillStyle = '#ecd59a';

  for (const [x, y] of [
    [50, 56],
    [130, 56],
    [50, 200],
    [130, 200],
    [120, 122],
  ]) {
    context.beginPath();

    for (let i = 0; i < 8; i++) {
      const r = i % 2 ? 3 : 9;
      const a = (i * Math.PI) / 4;
      context.lineTo(x + r * Math.cos(a), y + r * Math.sin(a));
    }

    context.fill();
  }

  return new CanvasTexture(canvas);
}

/**
 * The seer's crystal ball. An `eye` opens in it and `cards` circle around it,
 * face down. `close` shuts the eye, `secret` turns the ball dark.
 */
export class Crystal extends Effect {
  constructor(cues) {
    super(cues, 160);
    this.ball = new Group();
    this.sphere = new Mesh(new SphereGeometry(0.075, 48, 32), ballMaterial());
    const gold = clay('#b98a3c', { shine: 1, smooth: true });
    const ring = new Mesh(new TorusGeometry(0.046, 0.007, 10, 36), gold);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -0.066;
    this.halo = this.glow('#ffffff', 0.36);
    this.halo.position.z = -0.05;
    this.ball.add(this.sphere, ring, this.halo);
    this.object.add(this.ball);
    this.texture = cardTexture();

    this.cards = Array.from({ length: 5 }, () => {
      const card = new Mesh(
        new PlaneGeometry(0.042, 0.06),
        new MeshBasicMaterial({ map: this.texture, side: DoubleSide })
      );

      this.ball.add(card);

      return card;
    });
  }

  animate(dt) {
    const { ball, sphere, halo, clock, shown } = this;
    ball.visible = shown > 0;

    if (!ball.visible) return;
    const grown = this.wanted ? spring(shown) : shown * shown;
    ball.position.copy(this.palm);
    ball.position.y += 0.125 + 0.005 * Math.sin(1.5 * clock);
    ball.position.z += 0.02;
    ball.scale.setScalar(Math.max(0.001, 1.12 * grown));

    const { uTime, uEye, uDark, uLook } = sphere.material.uniforms;
    const blink = 1 - ease(0.95, 1, Math.sin(1.9 * clock)) * 0.9;
    const eye = this.ramp('eye', 0.45, dt) * (1 - this.ramp('close', 0.7, dt));
    const dark = this.ramp('secret', 0.7, dt);
    uTime.value = clock;
    uEye.value = ease(0, 1, eye) * blink;
    uDark.value = dark;
    // It searches the village, one after the other
    const spot = Math.floor(clock / 1.1);
    const x = Math.sin(spot * 2.4);
    const y = 0.5 * Math.sin(spot * 1.7);
    uLook.value.x += (x - uLook.value.x) * (1 - Math.exp(-dt / 0.07));
    uLook.value.y += (y - uLook.value.y) * (1 - Math.exp(-dt / 0.07));

    const out = this.ramp('cards', 1.1, dt) * (1 - dark);
    this.cards.forEach((card, i) => {
      const a = (i / 5) * 2 * Math.PI + 0.75 * clock;
      const far = 0.15 * ease(0, 1, out);
      card.visible = out > 0.02;
      card.position.set(
        Math.sin(a) * far,
        0.012 * Math.sin(2 * clock + i * 2) + 0.022 * Math.sin(a),
        Math.cos(a) * far * 0.75
      );
      card.rotation.set(0.12, a, 0.1 * Math.sin(1.4 * clock + i));
      card.scale.setScalar(Math.max(0.001, ease(0, 1, out)));
    });

    const bright =
      (0.45 + 0.35 * eye + 0.08 * Math.sin(3 * clock)) * (1 - 0.8 * dark);

    halo.material.color.setRGB(0.3, 0.2, 0.95).multiplyScalar(bright);

    for (let n = this.due('mist', 16 * bright, dt); n > 0; n--) {
      const a = Math.random() * 2 * Math.PI;
      this.sparks.emit(ball.position, {
        speed: [0.11 * Math.cos(a), 0.11 * Math.sin(a), 0.05],
        life: 1.1 + 0.6 * Math.random(),
        size: 0.007 + 0.01 * Math.random(),
        color: sparkColor(a),
        cover: 0.25,
        drag: 0.8,
        lift: 0.04,
        spread: 0.03,
      });
    }

    this.shine(0.045 * bright, 0.035 * bright, 0.15 * bright, ball.position);
  }

  dispose() {
    this.texture.dispose();
    super.dispose();
  }
}

/** Violet or pale blue sparks. */
function sparkColor(a) {
  return a < Math.PI ? VIOLET : [0.35, 0.75, 1];
}
