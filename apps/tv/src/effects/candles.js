import {
  CylinderGeometry,
  Group,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from 'three';
import { ease } from '../motion.js';
import { clay } from './clay.js';
import { Effect, spring } from './effect.js';
import { Thread } from './lovers.js';
import { PREMULTIPLIED } from './smoke.js';

const GOLD = [1, 0.6, 0.2];
const GREY = [0.09, 0.095, 0.105];

function flameMaterial() {
  return new ShaderMaterial({
    ...PREMULTIPLIED,
    uniforms: { uTime: { value: 0 }, uLit: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime, uLit;
      varying vec2 vUv;
      void main() {
        vec2 p = vec2(vUv.x * 2.0 - 1.0, vUv.y);
        float tall = max(0.05, uLit);
        float y = p.y / tall;
        p.x += 0.28 * y * y * sin(uTime * 7.0) * sin(uTime * 2.3);
        // A drop: round below, pointed above
        float wide = 0.62 * sqrt(max(0.0, y)) * (1.0 - y) * 1.5 * min(1.0, uLit);
        float edge = abs(p.x) / max(0.001, wide);
        float body = smoothstep(1.0, 0.55, edge) * step(y, 1.0);
        float core = smoothstep(0.75, 0.1, edge) * smoothstep(0.95, 0.3, y);
        vec3 color = mix(vec3(1.0, 0.36, 0.06), vec3(1.0, 0.93, 0.62), core);
        color = mix(vec3(0.25, 0.4, 0.9), color, smoothstep(0.0, 0.16, y));
        gl_FragColor = vec4(color * body, body * 0.85) * step(0.01, uLit);
        #include <colorspace_fragment>
      }
    `,
  });
}

/** How tall they are, from left to right: no two are alike. */
const HEIGHTS = [0.05, 0.075, 0.062, 0.084, 0.056];

const top = new Vector3();
const other = new Vector3();

/**
 * One candle for each life. `out` lists the ones that go out, as
 * [which, when]. `gust` nearly blows them all, `flare` brings them back
 * stronger, `thread` ties the two of a couple.
 */
export class Candles extends Effect {
  constructor(cues) {
    super(cues, 240);
    const { count = 5 } = cues;
    this.board = new Group();
    const wax = clay('#d9cbb0', { glow: 0.12, smooth: true });
    const wood = clay('#4a3222');
    const plank = new Mesh(new CylinderGeometry(0.5, 0.46, 0.012, 18), wood);
    plank.scale.set(0.055 * count + 0.03, 1, 0.09);
    this.board.add(plank);

    this.candles = Array.from({ length: count }, (_, i) => {
      const high = HEIGHTS[(i + (count < 4 ? 1 : 0)) % HEIGHTS.length];
      const stick = new Group();
      stick.position.set(
        (i - (count - 1) / 2) * 0.048,
        0.006,
        0.012 * Math.sin(i * 2.6)
      );

      const body = new Mesh(
        new CylinderGeometry(0.0125, 0.0145, high, 12),
        wax
      );

      body.position.y = high / 2;

      const wick = new Mesh(
        new CylinderGeometry(0.0012, 0.0012, 0.012, 4),
        clay('#1a1512')
      );

      wick.position.y = high + 0.005;
      const flame = new Mesh(new PlaneGeometry(0.03, 0.052), flameMaterial());
      flame.geometry.translate(0, 0.024, 0);
      flame.position.y = high + 0.004;
      flame.renderOrder = 65;
      const halo = this.glow('#ffffff', 0.16);
      halo.position.set(0, high + 0.025, -0.01);
      stick.add(body, wick, flame, halo);
      this.board.add(stick);

      return { flame, halo, life: 0, out: false, late: i };
    });

    this.thread = new Thread();
    this.object.add(this.board, this.thread.object);
  }

  follow(cues) {
    super.follow(cues);
    this.outs = new Map(cues.out ?? []);
  }

  animate(dt) {
    const { board, clock, shown, cues } = this;
    board.visible = shown > 0;
    this.thread.object.visible = false;

    if (!board.visible) return;
    board.position.copy(this.palm);
    board.position.y += 0.07 + 0.003 * Math.sin(1.5 * clock);
    board.scale.setScalar(
      Math.max(0.001, this.wanted ? spring(shown) : shown) * 1.15
    );
    board.updateMatrixWorld(true);

    const gust =
      ease(0, 0.35, this.since('gust')) *
      (1 - ease(0.7, 1.5, this.since('gust')));

    const flare =
      ease(0, 0.4, this.since('flare')) *
      (1 - 0.55 * ease(0.9, 2.4, this.since('flare')));

    let lit = 0;

    this.candles.forEach((candle, i) => {
      const { flame, halo, late } = candle;
      const out = this.outs.get(i) ?? 1e9;
      flame.getWorldPosition(top);
      top.y += 0.02;

      if (this.at(out)) this.snuff(candle, top);

      const burning = shown > 0.6 && !candle.out ? 1 : 0;
      const wind = gust * (0.72 + 0.2 * Math.sin(23 * clock + late * 2));

      // It struggles before it dies
      const dying =
        ease(out - 0.7, out, this.t) * (0.4 + 0.3 * Math.sin(37 * clock));

      const goal = burning * (1 - wind) * (1 - dying) * (1 + 0.55 * flare);
      candle.life +=
        (goal - candle.life) * (1 - Math.exp(-dt / (burning ? 0.09 : 0.03)));
      const { uTime, uLit } = flame.material.uniforms;
      uTime.value = clock * (1 + 0.8 * gust) + late * 1.7;
      uLit.value = candle.life * 0.62;

      const bright =
        candle.life * (0.9 + 0.1 * Math.sin(11 * clock + late * 3));

      halo.material.color.setRGB(0.75, 0.33, 0.09).multiplyScalar(bright);
      lit += bright;

      if (candle.out && clock - candle.outAt < 2.4) {
        for (let n = this.due(`smoke${i}`, 26, dt); n > 0; n--) this.smoke(top);
      }

      if (flare > 0.2 && Math.random() < 5 * dt) {
        this.sparks.emit(top, {
          speed: [0.05 * (Math.random() - 0.5), 0.12, 0],
          life: 1.4,
          size: 0.012,
          color: GOLD,
          cover: 0.4,
          lift: 0.05,
          drag: 0.4,
          spread: 0.012,
        });
      }
    });

    if (cues.couple) this.tie(cues.couple, dt);
    this.shine(0.055 * lit, 0.024 * lit, 0.007 * lit, board.position);
    this.lightAt.y += 0.1;
  }

  /** The thread between the two of a couple, until one of them dies. */
  tie([a, b], dt) {
    const drawn = this.ramp('thread', 1.4, dt);
    const [one, two] = [this.candles[a], this.candles[b]];

    if (drawn === 0 || one.out || two.out || this.shown < 1) return;
    one.flame.getWorldPosition(top);
    two.flame.getWorldPosition(other);
    top.y -= 0.035;
    other.y -= 0.035;
    this.thread.wrap(top, other, drawn, this.clock, 0.4);
  }

  snuff(candle, at) {
    candle.out = true;
    candle.outAt = this.clock;

    for (let i = 0; i < 10; i++) {
      this.sparks.emit(at, {
        speed: [0.16 * (Math.random() - 0.5), 0.1 * Math.random(), 0.05],
        life: 0.5,
        size: 0.009,
        color: [1, 0.25, 0.06],
        lift: -0.2,
      });
    }
  }

  smoke(at) {
    this.sparks.emit(at, {
      speed: [0.012 * Math.sin(3 * this.clock), 0.075, 0],
      life: 1.7,
      size: 0.026,
      color: GREY,
      cover: 0.3,
      drag: 0.25,
      spread: 0.002,
    });
  }
}
