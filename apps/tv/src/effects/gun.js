import {
  BoxGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- three.js's name
  Shape as Outline,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import { clamp } from '../motion.js';
import { clay } from './clay.js';
import { Effect, spring } from './effect.js';

const FIRE = [1, 0.5, 0.12];
const POWDER = [0.16, 0.155, 0.15];
const GLEAM = [1, 0.72, 0.28];

/** A hunter's old flintlock, 1 long, pointing to the left. */
function makeMusket() {
  const gun = new Group();
  const wood = clay('#6b3d1f', { shine: 0.15 });
  const iron = clay('#4c5258', { shine: 0.9, smooth: true });
  const brass = clay('#b98436', { shine: 1, smooth: true });

  const side = new Outline();

  // prettier-ignore
  const outline = [
    [-0.36, 0], [-0.36, -0.024], [-0.04, -0.034], [0.06, -0.04], [0.14, -0.075],
    [0.22, -0.094], [0.5, -0.165], [0.515, -0.05], [0.24, -0.018], [0.15, 0.002], [0.08, 0.008],
  ];

  for (const [x, y] of outline) side.lineTo(x, y);

  const stock = new Mesh(
    new ExtrudeGeometry(side, {
      depth: 0.03,
      bevelSize: 0.006,
      bevelThickness: 0.006,
      bevelSegments: 2,
    }),
    wood
  );

  stock.position.z = -0.015;

  const barrel = new Mesh(new CylinderGeometry(0.017, 0.021, 0.62, 14), iron);
  barrel.rotation.z = Math.PI / 2;
  barrel.position.set(-0.21, 0.014, 0);
  const mouth = new Mesh(new TorusGeometry(0.018, 0.006, 8, 18), brass);
  mouth.rotation.y = Math.PI / 2;
  mouth.position.set(-0.52, 0.014, 0);
  gun.add(stock, barrel, mouth);

  for (const x of [-0.34, -0.17]) {
    const band = new Mesh(new CylinderGeometry(0.027, 0.027, 0.02, 14), brass);
    band.rotation.z = Math.PI / 2;
    band.position.set(x, 0.004, 0);
    gun.add(band);
  }

  const guard = new Mesh(
    new TorusGeometry(0.034, 0.0045, 8, 20, Math.PI),
    brass
  );

  guard.rotation.z = Math.PI;
  guard.position.set(0.09, -0.052, 0);
  const plate = new Mesh(new BoxGeometry(0.11, 0.034, 0.012), iron);
  plate.position.set(0.07, -0.012, 0.022);
  const hammer = new Mesh(new BoxGeometry(0.016, 0.06, 0.012), iron);
  hammer.geometry.translate(0, 0.03, 0);
  hammer.position.set(0.1, 0, 0.026);
  gun.add(guard, plate, hammer);

  return { gun, hammer };
}

const spot = new Vector3();

/**
 * The hunter's musket, and the last `bullet` he has. It is pointed at the
 * whole forest while he chooses. `cock` lifts the hammer, `fire` shoots.
 */
export class Gun extends Effect {
  constructor(cues) {
    super(cues, 260);
    this.musket = makeMusket();
    this.musket.gun.scale.setScalar(0.36);
    const lead = clay('#c98a2c', { shine: 1, smooth: true, glow: 0.25 });
    this.ball = new Group();
    const body = new Mesh(new CylinderGeometry(0.011, 0.011, 0.022, 16), lead);
    const nose = new Mesh(new SphereGeometry(0.011, 16, 10), lead);
    nose.scale.y = 1.5;
    nose.position.y = 0.011;

    const ring = new Mesh(
      new TorusGeometry(0.0112, 0.0016, 6, 18),
      clay('#7a4a18', { shine: 1 })
    );

    ring.rotation.x = Math.PI / 2;
    ring.position.y = -0.006;
    this.ball.add(body, nose, ring);
    this.halo = this.glow('#ffffff', 0.17);
    this.flash = this.glow('#ffffff', 0.5);
    this.object.add(this.musket.gun, this.ball, this.halo, this.flash);
  }

  animate(dt) {
    const { clock, shown, ball, halo, flash } = this;
    const { gun, hammer } = this.musket;
    gun.visible = shown > 0;
    const grown = this.wanted ? spring(shown) : shown;
    const fired = this.since('fire');
    const kick = fired >= 0 ? Math.exp(-7 * fired) : 0;
    const angry = this.ramp('cock', 0.4, dt);

    gun.position.copy(this.palm);
    gun.position.x += -0.035 + 0.06 * kick;
    gun.position.y += 0.125 + 0.005 * Math.sin(1.7 * clock) + 0.02 * kick;
    gun.position.z += 0.05;
    gun.rotation.set(
      0.12,
      -0.32 + 0.1 * Math.sin(0.8 * clock),
      -0.1 - 0.35 * kick
    );
    gun.scale.setScalar(Math.max(0.001, 0.36 * grown));
    hammer.rotation.z = fired >= 0 ? 0.5 : -0.75 * angry;

    // ---- the last bullet, turning above it
    const born = this.ramp('bullet', 0.6, dt);
    const loaded = born * grown * (fired >= 0 ? 0 : 1);
    ball.visible = loaded > 0;
    halo.visible = ball.visible;
    ball.position.copy(gun.position);
    ball.position.y += 0.085 + 0.006 * Math.sin(2.3 * clock);
    ball.position.x -= 0.03;
    ball.rotation.set(0.25, 2.2 * clock, 0.35);
    ball.scale.setScalar(Math.max(0.001, 1.5 * spring(born) * grown));
    halo.position.copy(ball.position);
    halo.position.z -= 0.02;
    const pulse = 0.75 + 0.25 * Math.sin(4 * clock);
    halo.material.color
      .setRGB(0.8, 0.4 - 0.28 * angry, 0.1 - 0.06 * angry)
      .multiplyScalar(loaded * pulse);

    if (this.now('bullet')) this.glitter(ball.position, 26, 0.3);

    if (loaded > 0) {
      for (let n = this.due('gleam', 7, dt); n > 0; n--)
        this.glitter(ball.position, 1, 0.03);
    }

    // ---- the shot
    if (this.now('fire')) this.shoot(gun);
    flash.visible = kick > 0.02;
    flash.position.copy(gun.position);
    flash.position.x -= 0.21;
    flash.position.y += 0.03;
    flash.scale.setScalar(0.35 + 0.5 * kick);
    flash.material.color
      .setRGB(1, 0.6, 0.25)
      .multiplyScalar(clamp(2 * kick, 0, 1.4));

    this.shine(
      0.06 * loaded * pulse + 0.7 * kick,
      (0.028 - 0.02 * angry) * loaded + 0.36 * kick,
      0.008 * loaded + 0.12 * kick,
      ball.position
    );
  }

  glitter(at, count, fast) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * 2 * Math.PI;
      const speed = fast * (0.3 + 0.7 * Math.random());
      this.sparks.emit(at, {
        speed: [Math.cos(a) * speed, Math.sin(a) * speed, 0],
        life: 0.5 + 0.5 * Math.random(),
        size: 0.012,
        color: GLEAM,
        cover: 0.3,
        drag: 3,
        spread: 0.014,
      });
    }
  }

  shoot(gun) {
    spot.copy(gun.position);
    spot.x -= 0.2;
    spot.y += 0.025;

    for (let i = 0; i < 120; i++) {
      const smoke = i % 3 === 0;
      const far = Math.random();
      this.sparks.emit(spot, {
        speed: smoke
          ? [
              -0.7 * far,
              0.12 * (Math.random() - 0.3),
              0.1 * (Math.random() - 0.5),
            ]
          : [-2.6 * far - 0.2, 0.7 * (Math.random() - 0.45) * (1.1 - far), 0],
        life: smoke ? 1.2 + Math.random() : 0.25 + 0.4 * Math.random(),
        size: smoke ? 0.1 : 0.02,
        color: smoke ? POWDER : FIRE,
        cover: smoke ? 0.5 : 0.1,
        drag: smoke ? 3 : 2,
        lift: smoke ? 0.05 : 0,
        spread: 0.01,
      });
    }

    // The trail it leaves across the clearing
    for (let i = 0; i < 40; i++) {
      spot.x -= 0.012;
      this.sparks.emit(spot, {
        speed: [0, 0.01, 0],
        life: 0.3 + 0.012 * i,
        size: 0.011,
        color: GLEAM,
        cover: 0.2,
      });
    }
  }
}
