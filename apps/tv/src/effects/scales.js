import {
  ConeGeometry,
  CylinderGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
} from 'three';
import { ease } from '../motion.js';
import { clay } from './clay.js';
import { Effect, spring } from './effect.js';

const SPARK = [1, 0.62, 0.22];

/** Half the outline of a pawn. */
// prettier-ignore
const PAWN = [[0, 0], [0.017, 0], [0.018, 0.005], [0.011, 0.01], [0.0065, 0.024], [0.0095, 0.03], [0.0055, 0.033]];

function makePawn(color) {
  const pawn = new Group();
  const paint = clay(color, { smooth: true, shine: 0.5 });

  const body = new Mesh(
    new LatheGeometry(
      PAWN.map(([x, y]) => new Vector2(x, y)),
      20
    ),
    paint
  );

  const head = new Mesh(new SphereGeometry(0.0105, 18, 12), paint);
  head.position.y = 0.041;
  pawn.add(body, head);

  return { pawn, paint };
}

const spot = new Vector3();

/**
 * The village's judgement: a villager in each pan. For a while, from `doubt`
 * to `trust`, one of them has ears and eyes that a villager should not have.
 * It sways while they debate, and falls to one side at `verdict`.
 */
export class Scales extends Effect {
  constructor(cues) {
    super(cues, 140);
    this.stand = new Group();
    const brass = clay('#b98a3c', { shine: 1, smooth: true });
    const foot = new Mesh(new CylinderGeometry(0.022, 0.042, 0.014, 24), brass);

    const post = new Mesh(
      new CylinderGeometry(0.0048, 0.0062, 0.17, 12),
      brass
    );

    post.position.y = 0.088;
    const knob = new Mesh(new SphereGeometry(0.0105, 16, 12), brass);
    knob.position.y = 0.18;
    this.beam = new Group();
    this.beam.position.y = 0.165;
    const bar = new Mesh(new CylinderGeometry(0.0038, 0.0038, 0.23, 10), brass);
    bar.rotation.z = Math.PI / 2;
    this.beam.add(bar);
    this.stand.add(foot, post, knob, this.beam);
    const chain = clay('#8d6a30', { shine: 0.6 });

    this.pans = [-1, 1].map((side) => {
      const pan = new Group();

      const dish = new Mesh(
        new CylinderGeometry(0.041, 0.027, 0.009, 28),
        brass
      );

      dish.position.y = -0.096;
      const lip = new Mesh(new TorusGeometry(0.041, 0.0025, 8, 32), brass);
      lip.rotation.x = Math.PI / 2;
      lip.position.y = -0.0915;
      pan.add(dish, lip);

      for (const a of [0.5, 2.6, 4.7]) {
        const link = new Mesh(
          new CylinderGeometry(0.0009, 0.0009, 1, 4),
          chain
        );

        const end = new Vector3(
          0.039 * Math.cos(a),
          -0.092,
          0.039 * Math.sin(a)
        );

        link.position.copy(end).multiplyScalar(0.5);
        link.scale.y = end.length();
        link.quaternion.setFromUnitVectors(
          new Vector3(0, 1, 0),
          end.clone().normalize()
        );
        pan.add(link);
      }

      const { pawn, paint } = makePawn('#e4d5b4');
      pawn.position.y = -0.091;
      pawn.scale.setScalar(1.25);
      pan.add(pawn);
      this.stand.add(pan);

      return { side, pan, pawn, paint };
    });

    // What the one on the right may be hiding
    this.ears = new Group();
    this.earPaint = clay('#17131a');

    for (const side of [-1, 1]) {
      const ear = new Mesh(new ConeGeometry(0.0052, 0.017, 4), this.earPaint);
      ear.position.set(side * 0.0068, 0.053, 0);
      ear.rotation.z = -side * 0.28;

      const eye = new Mesh(
        new SphereGeometry(0.0021, 8, 6),
        new MeshBasicMaterial({ color: '#ff3a18', toneMapped: false })
      );

      eye.position.set(side * 0.0042, 0.0425, 0.0096);
      this.ears.add(ear, eye);
    }

    this.red = this.glow('#ffffff', 0.1);
    this.red.position.set(0, 0.043, 0.01);
    this.ears.add(this.red);
    this.pans[1].pawn.add(this.ears);
    this.halo = this.glow('#ffffff', 0.5);
    this.object.add(this.stand, this.halo);
    this.lean = 0;
    this.speed = 0;
  }

  animate(dt) {
    const { stand, clock, shown } = this;
    stand.visible = shown > 0;
    this.halo.visible = stand.visible;

    if (!stand.visible) return;
    stand.position.copy(this.palm);
    stand.position.y += 0.05 + 0.003 * Math.sin(1.5 * clock);
    stand.position.z += 0.02;
    stand.scale.setScalar(
      Math.max(0.001, 1.22 * (this.wanted ? spring(shown) : shown))
    );
    stand.rotation.y = 0.2 * Math.sin(0.6 * clock);

    // A spring, so that it swings before it settles
    const verdict = this.since('verdict') >= 0;

    const goal = verdict
      ? -0.42
      : 0.2 * Math.sin(1.15 * clock) + 0.09 * Math.sin(2.7 * clock);

    this.speed +=
      ((goal - this.lean) * (verdict ? 160 : 40) -
        this.speed * (verdict ? 9 : 7)) *
      dt;
    this.lean += this.speed * dt;
    this.beam.rotation.z = this.lean;

    for (const { side, pan } of this.pans) {
      pan.position.set(
        side * 0.112 * Math.cos(this.lean),
        0.165 + side * 0.112 * Math.sin(this.lean),
        0
      );
      pan.rotation.z = -0.25 * this.speed * 0.2;
    }

    // ---- a doubt
    const doubt =
      ease(0, 0.25, this.since('doubt')) *
      (1 - ease(0, 0.3, this.since('trust')));

    this.ears.visible = doubt > 0.01;
    this.ears.scale.setScalar(Math.max(0.001, spring(doubt)));
    this.pans[1].paint.uniforms.uColor.value
      .set('#e4d5b4')
      .lerp(this.earPaint.uniforms.uColor.value, doubt * 0.95);
    this.red.material.color.setRGB(0.9, 0.06, 0.02).multiplyScalar(doubt);
    this.pans[1].pawn.rotation.z = 0.12 * doubt * Math.sin(17 * clock);

    this.halo.position.copy(stand.position);
    this.halo.position.y += 0.12;
    this.halo.position.z -= 0.1;
    this.halo.material.color
      .setRGB(0.55, 0.36, 0.13)
      .multiplyScalar(0.3 * shown);

    if (this.now('verdict')) {
      spot.copy(stand.position);
      spot.x += 0.13;
      spot.y += 0.04;

      for (let i = 0; i < 46; i++) {
        const a = Math.random() * 2 * Math.PI;
        const fast = 0.1 + 0.4 * Math.random();
        this.sparks.emit(spot, {
          speed: [Math.cos(a) * fast, Math.abs(Math.sin(a)) * fast, 0.1],
          life: 0.4 + 0.6 * Math.random(),
          size: 0.013,
          color: SPARK,
          cover: 0.4,
          drag: 2.5,
          lift: -0.4,
        });
      }
    }

    this.shine(
      0.05 + 0.12 * doubt,
      0.032 - 0.02 * doubt,
      0.012 - 0.008 * doubt,
      this.halo.position
    );
  }
}
