import {
  CylinderGeometry,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RingGeometry,
  Vector3,
} from 'three';
import { ease, once } from '../motion.js';
import { air } from '../sky.js';
import { Effect } from './effect.js';
import { drawing, shadowMaterial } from './smoke.js';

const UP = new Vector3(0, 1, 0);
const PALE = [0.75, 0.9, 1];
const GOLD = [1, 0.68, 0.3];

const from = new Vector3();
const to = new Vector3();
const spot = new Vector3();

/** Half a heart, from its dip to its point. */
// prettier-ignore
const HALF = [[0, 0.1], [0.22, 0.42], [0.58, 0.46], [0.84, 0.18], [0.78, -0.2], [0.46, -0.58], [0, -0.95]];

/**
 * Two lights leave his hand at `show`, and draw a heart in the stars: one
 * half each, until they meet again at the bottom.
 */
export class HeartOfStars extends Effect {
  static held = false;
  static pace = [0.1, 1.2];

  constructor(cues) {
    super(cues, 240);

    const line = new MeshBasicMaterial({
      transparent: true,
      toneMapped: false,
    });

    line.color.setRGB(0.5, 0.65, 0.8);

    this.halves = [-1, 1].map((side) => ({
      side,
      stars: HALF.map((_, i) => {
        const star = this.glow('#ffffff', 0.12);
        star.visible = !(side < 0 && (i === 0 || i === HALF.length - 1));
        this.object.add(star);

        return star;
      }),
      lines: HALF.slice(1).map(() => {
        const mesh = new Mesh(new CylinderGeometry(0.0022, 0.0022, 1, 4), line);
        mesh.renderOrder = 59;
        this.object.add(mesh);

        return mesh;
      }),
    }));
    this.line = line;
  }

  /** A star of the heart: in the dark half of the sky, right of the moon. */
  star(side, i, camera, into) {
    const [x, y] = HALF[i];

    return this.hang(into, 0.79 + side * x * 0.085, 0.24 - y * 0.15, camera);
  }

  animate(dt, camera) {
    const { rise = 1.3, over = 2 } = this.cues;
    this.object.visible = true;
    const since = this.since('show');
    const beat = 0.8 + 0.2 * Math.sin(2.4 * this.clock);
    this.line.opacity = 0.55 * this.shown * beat;

    for (const { side, stars, lines } of this.halves) {
      // How many stars were reached
      const k = ease(rise, rise + over, since) * (HALF.length - 1);
      const flying = since > 0 && since < rise + over && !this.released;

      if (since <= rise) {
        const up = ease(0, rise, since);
        this.star(side, 0, camera, to);
        spot.lerpVectors(this.palm, to, up);
        spot.y += 0.06 + 0.25 * Math.sin(Math.PI * up) * 0.5;
        spot.x += side * 0.05 * Math.cos(9 * up) * (1 - up);
      } else {
        const i = Math.min(HALF.length - 2, Math.floor(k));
        this.star(side, i, camera, from);
        this.star(side, i + 1, camera, to);
        spot.lerpVectors(from, to, k - i);
      }

      for (let n = this.due(`light${side}`, flying ? 60 : 0, dt); n > 0; n--) {
        this.sparks.emit(spot, {
          speed: [0, -0.02, 0],
          life: 0.7,
          size: 0.02 + 0.02 * ease(0, rise, since),
          color: side < 0 ? GOLD : PALE,
          cover: 0.1,
          spread: 0.006,
        });
      }

      stars.forEach((star, i) => {
        this.star(side, i, camera, star.position);
        const lit = since > rise ? ease(i - 0.15, i + 0.1, k + 0.01) : 0;
        const twinkle = 0.8 + 0.2 * Math.sin(3 * this.clock + i * 2 + side);
        star.material.color
          .setRGB(...PALE)
          .multiplyScalar(1.2 * lit * twinkle * this.shown);
        star.scale.setScalar(0.1 + 0.03 * twinkle * beat);
      });

      lines.forEach((mesh, i) => {
        const part = since > rise ? Math.min(1, Math.max(0, k - i)) : 0;
        mesh.visible = part > 0 && this.shown > 0;
        this.star(side, i, camera, from);
        this.star(side, i + 1, camera, to);
        to.lerpVectors(from, to, Math.max(0.001, part));
        mesh.position.addVectors(from, to).multiplyScalar(0.5);
        to.sub(from);
        mesh.scale.y = to.length();
        mesh.quaternion.setFromUnitVectors(UP, to.normalize());
      });
    }
  }
}

const drawRooster = once(() =>
  drawing(({ blot }) => {
    // prettier-ignore
    blot('#000', 2, [
      [-0.36, 0.3], [-0.28, 0.36], [-0.26, 0.46], [-0.21, 0.41], [-0.17, 0.49], [-0.12, 0.42], [-0.07, 0.45],
      [-0.08, 0.34], [-0.05, 0.2], [0.05, 0.08], [0.17, 0.08], [0.2, 0.24], [0.3, 0.4], [0.44, 0.44],
      [0.36, 0.34], [0.5, 0.33], [0.4, 0.23], [0.5, 0.17], [0.38, 0.1], [0.42, 0], [0.32, -0.04],
      [0.22, -0.16], [0.08, -0.22], [0.07, -0.4], [0.14, -0.43], [-0.03, -0.43], [0.03, -0.39], [0.02, -0.23],
      [-0.04, -0.23], [-0.05, -0.4], [0, -0.44], [-0.15, -0.43], [-0.09, -0.39], [-0.09, -0.21], [-0.2, -0.1],
      [-0.25, 0.04], [-0.24, 0.16], [-0.27, 0.12], [-0.29, 0.2], [-0.25, 0.25],
    ]);
  })
);

