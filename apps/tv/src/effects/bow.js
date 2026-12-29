import {
  CatmullRomCurve3,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- three.js's name
  Shape as Outline,
  // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- three.js's name
  ShapeGeometry as OutlineGeometry,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from 'three';
import { ease } from '../motion.js';
import { clay } from './clay.js';
import { Effect, spring } from './effect.js';
import { buildArrow } from './lovers.js';

const GOLD = [1, 0.58, 0.18];
const ROSE = [1, 0.2, 0.22];
const DOWN = [0.62, 0.6, 0.56];
const UP = new Vector3(0, 1, 0);

/** One wing, folded at 0 and wide open at 1. It spreads to the right. */
class Wing {
  constructor() {
    this.object = new Group();
    const white = clay('#efe6d6', { glow: 0.22 });
    const cream = clay('#d8c3a2', { glow: 0.16 });

    this.feathers = [];

    for (const [row, count, long, material] of [
      [0, 8, 0.15, cream],
      [1, 7, 0.095, white],
      [2, 5, 0.055, white],
    ]) {
      for (let i = 0; i < count; i++) {
        const k = i / (count - 1);

        const length =
          long * (0.62 + 0.38 * Math.sin(Math.PI * (0.2 + 0.62 * k)));

        const feather = new Outline();
        feather.moveTo(0, 0);
        feather.quadraticCurveTo(length * 0.4, 0.017, length * 0.93, 0.008);
        feather.quadraticCurveTo(length * 1.02, 0, length * 0.9, -0.008);
        feather.quadraticCurveTo(length * 0.4, -0.012, 0, 0);
        const mesh = new Mesh(new OutlineGeometry(feather, 6), material);
        this.object.add(mesh);
        this.feathers.push({ mesh, k, row });
      }
    }
  }

  spread(open, flap) {
    for (const { mesh, k, row } of this.feathers) {
      // Fanned from almost straight up to hanging down
      const wide = 1.35 - k * 1.75 + 0.2 * flap;
      const shut = -1.15 - k * 0.32;
      mesh.rotation.set(
        0.25 * flap,
        -0.35 + 0.15 * flap,
        shut + (wide - shut) * open
      );
      const out = 0.05 * (1 - k) * open;
      mesh.position.set(
        out * 0.9,
        out * 0.95 + 0.006 * row,
        0.003 * row + 0.0012 * k * 8
      );
      mesh.scale.setScalar(0.72 + 0.28 * open);
    }
  }
}

const spot = new Vector3();
const goal = new Vector3();

/**
 * Cupid's bow, carried by his wings. They open at `wings`, an arrow comes at
 * `nock` and is drawn at `draw`; it then looks for somebody. `twine` winds two
 * lights around it. At `fire` the arrow leaves, at `fold` the wings close, and
 * at `away` only feathers are left.
 */
export class Bow extends Effect {
  constructor(cues) {
    super(cues, 320);
    this.bow = new Group();
    this.frame = new Group();
    const wood = clay('#d39a3e', { shine: 1, smooth: true, glow: 0.15 });

    // prettier-ignore
    const curve = new CatmullRomCurve3([
      [0.035, 0.13], [0.014, 0.112], [-0.004, 0.09], [-0.028, 0.055], [-0.03, 0.02], [-0.022, 0],
      [-0.03, -0.02], [-0.028, -0.055], [-0.004, -0.09], [0.014, -0.112], [0.035, -0.13],
    ].map(([x, y]) => new Vector3(x, y, 0)));

    this.frame.add(new Mesh(new TubeGeometry(curve, 60, 0.0052, 8), wood));

    for (const side of [-1, 1]) {
      const tip = new Mesh(new SphereGeometry(0.008, 12, 8), wood);
      tip.position.set(0.035, side * 0.13, 0);
      this.frame.add(tip);
    }

    const grip = new Mesh(
      new CylinderGeometry(0.009, 0.009, 0.036, 10),
      clay('#7d1f2b', { smooth: true })
    );

    grip.position.set(-0.023, 0, 0);
    this.frame.add(grip);

    const silk = new MeshBasicMaterial({ color: '#fff0cf' });
    this.strings = [-1, 1].map((side) => {
      const string = new Mesh(new CylinderGeometry(0.0011, 0.0011, 1, 4), silk);
      this.frame.add(string);

      return { string, end: new Vector3(0.035, side * 0.13, 0) };
    });

    this.arrow = buildArrow();
    this.arrow.scale.setScalar(0.17);
    this.arrow.rotation.y = -Math.PI / 2;
    this.tip = this.glow('#ffffff', 0.1);
    this.frame.add(this.arrow, this.tip);
    this.wings = [-1, 1].map((side) => {
      const wing = new Wing();
      wing.object.scale.x = side;
      wing.object.position.set(side * 0.03, 0.016, -0.075);
      this.bow.add(wing.object);

      return wing;
    });
    this.halo = this.glow('#ffffff', 0.5);
    this.halo.position.z = -0.08;
    this.bow.add(this.frame, this.halo);
    this.flying = buildArrow();
    this.flying.scale.setScalar(0.2);
    this.object.add(this.bow, this.flying);
  }

  animate(dt) {
    const { bow, frame, clock, shown, arrow, tip } = this;
    bow.visible = shown > 0;
    this.fly(dt);

    if (!bow.visible) return;

    const open =
      ease(0, 1, this.ramp('wings', 0.9, dt)) *
      (1 - ease(0, 1, this.ramp('fold', 1.1, dt)));

    const flap = Math.sin(clock * (open < 0.98 ? 9 : 2.6)) * open;
    const nocked = this.ramp('nock', 0.4, dt);
    const drawn = ease(0, 1, this.ramp('draw', 0.7, dt));
    const fired = this.done.fire > 0 || this.since('fire') >= 0;

    if (fired) this.done.fire = 1;
    const tight = fired ? 0 : drawn;
    const sad = this.ramp('dark', 0.8, dt) * (fired ? 0 : 1);

    bow.position.copy(this.palm);
    bow.position.y += 0.19 + 0.01 * flap - 0.05 * this.ramp('fold', 1.5, dt);
    bow.position.z += 0.07;
    bow.scale.setScalar(
      Math.max(0.001, 1.12 * (this.wanted ? spring(shown) : shown))
    );

    // Once drawn, it goes from one player to the next
    const pick = Math.floor(clock / 1.5);
    const aim = tight * (0.75 + 0.55 * Math.sin(pick * 2.6));
    const lift = tight * 0.22 * Math.sin(pick * 1.9);
    const slow = 1 - Math.exp(-dt / 0.16);
    frame.rotation.y += (aim - frame.rotation.y) * slow;
    frame.rotation.z +=
      (lift - 0.12 + 0.02 * Math.sin(2 * clock) - frame.rotation.z) * slow;

    // ---- the string and its arrow
    goal.set(0.036 + 0.062 * tight, 0, 0);

    if (fired)
      goal.x +=
        0.01 *
        Math.sin(90 * clock) *
        Math.exp(-6 * Math.max(0, this.since('fire')));

    for (const { string, end } of this.strings) {
      string.position.addVectors(end, goal).multiplyScalar(0.5);
      spot.subVectors(end, goal);
      string.scale.y = spot.length();
      string.quaternion.setFromUnitVectors(UP, spot.normalize());
    }

    arrow.visible = nocked > 0 && !fired;
    arrow.scale.setScalar(Math.max(0.001, 0.17 * spring(nocked)));
    arrow.position.set(goal.x - 0.165, 0, 0.004);
    tip.visible = arrow.visible;
    tip.position.copy(arrow.position);
    const heat = 0.7 + 0.3 * Math.sin(5 * clock);
    tip.material.color
      .setRGB(1, 0.3 * (1 - sad), 0.25 * (1 - sad))
      .multiplyScalar(nocked * heat);
    tip.scale.setScalar(0.09 + 0.05 * tight);

    this.wings[0].spread(open, flap);
    this.wings[1].spread(open, flap);
    const bright = 0.32 + 0.12 * Math.sin(2 * clock);
    this.halo.material.color
      .setRGB(0.9, 0.5 - 0.35 * sad, 0.25 - 0.18 * sad)
      .multiplyScalar(bright);

    for (let n = this.due('gold', 12, dt); n > 0; n--) {
      this.sparks.emit(bow.position, {
        speed: [0.04 * (Math.random() - 0.5), -0.05, 0.02],
        life: 1.1,
        size: 0.006 + 0.008 * Math.random(),
        color: GOLD,
        cover: 0.2,
        spread: 0.1,
      });
    }

    this.twine(dt);

    if (this.now('fire')) {
      frame.updateMatrixWorld(true);
      arrow.getWorldPosition(this.flying.position);
      this.flew = 0;
    }

    if (this.now('away')) this.moult();
    this.shine(
      0.11 * bright * 2,
      (0.05 - 0.03 * sad) * bright * 2,
      0.02 * bright * 2,
      bow.position
    );
  }

  /** Two lives winding around each other. */
  twine(dt) {
    const since = this.since('twine');
    const until = this.cues.untwine ?? Infinity;

    if (since < 0 || this.t > until || !this.wanted) return;

    for (let n = this.due('twine', 150, dt); n > 0; n--) {
      const side = Math.random() < 0.5 ? 0 : Math.PI;
      const a = this.t * 3.4 - Math.random() * dt * 3.4 + side;
      const high = ((since * 0.55 + Math.random() * 0.02) % 1) * 0.34 - 0.17;
      const wide = 0.085 * Math.cos((high / 0.17) * 1.25);
      spot.copy(this.bow.position);
      spot.x += Math.cos(a + high * 22) * wide;
      spot.z += Math.sin(a + high * 22) * wide;
      spot.y += high;
      this.sparks.emit(spot, {
        speed: [0, 0, 0],
        life: 1.5,
        size: 0.013,
        color: side ? GOLD : ROSE,
        cover: 0.35,
      });
    }
  }

  fly(dt) {
    const { flying } = this;
    flying.visible = this.flew >= 0 && this.flew < 0.75;

    if (!flying.visible) return;
    this.flew += dt;
    // Past the camera, on the left
    spot.set(-1.1, 0.42, 1.5).normalize();
    flying.position.addScaledVector(spot, dt * (1.2 + 4 * this.flew));
    flying.lookAt(goal.copy(flying.position).add(spot));

    for (let n = this.due('trail', 170, dt); n > 0; n--) {
      this.sparks.emit(flying.position, {
        speed: [0.05 * (Math.random() - 0.5), 0.03, 0],
        life: 0.5 + 0.8 * Math.random(),
        size: 0.01 + 0.014 * Math.random(),
        color: Math.random() < 0.6 ? GOLD : ROSE,
        cover: 0.25,
        lift: -0.05,
        spread: 0.012,
      });
    }
  }

  /** Feathers and gold dust. */
  moult() {
    for (let i = 0; i < 90; i++) {
      const a = Math.random() * 2 * Math.PI;
      const fast = 0.05 + 0.2 * Math.random();
      const down = i % 3 === 0;
      this.sparks.emit(this.bow.position, {
        speed: [Math.cos(a) * fast, Math.sin(a) * fast, 0.04],
        life: 1 + 1.2 * Math.random(),
        size: down ? 0.022 : 0.011,
        color: down ? DOWN : GOLD,
        cover: down ? 0.8 : 0.25,
        drag: 1.6,
        lift: -0.05,
        spread: 0.07,
      });
    }
  }
}
