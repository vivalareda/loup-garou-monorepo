import {
  AdditiveBlending,
  Color,
  Group,
  Sprite,
  SpriteMaterial,
  Vector3,
} from 'three';
import { clamp } from '../motion.js';
import { Particles, softDot } from './particles.js';

const ray = new Vector3();

/** Grows a little too much, then settles. */
export function spring(x) {
  const k = clamp(x, 0, 1);

  return k === 0 ? 0 : 1 - Math.cos(k * 7.5) * (1 - k) ** 2;
}

/**
 * Something he conjures. It appears at the clip's `show` cue and goes at
 * `away`, or when the clip ends unless its acting file says that it `lingers`:
 * it then waits for the next clip, which may ask for it again.
 *
 * `cues` are moments of the clip, in seconds. All are optional.
 */
export class Effect {
  /** Whether he keeps his palm up while it lingers. */
  static held = true;
  /** Seconds to appear and to go. */
  static pace = [0.75, 0.5];

  constructor(cues, dots = 200) {
    this.object = new Group();
    this.light = new Color(0, 0, 0);
    this.lightAt = new Vector3();
    this.palm = null;
    this.clock = 0;
    this.shown = 0;
    this.wanted = false;
    this.lingers = false;
    this.finished = false;
    this.done = {};
    this.owed = {};
    this.dot = softDot();
    this.sparks = new Particles(dots);
    this.object.add(this.sparks.object);
    this.follow(cues);
  }

  /** The next clip, with everything as the last one left it. */
  follow(cues) {
    this.cues = cues;
    this.t = 0;
    this.before = -1;
    this.started = false;
  }

  release() {
    this.released = true;
    this.lingers = false;
  }

  get holding() {
    return this.constructor.held && this.wanted;
  }

  /** Seconds since a moment of this clip; negative before it, or without it. */
  since(cue) {
    return cue in this.cues ? this.t - this.cues[cue] : -Infinity;
  }

  /** Whether a moment of this clip is right now. */
  now(cue) {
    return this.at(this.cues[cue] ?? Infinity);
  }

  at(moment) {
    return !this.released && this.before < moment && this.t >= moment;
  }

  /** From 0 to 1 over some seconds after a cue, and still 1 in later clips. */
  ramp(cue, seconds, dt) {
    const done = this.done[cue] ?? 0;

    if (done === 0 && !(this.since(cue) >= 0)) return 0;

    return (this.done[cue] = Math.min(1, done + dt / seconds));
  }

  /** How many of something to make for `rate` a second, at any frame rate. */
  due(name, rate, dt) {
    const owed = (this.owed[name] ?? 0) + rate * dt;
    this.owed[name] = owed % 1;

    return Math.floor(owed);
  }

  glow(color, size) {
    const sprite = new Sprite(
      new SpriteMaterial({
        map: this.dot,
        color,
        blending: AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );

    sprite.scale.setScalar(size);
    sprite.renderOrder = 60;

    return sprite;
  }

  shine(r, g, b, at) {
    this.light.setRGB(r, g, b).multiplyScalar(this.shown);
    this.lightAt.copy(at);
  }

  /** Puts something behind him, at a spot of the picture from its top left. */
  hang(into, x, y, camera, far = 4.2) {
    ray.set(x * 2 - 1, 1 - y * 2, 0.5).unproject(camera);
    ray.sub(camera.position).normalize();

    return into.copy(camera.position).addScaledVector(ray, far);
  }

  update(said, dt, palm, camera) {
    this.clock += dt;
    this.before = this.started ? this.t : -1;
    this.started = true;
    this.t = said === null ? this.t + dt : Math.max(said, 0);
    this.palm ??= palm.clone();
    this.palm.lerp(palm, 1 - Math.exp(-dt / 0.1));

    if (this.since('show') >= 0) this.wanted = true;

    if (this.released || this.since('away') >= 0) this.wanted = false;
    const [come, go] = this.constructor.pace;
    const step = this.wanted ? dt / come : -dt / go;
    this.shown = clamp(this.shown + step, 0, 1);
    this.light.setRGB(0, 0, 0);
    this.animate(dt, camera);
    this.sparks.update(dt);
    this.finished =
      this.released && this.shown === 0 && this.sparks.alive === 0;
  }

  dispose() {
    this.dot.dispose();
    this.sparks.dispose();
    this.object.traverse(({ geometry, material }) => {
      geometry?.dispose();
      material?.uniforms?.uMap?.value.dispose();
      material?.dispose();
    });
  }
}
