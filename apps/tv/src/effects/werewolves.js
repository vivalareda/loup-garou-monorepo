import {
  Color,
  ConeGeometry,
  Group,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from 'three';
import { clamp, ease } from '../motion.js';
import { clay } from './clay.js';
import { spring } from './effect.js';
import { Particles, softDot } from './particles.js';
import { PREMULTIPLIED, drawing, mirrored, shadowMaterial } from './smoke.js';
import { buildVillage } from './village.js';

const SMOKE = [0.002, 0.001, 0.002];
const EMBER = [1, 0.1, 0.04];
const WARM = [1, 0.55, 0.2];

/** Where eyes open in the forest: from the left and top of the picture, and how big. */
const LURKING = [
  { x: 0.146, y: 0.53, size: 0.082 },
  { x: 0.846, y: 0.5, size: 0.06 },
  { x: 0.8, y: 0.78, size: 0.086 },
  { x: 0.047, y: 0.7, size: 0.058 },
  { x: 0.95, y: 0.67, size: 0.062 },
  { x: 0.697, y: 0.37, size: 0.036 },
  { x: 0.9, y: 0.36, size: 0.034 },
];

/** Two slanted eyes glowing in the dark, on a quad twice as wide as high. */
function eyesMaterial() {
  return new ShaderMaterial({
    ...PREMULTIPLIED,
    uniforms: {
      uOpen: { value: 0 },
      uGlow: { value: 1 },
      uLook: { value: new Vector3() },
    },
    vertexShader: /* glsl */ `
      varying vec2 vSpot;
      void main() {
        vSpot = position.xy * 4.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpen, uGlow;
      uniform vec3 uLook;
      varying vec2 vSpot;
      void main() {
        float side = vSpot.x < 0.0 ? -1.0 : 1.0;
        // Both eyes as one: x goes from the nose outwards
        vec2 p = vec2(vSpot.x * side - 0.78, vSpot.y);
        float a = 0.36;
        p = mat2(cos(a), -sin(a), sin(a), cos(a)) * p;
        float arch = max(0.0, 1.0 - pow(abs(p.x / 0.56), 2.2));
        float top = 0.2 * arch * uOpen;
        float bottom = -0.2 * arch * uOpen;
        float soft = max(fwidth(p.y), 0.008);
        float inside = smoothstep(-soft, soft, top - p.y) * smoothstep(-soft, soft, p.y - bottom)
          * step(0.001, uOpen) * step(abs(p.x), 0.56);

        vec2 iris = p - vec2(uLook.x * side * 0.2, uLook.y * 0.06);
        float r = length(iris * vec2(1.0, 1.15));
        vec3 color = mix(vec3(1.0, 0.62, 0.12), vec3(0.9, 0.03, 0.015), smoothstep(0.03, 0.3, r));
        color *= 0.75 + 0.45 * uGlow;
        float slit = length(iris * vec2(6.5, 1.25));
        color *= smoothstep(0.17, 0.26, slit);

        float far = length(p * vec2(0.8, 1.5));
        float glow = exp(-4.2 * far) * smoothstep(1.0, 0.55, abs(vSpot.y))
          * smoothstep(2.0, 1.5, abs(vSpot.x)) * uOpen * uGlow;
        gl_FragColor = vec4(color * inside + vec3(0.75, 0.03, 0.015) * glow * (1.0 - inside), inside);
        #include <colorspace_fragment>
      }
    `,
  });
}

// Red is how much a part catches the light

const drawHead = () =>
  drawing(({ blot, both }) => {
    // prettier-ignore
    blot('#000', 5, mirrored([
      [0, 0.34], [0.1, 0.37], [0.17, 0.4], [0.33, 0.7], [0.41, 0.44], [0.42, 0.24],
      [0.52, 0.14], [0.46, 0.1], [0.58, -0.03], [0.48, -0.03], [0.55, -0.18], [0.43, -0.15],
      [0.46, -0.31], [0.34, -0.25], [0.3, -0.36], [0.23, -0.4], [0.12, -0.37], [0, -0.41],
    ]));
    // Inside the ears, brows, cheeks, muzzle
    both('#a00', 5, [
      [0.22, 0.4],
      [0.325, 0.6],
      [0.36, 0.36],
    ]);
    both('#800', 7, [
      [0.05, 0.12],
      [0.36, 0.28],
      [0.3, 0.2],
    ]);
    both('#600', 6, [
      [0.3, -0.02],
      [0.47, 0.06],
      [0.33, -0.1],
    ]);
    both('#500', 6, [
      [0.28, -0.14],
      [0.42, -0.1],
      [0.3, -0.21],
    ]);
    blot(
      '#700',
      8,
      mirrored([
        [0, 0.2],
        [0.05, 0.1],
        [0.09, -0.12],
        [0.18, -0.3],
        [0.1, -0.3],
        [0, -0.26],
      ])
    );
    blot(
      '#000',
      3,
      mirrored([
        [0, -0.14],
        [0.09, -0.15],
        [0.07, -0.23],
        [0, -0.27],
      ])
    );
    both('#d00', 3, [
      [0.02, -0.155],
      [0.075, -0.16],
      [0.05, -0.175],
    ]);
  });

const drawJaw = () =>
  drawing(({ blot }) => {
    // prettier-ignore
    blot('#000', 5, mirrored([
      [0, 0.02], [0.13, 0.03], [0.24, 0.12], [0.3, 0.16], [0.28, 0.02], [0.31, -0.06],
      [0.22, -0.07], [0.2, -0.17], [0.12, -0.15], [0.08, -0.24], [0, -0.2],
    ]));
    blot(
      '#500',
      7,
      mirrored([
        [0, -0.04],
        [0.14, -0.01],
        [0.1, -0.1],
        [0, -0.12],
      ])
    );
  });

/** Out-and-down pairs for one jaw's teeth: where, how long and how thick. */
const FANGS = [
  [0.185, 0.17, 0.034],
  [0.125, 0.075, 0.022],
  [0.075, 0.06, 0.02],
  [0.026, 0.055, 0.019],
];

/** A row of fangs pointing down (or up), 1 being the wolf's width. */
function makeFangs(up) {
  const row = new Group();
  const ivory = clay('#e9d9c0', { glow: 0.12 });

  for (const [x, length, thick] of FANGS) {
    for (const side of [-1, 1]) {
      const long = length * (up ? 0.8 : 1);
      const fang = new Mesh(new ConeGeometry(thick, long, 7), ivory);
      const flip = up ? 1 : -1;
      fang.scale.y = flip;
      fang.position.set(
        side * x * (up ? 0.86 : 1),
        (flip * long) / 2,
        0.05 - 1.4 * x * x
      );
      fang.rotation.z = side * flip * (up ? 0.1 : -0.07);
      row.add(fang);
    }
  }

  return row;
}

/** The wolf made of shadow, 1 wide. */
class ShadowWolf {
  constructor() {
    const quad = new PlaneGeometry(512 / 330, 512 / 330);
    this.object = new Group();
    this.head = new Group();
    this.jaw = new Group();
    this.smoke = [drawHead(), drawJaw()].map((map) => shadowMaterial(map));
    const [head, jaw] = this.smoke.map((material) => new Mesh(quad, material));
    head.renderOrder = 71;
    jaw.renderOrder = 70;
    this.eyes = new Mesh(new PlaneGeometry(1, 0.5), eyesMaterial());
    this.eyes.renderOrder = 75;
    this.eyes.scale.setScalar(0.62);
    this.eyes.position.set(0, 0.07, 0.02);
    const [upper, lower] = [makeFangs(false), makeFangs(true)];
    upper.position.y = -0.375;
    lower.position.y = 0.02;
    this.head.add(head, this.eyes, upper);
    this.jaw.add(jaw, lower);
    this.fangs = [upper, lower];
    this.object.add(this.head, this.jaw);
    this.object.visible = false;
  }

  /**
   * @param {number} shown 0 to 1
   * @param {number} open the mouth, 0 to 1
   * @param {number} eyes 0 to 1
   */
  update(shown, open, eyes, t) {
    this.object.visible = shown > 0;
    this.head.position.y = 0.13 * open;
    this.head.rotation.x = -0.12 * open;
    this.jaw.position.y = -0.41 - 0.2 * open;

    for (const { uniforms } of this.smoke) {
      uniforms.uShown.value = shown;
      uniforms.uTime.value = t;
    }

    for (const row of this.fangs) {
      row.scale.y = Math.max(0.001, ease(0.7, 1, shown));
      row.visible = shown > 0.7;
    }

    this.eyes.material.uniforms.uOpen.value = eyes;
    this.eyes.material.uniforms.uGlow.value = 1.1 + 0.2 * Math.sin(9 * t);
    this.eyes.material.uniforms.uLook.value.set(0, -1, 0);
  }
}

const spot = new Vector3();
const seen = new Vector3();

/**
 * A blood moon rises, eyes open in the forest, and a village sleeps in his
 * palm: its windows go out until one is left, for the wolf.
 *
 * They stay while the wolves choose, until a clip with `sleep` or another
 * effect. At `reign`, a giant wolf rises over the forest. `cues` are the moments of a clip, in seconds, all optional: `moon`,
 * `eyes`, `hunger`, `village`, `prey`, `chosen`, `wolf`, `bite` and `sleep`.
 */
export class Werewolves {
  constructor(cues) {
    this.object = new Group();
    this.light = new Color();
    this.lightAt = new Vector3();
    this.finished = false;
    this.lingers = true;
    this.blood = 0;
    this.clock = 0;
    this.near = 0;
    this.dot = softDot();
    this.particles = new Particles(260);
    this.village = buildVillage(this.dot);
    this.wolf = new ShadowWolf();
    this.wolf.object.scale.setScalar(0.41);
    this.master = new ShadowWolf();
    this.master.object.scale.setScalar(0.92);
    this.object.add(
      this.master.object,
      this.particles.object,
      this.village.object,
      this.wolf.object
    );

    this.pairs = LURKING.map(({ x, y, size }, i) => {
      const mesh = new Mesh(new PlaneGeometry(1, 0.5), eyesMaterial());
      mesh.renderOrder = 60;
      this.object.add(mesh);

      return { mesh, x, y, size, open: 0, blinkAt: 6 + 3.1 * i, late: i };
    });

    this.follow(cues);
  }

  /** The next clip, with the wolves as the last one left them. */
  follow(cues) {
    this.cues = cues;
    this.t = 0;
    this.owed = 0;
  }

  release() {
    this.released = true;
    this.lingers = false;
  }

  /** Seconds since a moment of the clip; negative before it, or without it. */
  since(cue) {
    return cue in this.cues ? this.t - this.cues[cue] : -Infinity;
  }

  passed(cue, dt) {
    const since = this.since(cue);

    return since >= 0 && since < dt;
  }

  update(said, dt, palm, camera) {
    this.clock += dt;
    this.t = said === null ? this.t + dt : Math.max(said, 0);

    if (this.since('moon') >= 0) this.moon = true;

    if (this.since('sleep') >= 0) {
      this.asleep = true;
      this.lingers = false;
    }

    const over = this.released || this.asleep;

    // The moon: 1.6 s to turn, a bit more to heal
    const turn = over ? -dt / 2.2 : this.moon ? dt / 1.6 : 0;
    this.blood = clamp(this.blood + turn, 0, 1);
    this.palm ??= palm.clone();
    this.palm.lerp(palm, 1 - Math.exp(-dt / 0.1));

    this.light.setRGB(0, 0, 0);
    this.updateEyes(dt, camera);
    this.updateVillage(dt);
    this.updateWolf(dt);
    this.updateMaster(dt, camera);
    this.particles.update(dt);

    this.finished =
      this.released &&
      this.blood === 0 &&
      this.reign === 0 &&
      this.particles.alive === 0 &&
      this.pairs.every((pair) => pair.open < 0.01);
  }

  /** Those between the trees. */
  updateEyes(dt, camera) {
    const { clock } = this;
    const hungry = this.since('hunger') >= 0 ? 1 : 0;
    this.near += (hungry - this.near) * (1 - Math.exp(-dt / 0.9));
    const greedy = this.since('village') > 0.4 && !(this.since('bite') > 0.8);

    for (const pair of this.pairs) {
      const { mesh, late } = pair;
      const { uOpen, uGlow, uLook } = mesh.material.uniforms;

      if (this.since('eyes') > 0.24 * late) pair.awake = true;

      // Sent to sleep, they close one after the other
      if (this.asleep ? this.since('sleep') > 0.22 * late : this.released) {
        pair.awake = false;
      }

      if (clock > pair.blinkAt + 0.16)
        pair.blinkAt = clock + 2.5 + 4 * Math.random();
      const blink = clock > pair.blinkAt ? 0.08 : 1;
      // Hungry eyes narrow
      const goal = (pair.awake ? 1 : 0) * blink * (1 - 0.25 * this.near);
      pair.open +=
        (goal - pair.open) * (1 - Math.exp(-dt / (blink < 1 ? 0.03 : 0.09)));
      mesh.visible = pair.open > 0.01;

      if (!mesh.visible) continue;

      // A spot of the picture, behind him
      seen.set(pair.x * 2 - 1, 1 - pair.y * 2, 0.5).unproject(camera);
      seen.sub(camera.position).normalize();
      mesh.position.copy(camera.position).addScaledVector(seen, 4.2);
      const size = pair.size * 2.6 * (1 + 0.16 * this.near);
      mesh.position.y += 0.004 * Math.sin(1.3 * clock + late * 2);
      mesh.scale.setScalar(size);
      uOpen.value = pair.open;
      uGlow.value = 0.75 + 0.2 * Math.sin(2.1 * clock + late) + 0.4 * this.near;
      const toHand = pair.x < 0.3 ? 1 : -1;
      const lookX = greedy ? toHand : 0.7 * Math.sin(0.5 * clock + late * 1.7);
      uLook.value.x += (lookX - uLook.value.x) * (1 - Math.exp(-dt / 0.12));
    }
  }

  updateVillage(dt) {
    const { village, clock } = this;
    const since = this.since('village');
    const eaten = this.since('bite');

    const fading = this.released
      ? (this.gone = (this.gone ?? 0) + dt / 0.4)
      : 0;

    village.object.visible = since > 0 && eaten < 0.04 && fading < 1;

    if (!village.object.visible) return;
    village.object.position.copy(this.palm);
    village.object.position.y += 0.088 + 0.004 * Math.sin(1.6 * clock);
    village.object.scale.setScalar(
      Math.max(0.001, spring(since / 1.1) * (1 - fading))
    );
    village.object.rotation.y = 0.16 * Math.sin(0.7 * clock);

    const last = village.houses.length - 1;
    const { prey = Infinity, chosen = Infinity } = this.cues;
    let lit = 0;

    village.houses.forEach(({ house, light, halo }, i) => {
      const grown = spring((since - 0.18 - 0.11 * i) / 0.8);
      house.scale.setScalar(Math.max(0.001, grown));
      // All but the last go out, one after the other
      const out = prey + ((chosen - prey) * i) / (last - 1);
      let bright = ease(0.6 + 0.12 * i, 0.9 + 0.12 * i, since);

      if (i < last) bright *= 1 - ease(out, out + 0.12, this.t);
      else if (this.t > chosen) {
        // It knows
        bright *= 1.15 + 0.35 * Math.sin(31 * clock) * Math.sin(13 * clock);
      }

      light.color.setRGB(0.035, 0.03, 0.04);
      light.color.r += WARM[0] * bright;
      light.color.g += WARM[1] * bright;
      light.color.b += WARM[2] * bright;
      halo.material.color.setRGB(...WARM).multiplyScalar(0.42 * bright);
      lit += bright / village.houses.length;

      if (i < last && this.t >= out && this.t < out + dt) {
        house.getWorldPosition(spot);
        this.puff(spot, 5, 0.03, 0.02);
      }
    });

    village.firs.forEach((tree, i) =>
      tree.scale.setScalar(
        Math.max(0.001, spring((since - 0.3 - 0.07 * i) / 0.7))
      )
    );

    // Smoke from the chimneys
    this.owed += since > 0.9 && !(this.since('wolf') > 0) ? 9 * dt : 0;

    for (; this.owed >= 1; this.owed -= 1) {
      const { house } = village.houses[Math.floor(Math.random() * last)];
      house.getWorldPosition(spot);
      spot.y += 0.06;
      this.particles.emit(spot, {
        speed: [0.006, 0.03, 0],
        life: 1.3,
        size: 0.02,
        color: [0.05, 0.055, 0.06],
        cover: 0.25,
        drag: 0.3,
      });
    }

    this.light.r += 0.05 * lit;
    this.light.g += 0.026 * lit;
    this.light.b += 0.01 * lit;
    this.lightAt.copy(village.object.position);
    this.lightAt.y += 0.05;
  }

  puff(at, count, spread, size) {
    for (let i = 0; i < count; i++) {
      this.particles.emit(at, {
        speed: [0.1 * (Math.random() - 0.5), 0.05 + 0.07 * Math.random(), 0.03],
        life: 0.5 + 0.7 * Math.random(),
        size: size * (0.8 + Math.random()),
        color: SMOKE,
        cover: 0.55,
        spread,
      });
    }
  }

  updateWolf(dt) {
    const { wolf, clock } = this;
    const since = this.since('wolf');
    const bitten = this.since('bite');
    const until = -bitten;

    // It fades into the night once it has eaten
    const shown = this.released
      ? Math.max(0, (this.shown ?? 0) - dt / 0.5)
      : ease(0, 1, since) * (1 - ease(0.55, 1.15, bitten));

    this.shown = shown;

    // Slowly wide open, a little more right before it snaps shut
    const open =
      ease(0.45, 1.25, since) *
      (0.85 + 0.25 * ease(0.28, 0.08, until)) *
      (1 - clamp((bitten + 0.07) / 0.09, 0, 1));

    const eyes = ease(0.35, 0.65, since) * (1 - ease(0.5, 0.75, bitten));
    wolf.update(shown, open, eyes, clock);

    if (shown === 0) return;
    const shake = bitten > 0 ? Math.exp(-9 * bitten) : 0;
    wolf.object.position.copy(this.palm);
    wolf.object.position.x += 0.012 * shake * Math.sin(70 * clock);
    wolf.object.position.y +=
      0.275 - 0.045 * clamp((bitten + 0.07) / 0.09, 0, 1) + 0.06 * (shown - 1);
    wolf.object.position.z += 0.14;

    if (!this.released && since > 0 && bitten < 0) {
      this.smokeOwed =
        (this.smokeOwed ?? 0) + 45 * dt * (1 - 0.6 * ease(0.8, 1.2, since));

      for (; this.smokeOwed >= 1; this.smokeOwed -= 1) {
        spot.copy(this.palm);
        spot.x += 0.34 * (Math.random() - 0.5);
        spot.y += 0.04 + 0.2 * Math.random();
        this.puff(spot, 1, 0.02, 0.09);
      }
    }

    if (this.passed('bite', dt)) {
      spot.copy(this.palm);
      spot.y += 0.07;
      spot.z += 0.2;

      for (let i = 0; i < 70; i++) {
        const a = Math.random() * 2 * Math.PI;
        const fast = 0.1 + 0.5 * Math.random();
        const ember = i % 2 === 0;
        this.particles.emit(spot, {
          speed: [Math.cos(a) * fast, Math.sin(a) * fast * 0.7, 0.1],
          life: 0.4 + 0.8 * Math.random(),
          size: ember ? 0.014 + 0.02 * Math.random() : 0.07,
          color: ember ? (i % 4 ? EMBER : WARM) : SMOKE,
          cover: ember ? 0.2 : 0.6,
          drag: 3,
          lift: ember ? -0.35 : 0.05,
          spread: 0.03,
        });
      }
    }

    const cast = eyes * (0.6 + 0.4 * open) + 1.5 * shake;
    this.light.r += 0.12 * cast;
    this.light.g += 0.008 * cast;
    this.light.b += 0.005 * cast;
    this.lightAt.copy(wolf.object.position);
    this.lightAt.z += 0.1;
  }

  /** The one that has won, laughing over the trees. */
  updateMaster(dt, camera) {
    const { master, clock } = this;

    if (this.since('reign') >= 0) this.reigns = true;
    const step = this.reigns && !this.released ? dt / 1.3 : -dt / 0.6;
    this.reign = clamp((this.reign ?? 0) + step, 0, 1);

    const laugh =
      0.5 + 0.3 * Math.sin(1.4 * clock) + 0.08 * Math.sin(17 * clock);

    master.update(
      this.reign,
      this.reign * laugh,
      ease(0.4, 0.8, this.reign),
      clock
    );

    if (this.reign === 0) return;
    seen.set(0.745 * 2 - 1, 1 - 0.36 * 2, 0.5).unproject(camera);
    seen.sub(camera.position).normalize();
    master.object.position.copy(camera.position).addScaledVector(seen, 3.9);
    master.object.position.y += 0.01 * Math.sin(0.9 * clock);
  }

  dispose() {
    this.particles.dispose();
    this.dot.dispose();

    for (const { uniforms } of this.master.smoke) uniforms.uMap.value.dispose();

    for (const { uniforms } of this.wolf.smoke) uniforms.uMap.value.dispose();
    this.object.traverse((node) => {
      node.geometry?.dispose();
      node.material?.dispose();
    });
  }
}
