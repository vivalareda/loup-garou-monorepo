import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
  Vector3,
} from 'three';
import { clamp, ease } from '../motion.js';
import { Particles, softDot } from './particles.js';

const GOLD = [1, 0.5, 0.13];
const EMBER = [1, 0.16, 0.05];
const SOUL = [0.32, 0.62, 0.8];
const ASH = [0.075, 0.07, 0.075];

/** Seconds between two beats of a calm heart. */
const BEAT = 0.92;

/** A puffy heart about 1 wide, centred on its middle. */
export function heartGeometry() {
  const around = 56;
  const rings = 12;
  const points = [];
  const faces = [];

  for (const side of [1, -1]) {
    const first = points.length / 3;

    for (let r = 0; r <= rings; r++) {
      // Rings get closer together near the edge, where it curves the most
      const out = Math.sin((r / rings) * (Math.PI / 2));

      for (let i = 0; i < around; i++) {
        const a = (i / around) * 2 * Math.PI;
        const x = 16 * Math.sin(a) ** 3;

        const y =
          13 * Math.cos(a) -
          5 * Math.cos(2 * a) -
          2 * Math.cos(3 * a) -
          Math.cos(4 * a);

        points.push(
          (x * out) / 32,
          ((y + 1) * out + 1) / 32,
          side * 0.27 * Math.sqrt(1 - out * out)
        );

        if (r === rings) continue;
        const a0 = first + r * around + i;
        const a1 = first + r * around + ((i + 1) % around);
        const [b0, b1] = [a0 + around, a1 + around];

        if (side > 0) faces.push(a0, b1, b0, a0, a1, b1);
        else faces.push(a0, b0, b1, a0, b1, a1);
      }
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array(points), 3)
  );
  geometry.setIndex(faces);
  geometry.computeVertexNormals();

  return geometry;
}