/** On top of a tree in front of the rising sun, he crows at `crow`. */
const gold = () =>
  new MeshBasicMaterial({
    transparent: true,
    side: DoubleSide,
    toneMapped: false,
    depthWrite: false,
  });

export class Rooster extends Effect {
  static held = false;

  constructor(cues) {
    super(cues, 40);
    this.bird = new Mesh(
      new PlaneGeometry(512 / 330, 512 / 330),
      shadowMaterial(drawRooster(), {
        body: [0.012, 0.007, 0.012],
        rim: [0.5, 0.2, 0.05],
        cover: 1,
        wild: 0,
      })
    );
    this.bird.renderOrder = 62;
    // He turns and leans around his feet
    this.bird.geometry.translate(0, 0.43, 0);
    this.object.add(this.bird);

    this.rings = [0, 1, 2].map(() => {
      const ring = new Mesh(
        new RingGeometry(0.93, 1, 40, 1, 2.35, 1.1),
        gold()
      );

      ring.renderOrder = 61;
      this.object.add(ring);

      return ring;
    });
  }

  animate(_dt, camera) {
    const { bird } = this;
    bird.visible = this.shown > 0;
    this.hang(bird.position, 0.7355, 0.374, camera);
    const since = this.since('crow');
    const { lasts = 1.2 } = this.cues;
    const crow = ease(0, 0.2, since) * (1 - ease(lasts, lasts + 0.3, since));
    bird.scale.setScalar(0.17 * (1 + 0.1 * crow));
    bird.rotation.z = -0.32 * crow + 0.03 * Math.sin(26 * this.clock) * crow;
    bird.material.uniforms.uShown.value = this.shown;

    this.rings.forEach((ring, i) => {
      const k = (since - 0.12 - 0.36 * i) / 0.9;
      ring.visible = k > 0 && k < 1;

      if (!ring.visible) return;
      ring.position.copy(bird.position);
      ring.position.x -= 0.02;
      ring.position.y += 0.13;
      ring.scale.setScalar(0.06 + 0.26 * k);
      ring.material.color.setRGB(1, 0.8, 0.45);
      ring.material.opacity = 0.9 * (1 - k);
    });
  }
}

const BURSTS = [
  [0.72, 0.2, [1, 0.62, 0.18]],
  [0.12, 0.3, [1, 0.22, 0.2]],
  [0.9, 0.34, [0.3, 0.8, 1]],
  [0.31, 0.16, [0.4, 1, 0.45]],
  [0.82, 0.13, [0.85, 0.4, 1]],
  [0.2, 0.12, [1, 0.8, 0.35]],
  [0.65, 0.35, [1, 0.35, 0.5]],
];

/** Over the forest, from `show`, for `lasts` seconds. */
export class Fireworks extends Effect {
  static held = false;

  constructor(cues) {
    super(cues, 900);
    this.shells = [];
    this.flashes = [0, 1].map(() => {
      const flash = this.glow('#ffffff', 1.6);
      this.object.add(flash);

      return { flash, age: 1 };
    });
    this.count = 0;
  }

  animate(dt, camera) {
    const since = this.since('show');
    const { lasts = 14 } = this.cues;

    if (since >= 0 && since < lasts && !this.released) {
      for (let n = this.due('shell', 1.9, dt); n > 0; n--) {
        this.shells.push({ burst: BURSTS[this.count % BURSTS.length], age: 0 });
        this.count += 1;
      }
    }

    for (const shell of this.shells) {
      const [x, y, color] = shell.burst;
      shell.age += dt;
      const k = shell.age / 0.75;
      this.hang(
        spot,
        x + 0.02 * (1 - k),
        y + 0.55 * (1 - Math.min(1, k)) ** 2,
        camera
      );
      this.sparks.emit(spot, {
        speed: [0, -0.05, 0],
        life: 0.35,
        size: 0.022,
        color: GOLD,
        cover: 0.1,
      });

      if (k >= 1) this.burst(spot, color);
    }

    this.shells = this.shells.filter(({ age }) => age < 0.75);

    for (const one of this.flashes) {
      one.age += dt;
      const left = Math.max(0, 1 - one.age / 0.5);
      one.flash.material.color
        .setRGB(...(one.color ?? GOLD))
        .multiplyScalar(0.5 * left * left);
      this.light.r += 0.05 * left;
      this.light.g += 0.04 * left;
      this.light.b += 0.03 * left;
    }

    this.lightAt.copy(this.palm);
    this.lightAt.y += 0.4;
  }

  burst(at, color) {
    const one = this.flashes[this.count % 2];
    Object.assign(one, { age: 0, color });
    one.flash.position.copy(at);
    // By day, lights alone would not show
    const cover = 0.15 + 0.5 * air.sun.value;

    for (let i = 0; i < 90; i++) {
      const a = Math.random() * 2 * Math.PI;
      const tilt = Math.acos(2 * Math.random() - 1);
      const fast = 0.75 + 0.16 * Math.random();
      this.sparks.emit(at, {
        speed: [
          Math.sin(tilt) * Math.cos(a) * fast,
          Math.cos(tilt) * fast,
          Math.sin(tilt) * Math.sin(a) * fast * 0.4,
        ],
        life: 1.1 + 0.7 * Math.random(),
        size: 0.03,
        color: i % 6 === 0 ? [1, 0.95, 0.8] : color,
        cover,
        drag: 2.6,
        lift: -0.14,
      });
    }
  }
}
