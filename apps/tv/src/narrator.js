import {
  AdditiveBlending,
  Box3,
  CanvasTexture,
  Color,
  Group,
  MeshBasicMaterial,
  Object3D,
  Quaternion,
  Sprite,
  SpriteMaterial,
  Vector3,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Bow } from './effects/bow.js';
import { Candles } from './effects/candles.js';
import { Crystal } from './effects/crystal.js';
import { Gun } from './effects/gun.js';
import { Lovers } from './effects/lovers.js';
import { Potion } from './effects/potion.js';
import { Reveal } from './effects/reveal.js';
import { Scales } from './effects/scales.js';
import { Shield } from './effects/shield.js';
import { Fireworks, HeartOfStars, Rooster } from './effects/skylights.js';
import { Village } from './effects/village.js';
import { Werewolves } from './effects/werewolves.js';
import { Idling, clamp, ease, improvise, pulse, sway } from './motion.js';
import { Lights } from './paint.js';
import { Sky, air } from './sky.js';

/** What he can conjure: acting files ask for them by name. */
const EFFECTS = {
  bow: Bow,
  candles: Candles,
  crystal: Crystal,
  fireworks: Fireworks,
  gun: Gun,
  heartOfStars: HeartOfStars,
  lovers: Lovers,
  potion: Potion,
  reveal: Reveal,
  rooster: Rooster,
  scales: Scales,
  shield: Shield,
  village: Village,
  werewolves: Werewolves,
};

const CANDLE = new Color(1, 1, 1);
const BLOOD = new Color(1, 0.22, 0.12);

/** The middle of his open hand, from his wrist, in its bone's axes. */
const PALM = new Vector3(0, 0.085, 0);

/** His right arm holding something up on his palm: nod, tilt and yaw. */
const PALM_UP = {
  upperarmR: [-6, 4, 0],
  forearmR: [14, -22, 0],
  handR: [22, -52, 0],
};

const X = new Vector3(1, 0, 0);
const UP = new Vector3(0, 1, 0);
const BACK = new Vector3(0, 0, -1);
const RADIANS = Math.PI / 180;

/** Face shapes that move both sides unless a side is named. */
const PAIRED = [
  'mouthPress',
  'mouthUpperUp',
  'mouthSmile',
  'mouthFrown',
  'cheekSquint',
  'eyeSquint',
  'eyeBlink',
  'eyeWide',
  'eyeLookUp',
  'browDown',
  'browOuterUp',
];

/** Per-material shading matched to narrator.blend's Cycles render. */
const PAINTED = {
  Wool: { gain: [0.84, 0.68, 0.68], wrap: 0.14, moon: 0.42 },
  Linen: { gain: [1.18, 1.15, 1.12], wrap: 0.12, moon: 0.22 },
  Skin: {
    gain: [0.96, 0.88, 0.82],
    wrap: 0.3,
    sss: 0.42,
    spec: 0.13,
    shininess: 20,
    moon: 0.2,
  },
  Hair: {
    gain: [0.98, 0.95, 0.92],
    wrap: 0.28,
    spec: 0.06,
    shininess: 16,
    moon: 0.4,
  },
  Eye: {
    gain: [1.32, 1.22, 1.12],
    wrap: 0.22,
    spec: 1.4,
    shininess: 140,
    moon: 0.12,
    alphaTest: 0.5,
    perPixel: true,
  },
  Teeth: {
    gain: [1.15, 1.12, 1.08],
    wrap: 0.15,
    spec: 0.35,
    shininess: 40,
    moon: 0,
  },
  Tongue: {
    gain: [1.1, 1.05, 1.05],
    wrap: 0.2,
    spec: 0.18,
    shininess: 24,
    moon: 0,
  },
  Braid: {
    gain: [1.12, 1.08, 1.02],
    wrap: 0.1,
    spec: 0.52,
    shininess: 28,
    metal: 0.4,
    moon: 0.25,
  },
  Brass: {
    gain: [1.18, 1.14, 1.04],
    wrap: 0.05,
    spec: 0.95,
    shininess: 44,
    metal: 0.9,
    moon: 0.28,
  },
  Iron: {
    gain: [0.65, 0.65, 0.7],
    wrap: 0.05,
    spec: 0.22,
    shininess: 32,
    metal: 0.45,
    moon: 0.25,
    flameGain: 0.08,
  },
  Leather: {
    gain: [1.25, 1.2, 1.15],
    wrap: 0.1,
    spec: 0.18,
    shininess: 20,
    moon: 0.18,
    flameGain: 0.15,
  },
  Wax: {
    gain: [1.35, 1.25, 1.1],
    wrap: 0.65,
    sss: 0.65,
    spec: 0.12,
    shininess: 16,
    moon: 0,
  },
};