/** Glassy, lit from within, and crumbles away as `uGone` goes to 1. */
export function heartMaterial() {
  return new ShaderMaterial({
    side: DoubleSide,
    uniforms: {
      uAlive: { value: 0 },
      uGlow: { value: 0 },
      uGone: { value: 0 },
      uEdge: { value: new Color(...EMBER) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vSpot, vNormalSeen, vSeen;
      void main() {
        vSpot = position;
        vNormalSeen = normalMatrix * normal;
        vec4 seen = modelViewMatrix * vec4(position, 1.0);
        vSeen = -seen.xyz;
        gl_Position = projectionMatrix * seen;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uAlive, uGlow, uGone;
      uniform vec3 uEdge;
      varying vec3 vSpot, vNormalSeen, vSeen;

      float hash(vec3 p) {
        p = fract(p * 0.3183 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      float noise(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f *= f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x),
              mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
          mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x),
              mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
          f.z);
      }

      void main() {
        float burn = 1.0;
        if (uGone > 0.0) {
          float n = 0.65 * noise(vSpot * 9.0 + 5.0) + 0.35 * noise(vSpot * 22.0);
          // From the top down
          burn = 0.55 * n + 0.45 * (0.5 - vSpot.y) - uGone * 1.05 + 0.03;
          if (burn < 0.0) discard;
        }

        vec3 V = normalize(vSeen);
        vec3 N = normalize(vNormalSeen);
        vec3 color;

        if (gl_FrontFacing) {
          float facing = max(0.0, dot(N, V));
          float edge = pow(1.0 - facing, 3.0);
          vec3 key = normalize(vec3(0.5, 0.45, 0.85));
          vec3 base = mix(vec3(0.17, 0.16, 0.17), vec3(0.62, 0.012, 0.03), uAlive);
          float light = 0.3 + 0.85 * max(0.0, dot(N, key));
          color = base * light;
          color += vec3(0.9, 0.035, 0.02) * uGlow * (0.1 + 0.7 * facing * facing);
          color += mix(vec3(0.1, 0.2, 0.25), vec3(1.0, 0.16, 0.1), uAlive * 0.85) * edge * 0.7;
          color += vec3(1.0, 0.85, 0.7) * pow(max(0.0, dot(N, normalize(key + V))), 70.0)
            * (0.15 + 0.75 * uAlive);
        } else {
          color = uEdge * (0.25 + 0.9 * uGlow);
        }

        color += uEdge * 2.2 * smoothstep(0.07, 0.0, burn);
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/** One of Cupid's, 1 long, its tip at the origin and pointing to +Z. */
export function buildArrow() {
  const arrow = new Group();
  const gold = new MeshBasicMaterial({ color: '#ffd27a' });
  const feather = new MeshBasicMaterial({ color: '#ff8f7a', side: DoubleSide });
  const shaft = new Mesh(new CylinderGeometry(0.016, 0.016, 0.86, 6), gold);
  shaft.rotation.x = Math.PI / 2;
  shaft.position.z = -0.55;
  const tip = new Mesh(new ConeGeometry(0.06, 0.17, 4), gold);
  tip.rotation.x = Math.PI / 2;
  tip.position.z = -0.085;
  arrow.add(shaft, tip);

  for (let i = 0; i < 3; i++) {
    const vane = new Mesh(new PlaneGeometry(0.09, 0.24), feather);
    vane.geometry.rotateX(Math.PI / 2).translate(0.05, 0, -0.86);
    vane.rotation.z = (i * 2 * Math.PI) / 3 + 0.5;
    arrow.add(vane);
  }

  return arrow;
}

/** The thread that ties both hearts: a ribbon facing the camera. */
export class Thread {
  static STEPS = 96;

  constructor() {
    const { STEPS } = Thread;
    const faces = [];

    for (let i = 0; i < STEPS; i++) {
      const k = i * 2;
      faces.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }

    this.position = new Float32Array((STEPS + 1) * 6);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(this.position, 3));
    geometry.setIndex(faces);
    this.color = new Color();
    this.object = new Mesh(
      geometry,
      new MeshBasicMaterial({ side: DoubleSide, toneMapped: false })
    );
    this.object.frustumCulled = false;
    this.points = Array.from({ length: STEPS + 1 }, () => new Vector3());
  }

  /** An eight around `a` and `b`, drawn up to `drawn` of its length. */
  wrap(a, b, drawn, t, glow) {
    const { points, position } = this;
    this.object.visible = drawn > 0;

    if (!drawn) return;
    const x = (b.x - a.x) / 2;
    const y = (b.y - a.y) / 2;
    const z = (b.z - a.z) / 2;
    const far = Math.hypot(x, y, z) || 1;
    const reach = 1.95;

    points.forEach((point, i) => {
      const s = (i / Thread.STEPS) * drawn * 2 * Math.PI + Math.PI / 2;
      const along = Math.cos(s) * reach;
      const across = Math.sin(2 * s) * 0.052;
      const deep = Math.sin(s) * 0.062;
      point.set(
        (a.x + b.x) / 2 + x * along - (y / far) * across,
        (a.y + b.y) / 2 +
          y * along +
          (x / far) * across +
          0.004 * Math.sin(3 * s + 2 * t),
        (a.z + b.z) / 2 + z * along + deep
      );
    });

    points.forEach((point, i) => {
      const before = points[Math.max(0, i - 1)];
      const after = points[Math.min(points.length - 1, i + 1)];
      const dx = after.x - before.x;
      const dy = after.y - before.y;
      const long = Math.hypot(dx, dy) || 1;
      const ends = Math.min(i, drawn < 1 ? points.length - 1 - i : i) / 8;
      const wide = 0.0017 * (drawn < 1 ? Math.min(1, ends) : 1);
      const nx = (-dy / long) * wide;
      const ny = (dx / long) * wide;
      position.set(
        [
          point.x + nx,
          point.y + ny,
          point.z,
          point.x - nx,
          point.y - ny,
          point.z,
        ],
        i * 6
      );
    });

    this.object.geometry.attributes.position.needsUpdate = true;
    this.object.material.color.setRGB(1, 0.3 + 0.16 * glow, 0.07 + 0.08 * glow);
  }
}

/** Long after any clip: what a clip has no moment for never happens. */
const NEVER = {
  souls: -2,
  wake: 0,
  bond: 1e6,
  unison: 1e6 + 1,
  death: 1e6 + 4,
  follow: 1e6 + 8,
  gone: 1e6 + 10,
};

/** The two bumps of a heartbeat, `phase` in beats. */
function thump(phase) {
  const p = phase - Math.floor(phase);
  const bump = (at, wide) => Math.exp(-(((p - at) / wide) ** 2));

  return bump(0.12, 0.055) + 0.6 * bump(0.36, 0.07);
}

const spot = new Vector3();
const away = new Vector3();

/**
 * Two sleeping souls rise from his palm, Cupid's arrows wake them as hearts
 * that end up beating together. Then death takes one, and the other follows.
 * With `hearts` (two moments) instead of `souls` and `arrows`, they are there
 * already; with `alone`, only the one that follows is left.
 *
 * `cues` are the moments of the clip, in seconds: `souls`, `arrows` (two),
 * `wake`, `bond`, `unison`, `death`, `follow` and `gone`.
 */
export class Lovers {
  constructor(wanted) {
    const cues = { ...NEVER, ...wanted };
    cues.hits = cues.arrows ?? cues.hearts;
    this.cues = cues;
    this.object = new Group();
    this.light = new Color();
    this.lightAt = new Vector3();
    this.finished = false;
    this.fade = 1;
    this.t = 0;
    this.palm = null;
    this.sparks = new Particles(420);
    this.thread = new Thread();
    this.halo = softDot();
    this.geometry = heartGeometry();
    this.object.add(this.sparks.object, this.thread.object);

    this.hearts = [-1, 1].map((side, i) => {
      const mesh = new Mesh(this.geometry, heartMaterial());

      const halo = new Sprite(
        new SpriteMaterial({
          map: this.halo,
          blending: AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        })
      );

      halo.renderOrder = 101;
      const arrow = buildArrow();
      arrow.scale.setScalar(0.2);
      this.object.add(mesh, halo, arrow);

      return {
        side,
        mesh,
        halo,
        arrow,
        hit: cues.alone && i === 0 ? NEVER.death : cues.hits[i],
        owed: 0,
      };
    });
  }

  /** Emits `rate` particles a second, whatever the frame rate. */
  stream(heart, rate, dt, at, dot) {
    heart.owed += rate * dt;

    for (; heart.owed >= 1; heart.owed -= 1) this.sparks.emit(at, dot());
  }

  burst(count, at, dot) {
    for (let i = 0; i < count; i++) this.sparks.emit(at, dot(i));
  }

  /** The clip is over or was cut: let everything go out. */
  release() {
    this.released = true;
  }

  /** @param {number | null} said where the clip is, null once it is over */
  update(said, dt, palm) {
    const { cues, sparks } = this;
    const before = this.t;
    this.t = said ?? this.t + dt;
    const { t } = this;

    if (this.released) this.fade = Math.max(0, this.fade - dt / 0.5);

    // What floats above his hand follows it a little late
    this.palm ??= palm.clone();
    this.palm.lerp(palm, 1 - Math.exp(-dt / 0.12));

    const [first, second] = this.hearts;
    const rise = ease(cues.souls, cues.souls + 1.1, t);
    const bond = ease(cues.bond, cues.unison, t);
    const dying = ease(cues.death - 0.9, cues.death, t);
    const crumble = clamp((t - cues.death) / 1.15, 0, 1);
    const leaving = ease(cues.follow - 0.5, cues.gone, t);
    const passed = (moment) => before < moment && t >= moment;

    const beats = t / BEAT;
    // Each at its own pace, then both as one
    const apart = 0.5 * (1 - bond);
    const spin = 0.35 * Math.sin(0.9 * t) * (1 - 0.6 * dying);

    this.light.setRGB(0, 0, 0);
    this.lightAt.set(0, 0, 0);

    for (const heart of this.hearts) {
      const { side, mesh, halo, arrow, hit } = heart;
      const isFirst = heart === first;
      const { uniforms } = mesh.material;
      const born = ease(hit, hit + 0.35, t);
      const awake = ease(cues.wake - 0.25, cues.wake + 0.4, t);

      const gone = isFirst
        ? crumble
        : clamp(
            (t - cues.follow - 0.5) / (cues.gone - cues.follow - 0.5),
            0,
            1
          );

      const alive = isFirst ? 1 - dying : 1;
      const beat = thump(beats + (isFirst ? 0 : apart)) * awake * alive;

      // ---- where it floats
      const wide = cues.alone ? 0 : 0.078 - 0.012 * bond;
      const low = 0.03 + 0.125 * rise;
      const bob = 0.006 * Math.sin(1.7 * t + side * (1 - bond));
      const lifted = isFirst ? -0.03 * crumble : 0.13 * leaving * leaving;

      const toOther = isFirst
        ? 0
        : -wide * 0.8 * ease(cues.death + 0.4, cues.follow + 0.4, t);

      mesh.position.set(
        this.palm.x + side * wide * rise * Math.cos(spin) + toOther,
        this.palm.y + low + bob + lifted + side * 0.012 * rise,
        this.palm.z + 0.02 + side * wide * Math.sin(spin)
      );

      // ---- how it looks
      const pop =
        born * (1 + 0.45 * Math.sin(Math.PI * clamp((t - hit) / 0.35, 0, 1)));

      const size = 0.098 * pop * (0.86 + 0.14 * awake) * (1 + 0.13 * beat);
      mesh.visible = born > 0 && gone < 1 && this.fade > 0;
      mesh.scale.setScalar(Math.max(1e-4, size * (0.6 + 0.4 * this.fade)));
      mesh.rotation.set(
        0,
        0.45 * Math.sin(1.1 * t + side) * (1 - 0.5 * bond) - 0.25 * side * bond,
        -0.16 * side * bond - (isFirst ? 0.35 * dying : 0)
      );

      const glow =
        alive * (0.12 + 0.2 * awake + 0.75 * beat) +
        (isFirst ? 0 : 0.8 * leaving);

      uniforms.uAlive.value = alive * (0.55 + 0.45 * awake);
      uniforms.uGlow.value = glow * born;
      uniforms.uGone.value = Math.max(gone, 1 - this.fade);
      uniforms.uEdge.value.setRGB(...(isFirst ? EMBER : GOLD));

      // ---- the sleeping soul, before its arrow
      const asleep = (cues.arrows ? rise : 0) * (1 - ease(hit, hit + 0.12, t));
      const shimmer = 0.85 + 0.15 * Math.sin(5 * t + 2 * side);
      halo.position.copy(mesh.position);
      halo.position.z -= 0.03 * born;

      if (born > 0) {
        const bright = (0.3 + 0.85 * glow) * born * (1 - gone) * this.fade;
        halo.material.color.setRGB(1, 0.1, 0.05).multiplyScalar(0.75 * bright);
        halo.scale.setScalar(0.3 + 0.07 * beat);
      } else {
        halo.material.color
          .setRGB(...SOUL)
          .multiplyScalar(2.6 * asleep * shimmer);
        halo.scale.setScalar(0.12 * (0.6 + 0.4 * rise));
      }

      if (asleep > 0.1 && !this.released) {
        this.stream(heart, 16, dt, mesh.position, () => ({
          speed: [0, -0.045, 0],
          life: 0.9,
          size: 0.009 + 0.008 * Math.random(),
          color: SOUL,
          drag: 1.2,
          spread: 0.007,
        }));
      }

      // ---- its arrow, coming in along a curve
      const FLIGHT = 0.6;
      const flown = clamp((t - hit + FLIGHT) / FLIGHT, 0, 1);
      arrow.visible = cues.arrows && flown > 0 && t < hit && !this.released;

      if (arrow.visible) {
        const path = (k, into) => {
          const left = 1 - k;

          return into.set(
            mesh.position.x + side * 1.15 * left,
            // The one from the right passes below his face
            mesh.position.y +
              (side < 0 ? 0.3 + 0.42 * k : 0.02 - 0.3 * k) * left,
            mesh.position.z + 0.42 * left * (side > 0 ? 1 : 0.4)
          );
        };

        path(flown, arrow.position);
        arrow.lookAt(path(Math.min(1.02, flown + 0.02), away));
        this.stream(heart, 130, dt, arrow.position, () => ({
          speed: [side * 0.1, 0.02, 0],
          life: 0.35 + 0.35 * Math.random(),
          size: 0.012 + 0.016 * Math.random(),
          color: GOLD,
          cover: 0.25,
          lift: -0.15,
          spread: 0.012,
        }));
      }

      if (passed(hit)) {
        this.burst(46, mesh.position, () => {
          const a = Math.random() * 2 * Math.PI;
          const fast = 0.12 + 0.42 * Math.random();

          return {
            speed: [
              Math.cos(a) * fast,
              Math.sin(a) * fast,
              0.2 * Math.random(),
            ],
            life: 0.4 + 0.6 * Math.random(),
            size: 0.012 + 0.02 * Math.random(),
            color: Math.random() < 0.6 ? GOLD : EMBER,
            cover: 0.3,
            drag: 3.2,
            lift: -0.1,
          };
        });
      }

      // ---- going away
      if (gone > 0 && gone < 1 && !this.released) {
        // Where the crumbling line is now
        spot.copy(mesh.position);
        spot.y += 0.045 - 0.085 * gone;
        this.stream(heart, isFirst ? 85 : 130, dt, spot, () => {
          const ash = isFirst && Math.random() < 0.72;

          return {
            speed: isFirst
              ? [-0.03 - 0.05 * Math.random(), -0.02, 0.02]
              : [0.07 * (Math.random() - 0.5), 0.09 + 0.12 * Math.random(), 0],
            life: isFirst ? 0.8 + 0.8 * Math.random() : 1 + 1.3 * Math.random(),
            size: ash ? 0.012 : 0.01 + 0.016 * Math.random(),
            color: ash ? ASH : isFirst || Math.random() < 0.55 ? EMBER : GOLD,
            // Without some cover they would vanish in front of the moon
            cover: ash ? 0.95 : isFirst ? 0.3 : 0.85,
            lift: isFirst ? -0.16 : 0.16,
            drag: 0.8,
            spread: 0.032,
          };
        });
      }

      // ---- what it casts on him
      const cast = born * (1 - gone) * (0.25 + glow) * this.fade;
      this.light.r += 0.13 * cast + 0.012 * asleep;
      this.light.g +=
        0.014 * cast + (isFirst ? 0 : 0.012 * leaving * cast) + 0.024 * asleep;
      this.light.b += 0.01 * cast + 0.03 * asleep;
      this.lightAt.addScaledVector(mesh.position, 0.5);
    }

    // ---- the thread, until death cuts it
    const cut = cues.death;

    const drawn =
      t < cut && !this.released ? ease(cues.bond, cues.unison, t) : 0;

    const both = thump(beats) * (1 - dying);
    this.thread.wrap(
      first.mesh.position,
      second.mesh.position,
      drawn,
      t,
      both - 0.8 * dying
    );

    if (passed(cut)) {
      for (const point of this.thread.points) {
        sparks.emit(point, {
          speed: [0.12 * (Math.random() - 0.5), 0.05 * Math.random(), 0],
          life: 0.5 + 0.7 * Math.random(),
          size: 0.012,
          color: GOLD,
          cover: 0.2,
          lift: -0.12,
        });
      }
    }

    sparks.update(dt);
    this.finished = this.released && this.fade === 0 && sparks.alive === 0;
  }

  dispose() {
    this.sparks.dispose();
    this.halo.dispose();
    this.object.traverse((node) => {
      node.geometry?.dispose();
      node.material?.dispose();
    });
  }
}
