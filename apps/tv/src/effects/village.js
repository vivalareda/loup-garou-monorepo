import {
  AdditiveBlending,
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Sprite,
  SpriteMaterial,
  Vector3,
} from 'three';
import { ease } from '../motion.js';
import { clay } from './clay.js';
import { Effect, spring } from './effect.js';

const WARM = [1, 0.55, 0.2];
const FEAR = [1, 0.12, 0.05];
const DUST = [1, 0.75, 0.35];

/** x, z, width, height of the walls, height of the roof. The last one is the prey. */
const HOUSES = [
  [-0.078, 0.004, 0.036, 0.026, 0.026],
  [0.076, 0, 0.038, 0.027, 0.028],
  [-0.036, -0.042, 0.034, 0.034, 0.03],
  [0.034, -0.048, 0.028, 0.056, 0.056],
  [0.046, 0.044, 0.034, 0.024, 0.024],
  [-0.014, 0.036, 0.042, 0.032, 0.034],
];

const ROOFS = [
  '#5e2c20',
  '#43343c',
  '#523826',
  '#303c50',
  '#502f2b',
  '#6e2e20',
];

/** x, z and height of the firs around them. */
const FIRS = [
  [-0.098, -0.03, 0.05],
  [-0.062, 0.046, 0.036],
  [0.1, -0.034, 0.055],
  [0.001, -0.07, 0.06],
  [0.088, 0.036, 0.034],
];

/** A sleeping hamlet that fits in a palm. */
export function buildVillage(dot) {
  const object = new Group();
  object.rotation.x = 0.3;
  const wall = clay('#7d6c59');
  const fir = clay('#1d3b35');

  const ground = new Mesh(
    new CylinderGeometry(0.118, 0.07, 0.022, 11),
    clay('#33423a')
  );

  ground.position.y = -0.011;
  object.add(ground);

  const houses = HOUSES.map(([x, z, wide, high, roof], i) => {
    const house = new Group();
    house.position.set(x, 0, z);
    house.rotation.y = -0.35 * Math.sin(i * 2.4 + 0.4);
    const walls = new Mesh(new BoxGeometry(wide, high, wide * 0.85), wall);
    walls.position.y = high / 2;

    const top = new Mesh(
      new ConeGeometry(wide * 0.82, roof, 4),
      clay(ROOFS[i])
    );

    top.rotation.y = Math.PI / 4;
    top.position.y = high + roof / 2 - 0.001;
    const light = new MeshBasicMaterial({ toneMapped: false });
    house.add(walls, top);

    for (const side of [-1, 1]) {
      const pane = new Mesh(new PlaneGeometry(wide * 0.24, high * 0.4), light);

      pane.position.set(side * wide * 0.22, high * 0.52, wide * 0.43 + 0.0006);
      house.add(pane);
    }

    const halo = new Sprite(
      new SpriteMaterial({
        map: dot,
        blending: AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );

    halo.position.set(0, high * 0.5, wide * 0.7);
    halo.scale.setScalar(wide * 3);
    halo.renderOrder = 60;
    house.add(halo);
    object.add(house);

    return { house, light, halo };
  });

  const firs = FIRS.map(([x, z, high]) => {
    const tree = new Mesh(new ConeGeometry(high * 0.32, high, 6), fir);
    tree.geometry.translate(0, high / 2, 0);
    tree.position.set(x, 0, z);
    object.add(tree);

    return tree;
  });

  return { object, houses, firs };
}

const spot = new Vector3();

/**
 * The village, asleep or awake in his palm. `lights` come on, `doomed` makes
 * one window shiver until `safe`, `out` (from, to) puts them all out, and
 * `dust` turns everything to golden dust.
 */
export class Village extends Effect {
  static pace = [1.1, 0.55];

  constructor(cues) {
    super(cues, 260);
    this.village = buildVillage(this.dot);
    this.object.add(this.village.object);
  }

  animate(dt) {
    const { village, clock, shown, cues } = this;
    const { object, houses, firs } = village;
    object.visible = shown > 0;

    if (!object.visible) return;
    object.position.copy(this.palm);
    object.position.y += 0.088 + 0.004 * Math.sin(1.6 * clock);
    object.scale.setScalar(
      Math.max(0.001, this.wanted ? spring(shown) : shown)
    );
    object.rotation.y = 0.16 * Math.sin(0.7 * clock);

    const last = houses.length - 1;
    const [from, to] = cues.out ?? [Infinity, Infinity];
    const on = this.ramp('lights', 1.6, dt);

    const fear =
      ease(0, 0.6, this.since('doomed')) *
      (1 - ease(0, 0.6, this.since('safe')));

    let lit = 0;

    houses.forEach(({ house, light, halo }, i) => {
      house.scale.setScalar(
        this.wanted ? Math.max(0.001, spring(shown * 1.6 - 0.1 * i)) : 1
      );
      const out = from + ((to - from) * i) / last;
      let bright = ease(0.12 * i, 0.12 * i + 0.4, on);

      if (this.t >= out) bright *= 1 - ease(out, out + 0.35, this.t);
      const scared = i === last ? fear : 0;
      bright *= 1 + 0.4 * scared * Math.sin(29 * clock) * Math.sin(11 * clock);
      const tone = WARM.map((c, k) => (c + (FEAR[k] - c) * scared) * bright);
      light.color.setRGB(0.035 + tone[0], 0.03 + tone[1], 0.04 + tone[2]);
      halo.material.color.setRGB(...tone).multiplyScalar(0.42 + 0.3 * scared);
      lit += bright / houses.length;
    });

    firs.forEach((tree, i) =>
      tree.scale.setScalar(
        this.wanted ? Math.max(0.001, spring(shown * 1.5 - 0.08 * i)) : 1
      )
    );

    for (let n = this.due('smoke', shown === 1 ? 9 : 0, dt); n > 0; n--) {
      houses[Math.floor(Math.random() * last)].house.getWorldPosition(spot);
      spot.y += 0.06;
      this.sparks.emit(spot, {
        speed: [0.006, 0.03, 0],
        life: 1.3,
        size: 0.02,
        color: [0.05, 0.055, 0.06],
        cover: 0.25,
        drag: 0.3,
      });
    }

    const dust = this.since('dust');

    if (dust > 0 && dust < 0.9) {
      for (let n = this.due('dust', 170, dt); n > 0; n--) {
        spot.copy(object.position);
        spot.x += 0.2 * (Math.random() - 0.5);
        spot.y += 0.08 * Math.random();
        this.sparks.emit(spot, {
          speed: [
            0.12 + 0.2 * Math.random(),
            0.08 * Math.random(),
            0.25 * Math.random(),
          ],
          life: 0.8 + 1.4 * Math.random(),
          size: 0.008 + 0.014 * Math.random(),
          color: DUST,
          cover: 0.2,
          lift: 0.04,
          drag: 0.9,
        });
      }
    }

    this.shine(
      0.05 * lit + 0.05 * fear,
      0.026 * lit,
      0.01 * lit,
      object.position
    );
  }
}