// Scratch quaternions to avoid per-frame GC allocations
const qYaw = new Quaternion();
const qNod = new Quaternion();
const qTilt = new Quaternion();

function makeGlow() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255,225,165,0.95)');
  gradient.addColorStop(0.22, 'rgba(255,155,70,0.55)');
  gradient.addColorStop(0.55, 'rgba(255,110,35,0.18)');
  gradient.addColorStop(1, 'rgba(255,95,25,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);

  return new Sprite(
    new SpriteMaterial({
      map: new CanvasTexture(canvas),
      blending: AdditiveBlending,
      depthWrite: false,
      opacity: 0.65,
    })
  );
}

export class Narrator {
  /** @param {string} url the optimized model written by export_tv.py */
  static async load(url) {
    const { scene } = await new GLTFLoader().loadAsync(url);

    return new Narrator(scene);
  }

  constructor(scene) {
    this.object = new Group().add(scene);
    this.lights = new Lights();
    this.faces = [];
    this.bones = {};
    this.speech = null;
    this.beats = [];
    /** What he conjures for this clip, and all that is still in the air. */
    this.live = [];
    this.effects = [];
    this.sky = new Sky();
    this.cast = new Color();
    this.palm = new Vector3();
    this.idling = new Idling(Math.floor(Math.random() * 1e9));
    this.nextBlink = 1;
    this.dart = [0, 0];
    this.nextDart = 0;
    this.smooth = {};
    scene.updateMatrixWorld(true);

    // Cache painted materials by original material instance so shared materials (e.g. SkinFace + SkinBody) share one WebGL program & uniform set
    const paintedCache = new Map();

    scene.traverse((node) => {
      if (node.isBone) {
        const world = node.getWorldQuaternion(new Quaternion());
        this.bones[node.name] = {
          node,
          rest: node.quaternion.clone(),
          world,
          back: world.clone().invert(),
        };
      }

      if (!node.isMesh) return;
      // Bones move him out of the bounds computed at rest
      node.frustumCulled = false;
      const orig = node.material;
      const { name } = orig;

      if (node.morphTargetDictionary) {
        const entries = Object.entries(node.morphTargetDictionary);
        this.faces.push({ influences: node.morphTargetInfluences, entries });
      }

      if (name === 'Flame') {
        node.material = new MeshBasicMaterial({ name, color: '#fff6d8' });
      } else if (name === 'Glass') {
        // Frosted lantern panes warmed from inside by the candle
        node.material = new MeshBasicMaterial({
          name,
          color: '#ffb05c',
          transparent: true,
          opacity: 0.4,
          blending: AdditiveBlending,
          depthWrite: false,
        });
        this.glass = node.material;
      } else if (name in PAINTED) {
        if (!paintedCache.has(orig)) {
          paintedCache.set(orig, this.lights.paint(orig, PAINTED[name]));
        }

        node.material = paintedCache.get(orig);
      }

      if (name === 'Hair') delete node.geometry.morphAttributes.normal;
    });

    this.flameAnchor = new Object3D();
    this.glow = makeGlow();
    this.glow.scale.setScalar(0.62);
    this.flame = scene.getObjectByName('Flame');
    const spot = new Box3().setFromObject(this.flame).getCenter(new Vector3());
    const { lantern } = this.bones;

    for (const item of [this.flameAnchor, this.glow]) {
      item.position.copy(lantern.node.worldToLocal(spot.clone()));
      lantern.node.add(item);
    }
  }

  /**
   * Starts acting a clip. `update` is then given the time of its sound.
   * `roles` and `names` are those the game sent with it, for what he conjures.
   */
  speak(speech, acting, roles, names) {
    this.speech = speech;
    this.beats =
      acting?.beats ?? improvise(speech, Math.round(speech.duration * 1000));
    this.sky.follow(acting?.sky);
    this.conjure(acting?.effects ?? [], roles, names);
  }

  conjure(wanted, roles, names) {
    const before = this.live;

    this.live = wanted.map(({ name, cues: timing, lingers }) => {
      const cues = roles ? { ...timing, roles, names } : timing;
      const Effect = EFFECTS[name];

      // What a clip left there for the next one: the wolves, a potion...
      let effect = before.find((one) => one instanceof Effect && one.lingers);

      if (effect) effect.follow(cues);
      else {
        effect = new Effect(cues);
        this.effects.push(effect);
        this.object.add(effect.object);
      }

      if (lingers !== undefined) effect.lingers = lingers;
      else if ('wanted' in effect) effect.lingers = false;

      return effect;
    });

    for (const effect of before) {
      if (!this.live.includes(effect)) effect.release();
    }
  }

  /**
   * Draws once all that he may conjure, where nobody sees it. A TV needs up to
   * a quarter of a second to get a new effect ready: not in the middle of a clip.
   */
  rehearse(renderer, scene, camera) {
    // Kept, or their shaders would be thrown away
    this.understudies = Object.values(EFFECTS).map((Effect) => {
      const effect = new Effect({});

      effect.object.traverse((node) => {
        node.visible = true;
        node.frustumCulled = false;
      });

      return effect;
    });

    const stage = new Group();

    for (const { object } of this.understudies) stage.add(object);
    scene.add(stage);
    // On the screen itself: anywhere else, the shaders would be other ones
    renderer.setViewport(0, 0, 1, 1);
    renderer.render(scene, camera);
    scene.remove(stage);
  }

  /**
   * Whether the picture is taken by more than the scales of the vote, which he
   * holds away from the board of who votes for whom.
   */
  get isConjuring() {
    return this.effects.some((effect) => !(effect instanceof Scales));
  }

  hush() {
    this.speech = null;
    this.beats = [];
    this.sky.skip();

    this.live = this.live.filter((effect) => {
      if (!effect.lingers) effect.release();

      return effect.lingers;
    });
  }

  /** Back to an empty hand and a quiet night: what is in the air fades away. */
  settle() {
    for (const effect of this.live) effect.release();
    this.live = [];
    this.sky.rest();
  }

  /** Rotates a bone around the world's axes, in degrees. Zero allocations. */
  turn(name, nod, tilt, yaw) {
    const { node, rest, world, back } = this.bones[name];
    qYaw.setFromAxisAngle(UP, yaw * RADIANS);
    qNod.setFromAxisAngle(X, nod * RADIANS);
    qTilt.setFromAxisAngle(BACK, tilt * RADIANS);
    qYaw.multiply(qNod).multiply(qTilt);
    node.quaternion.copy(rest).multiply(back).multiply(qYaw).multiply(world);
  }

  /**
   * @param {number} t seconds since the page opened
   * @param {number} dt seconds since the last update
   * @param {number} said where the clip's sound is, in seconds
   * @param {import('three').Camera} camera
   */
  update(t, dt, said, camera) {
    const { speech } = this;
    const face = { mouthSmile: 0.1, eyeSquint: 0.22, browInnerUp: 0.12 };
    face.browOuterUpLeft = 0.1 + 0.1 * ease(0.2, 0.6, sway(0.11, 3, t));
    face.browOuterUpRight = 0.06;
    let stress = 0;

    if (speech) {
      speech.mouth(said, face);
      stress = speech.read(speech.stress, said);
      const pace = speech.read(speech.pace, said);
      face.browInnerUp += 0.55 * stress + 0.1 * pace;
      face.browOuterUpLeft += 0.45 * stress;
      face.browOuterUpRight += 0.3 * stress;
      face.eyeSquint += 0.1 * pace;
      face.cheekSquint = 0.08 * pace;
    }

    const goal = {
      lean: 0,
      gesture: 0,
      lantern: 0,
      lids: 0,
      palm: 0,
      flame: 0,
    };

    const head = [0, 0, 0];
    const gaze = [0, 0];
    const clock = speech ? said : t;

    for (const beat of speech ? this.beats : this.idling.at(t)) {
      const weight = pulse(
        beat.from,
        beat.to,
        beat.in ?? 0.4,
        beat.out ?? 0.5,
        clock
      );

      if (weight === 0) continue;

      for (const [name, value] of Object.entries(beat)) {
        if (name === 'gaze') {
          gaze[0] += value[0] * weight;
          gaze[1] += value[1] * weight;
        } else if (name === 'head') {
          head[0] += value[0] * weight;
          head[1] += value[1] * weight;
          head[2] += value[2] * weight;
        } else if (name in goal) goal[name] += value * weight;
        else if (
          name !== 'from' &&
          name !== 'to' &&
          name !== 'in' &&
          name !== 'out'
        ) {
          face[name] = (face[name] ?? 0) + value * weight;
        }
      }
    }

    // He holds up what is in his hand, between two clips too
    if (this.live.some((effect) => effect.holding)) goal.palm = 1;

    const glide = (name, value, seconds) => {
      const from = this.smooth[name] ?? value;
      const next = from + (value - from) * (1 - Math.exp(-dt / seconds));
      this.smooth[name] = next;

      return next;
    };

    if (t > this.nextDart) {
      this.dart[0] = (Math.random() - 0.5) * 4;
      this.dart[1] = (Math.random() - 0.5) * 2.5;
      this.nextDart = t + 0.5 + 1.2 * Math.random();
    }

    if (t > this.nextBlink + 0.3)
      this.nextBlink = t + 1.9 + 2.7 * Math.random();

    const blink = pulse(
      this.nextBlink + 0.07,
      this.nextBlink + 0.1,
      0.07,
      0.14,
      t
    );

    const lookX = glide('lookX', gaze[0] + this.dart[0], 0.04);
    const lookUp = glide('lookUp', gaze[1] + this.dart[1], 0.04);
    const lids = Math.max(glide('lids', goal.lids, 0.05), blink);
    face.eyeBlink = Math.max(lids, 0.1 + clamp(-lookUp / 60, 0, 0.3));
    face.eyeLookUp = clamp(lookUp / 28, 0, 1);

    for (let k = 0; k < PAIRED.length; k++) {
      const name = PAIRED[k];

      if (!(name in face)) continue;
      const v = face[name];
      face[`${name}Left`] = (face[`${name}Left`] ?? 0) + v;
      face[`${name}Right`] = (face[`${name}Right`] ?? 0) + v;
    }

    // Snap tiny decaying weights to exact 0.0 so the vertex shader skips inactive morph texelFetches!
    const morphAlpha = 1 - Math.exp(-dt / 0.018);

    for (let m = 0; m < this.faces.length; m++) {
      const { influences, entries } = this.faces[m];

      for (let e = 0; e < entries.length; e++) {
        const [name, i] = entries[e];
        const target = clamp(face[name] ?? 0, 0, 1.15);
        const before = influences[i];
        const next = before + (target - before) * morphAlpha;
        influences[i] = next < 0.008 ? 0 : next;
      }
    }

    const breath = Math.sin((2 * Math.PI * t) / 3.6);
    const accent = glide('accent', stress * (1 + 0.3 * sway(0.4, 2, t)), 0.05);
    const lean = glide('lean', goal.lean, 0.12);
    const gesture = glide('gesture', goal.gesture, 0.1);
    const raised = glide('lantern', goal.lantern, 0.15);
    const palm = glide('palm', goal.palm, 0.16);
    const flame = glide('flame', goal.flame, 0.12);
    const nod = glide('nod', head[0], 0.1);
    const tilt = glide('tilt', head[1], 0.1);
    const yaw = glide('yaw', head[2], 0.1);

    this.turn(
      'spine',
      0.5 * breath + 3 * lean + 0.5 * sway(0.09, 1, t),
      0.5 * sway(0.07, 2, t),
      sway(0.08, 3, t)
    );
    this.turn(
      'chest',
      -0.6 * breath + 3 * lean,
      0.4 * sway(0.06, 5, t),
      1.2 * sway(0.07, 8, t)
    );
    this.turn(
      'neck',
      1.5 * lean - 0.6 * breath + 0.8 * sway(0.17, 4, t) + 3.5 * accent,
      sway(0.13, 6, t) + 0.4 * tilt,
      0.45 * yaw + 1.2 * sway(0.11, 7, t)
    );
    this.turn(
      'head',
      nod + 4.5 * accent + 1.2 * sway(0.21, 9, t) - 1.5 * lean,
      0.6 * tilt + 1.8 * sway(0.15, 10, t),
      0.55 * yaw + 2.2 * sway(0.12, 12, t)
    );
    // Holding something up, he keeps that hand almost still
    const loose = 1 - 0.75 * palm;

    const arm = (name, ...turns) => {
      const up = PALM_UP[name];
      this.turn(name, ...turns.map((angle, i) => angle * loose + up[i] * palm));
    };

    arm(
      'upperarmR',
      -9 * gesture - 3 * accent + 1.2 * sway(0.13, 13, t),
      3 * gesture + sway(0.1, 14, t),
      -5 * gesture + 1.5 * sway(0.12, 15, t)
    );
    arm(
      'forearmR',
      -9 * gesture - 7 * accent + 2 * sway(0.16, 16, t),
      2 * sway(0.2, 17, t),
      -9 * gesture + 3 * sway(0.14, 18, t)
    );
    arm(
      'handR',
      7 * gesture - 9 * accent + 3 * sway(0.22, 19, t),
      8 * gesture + 4 * sway(0.19, 20, t),
      -6 * gesture + 3 * sway(0.17, 21, t)
    );

    const shoulder = sway(0.1, 22, t) - 5 * raised;
    const elbow = sway(0.13, 23, t) - 7 * raised;
    this.turn('upperarmL', shoulder, 0, 0.8 * sway(0.09, 24, t));
    this.turn('forearmL', elbow, 0, 0);
    this.turn('handL', 12 * raised - 0.6 * (shoulder + elbow), 0, 0);
    // The lantern hangs from the hand: it stays upright and swings
    this.turn(
      'lantern',
      2.6 * Math.sin(2 * Math.PI * 0.62 * t) * (0.6 + 0.4 * sway(0.07, 3, t)) -
        0.35 * (shoulder + elbow) -
        2.7 * raised,
      2.2 * Math.sin(2 * Math.PI * 0.57 * t + 1),
      3 * sway(0.1, 2, t)
    );
    this.turn('eyeL', -lookUp, 0, lookX);
    this.turn('eyeR', -lookUp, 0, lookX);

    const flicker =
      (1 + 0.1 * sway(2.3, 3, t) + 0.07 * sway(5.1, 8, t)) *
      clamp(1 + flame, 0, 2) *
      // Nobody needs a lantern by day
      (1 - ease(0.3, 0.62, air.sun.value));

    this.sky.update(speech ? said : 0, dt);
    this.updateEffects(speech ? said : null, dt, camera);
    const blood = air.blood.value;
    this.lights.tint(blood, air.sun.value);
    this.lights.update(camera, this.flameAnchor, flicker);
    this.glow.material.opacity = 0.6 * flicker;
    this.flame.visible = flicker > 0.05;
    this.glass.opacity = 0.08 + 0.32 * Math.min(1, flicker);
    this.glow.material.color.copy(CANDLE).lerp(BLOOD, blood);
  }

  updateEffects(said, dt, camera) {
    this.palm.copy(PALM);
    this.bones.handR.node.updateWorldMatrix(true, false);
    this.bones.handR.node.localToWorld(this.palm);
    air.blood.value = 0;
    this.cast.setRGB(0, 0, 0);
    let from = this.palm;

    for (const effect of this.effects) {
      effect.update(
        this.live.includes(effect) ? said : null,
        dt,
        this.palm,
        camera
      );
      air.blood.value = Math.max(air.blood.value, effect.blood ?? 0);

      if (effect.light.r > this.cast.r) from = effect.lightAt;
      this.cast.add(effect.light);

      if (!effect.finished) continue;
      effect.object.removeFromParent();
      effect.dispose();
    }

    this.effects = this.effects.filter((effect) => !effect.finished);
    this.lights.cast(this.cast, from, camera);
  }
}
