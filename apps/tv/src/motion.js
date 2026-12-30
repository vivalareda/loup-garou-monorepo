/** The curves behind the narrator's movements. Times are in seconds. */

export const clamp = (x, low, high) => Math.min(high, Math.max(low, x));

/** Makes something the first time it is asked for, and keeps it. */
export function once(make) {
  let made;

  return () => (made ??= make());
}

export function ease(start, end, x) {
  const t = clamp((x - start) / (end - start), 0, 1);

  return t * t * (3 - 2 * t);
}

/** 0, up to 1 between `from` and `to`, and back to 0. */
export function pulse(from, to, fadeIn, fadeOut, t) {
  return Math.min(ease(from - fadeIn, from, t), 1 - ease(to, to + fadeOut, t));
}

/** Slow motion between about -1 and 1 that never quite repeats. */
export function sway(hz, seed, t) {
  let sum = 0;

  for (const m of [1, 1.7, 2.9]) {
    sum += Math.sin(2 * Math.PI * hz * m * t + seed * 7.3 * m + m) / m;
  }

  return sum / 2.1;
}

/** The same numbers for the same seed, so a clip always plays the same. */
export function randomFrom(seed) {
  let state = seed;

  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function average(values, seconds, step) {
  const reach = Math.max(1, Math.round(seconds / step / 2));

  return values.map((_, i) => {
    const near = values.slice(Math.max(0, i - reach), i + reach + 1);

    return near.reduce((sum, x) => sum + x, 0) / near.length;
  });
}

const VOWELS = new Set(['aa', 'E', 'I', 'O', 'U']);

/** How far each mouth shape goes at full strength. */
const REACH = {
  PP: 1,
  FF: 1,
  SS: 0.75,
  CH: 1,
  DD: 0.6,
  nn: 0.6,
  kk: 0.45,
  RR: 0.4,
  aa: 1,
  E: 0.95,
  I: 0.95,
  O: 1.1,
  U: 1.15,
};

const ENV_STEP = 0.04;

/** One clip's lip sync (see lipsync.py), ready to be read at any time. */
export class Speech {
  constructor({ duration, cues, env }) {
    this.duration = duration;
    this.cues = cues;
    this.loudness = average(env, 0.09, ENV_STEP);
    this.pace = average(env, 0.55, ENV_STEP);
    const quick = average(env, 0.12, ENV_STEP);
    this.stress = average(
      quick.map((x, i) => Math.max(0, x - this.pace[i])),
      0.12,
      ENV_STEP
    );
  }

  read(curve, t) {
    const at = t / ENV_STEP;
    const i = Math.floor(at);
    const a = curve[i] ?? 0;

    return a + ((curve[i + 1] ?? 0) - a) * (at - i);
  }

  /** Writes the mouth's shapes at `t` into `face`. */
  mouth(t, face) {
    const m = Object.fromEntries(Object.keys(REACH).map((v) => [v, 0]));

    for (const { t: said, end, v, w } of this.cues) {
      if (said - 0.12 > t) break;

      if (end + 0.1 < t || !(v in REACH)) continue;
      const vowel = VOWELS.has(v);

      // Each shape is reached just before its sound is heard
      const opening = Math.min(
        ease(said - (vowel ? 0.095 : 0.08), said - 0.005, t),
        1 - ease(end - 0.03, end + (vowel ? 0.07 : 0.035), t)
      );

      m[v] = Math.max(m[v], REACH[v] * (vowel ? w : 1) * opening);
    }

    // Lips that must touch (p, b, m, f, v) win over the vowels around them
    const closed = Math.max(m.PP, 0.85 * m.FF);
    const consonant = Math.max(m.SS, m.CH, m.DD, m.nn);

    for (const v of VOWELS) {
      m[v] *= (1 - 0.96 * closed) * (1 - 0.35 * consonant);
    }

    for (const v of ['SS', 'DD', 'nn', 'kk', 'RR']) m[v] *= 1 - 0.9 * closed;

    const total = Object.values(m).reduce((sum, x) => sum + x, 0);
    const share = 1 / Math.max(1, total / 1.12);

    for (const v of Object.keys(m)) face[`viseme_${v}`] = m[v] * share;

    const jaw = 0.3 * m.aa + 0.16 * m.O + 0.13 * m.E + 0.05 * m.I;
    face.jawOpen = jaw * share * (0.55 + 0.55 * this.read(this.loudness, t));
    face.mouthPucker = 0.3 * m.U + 0.12 * m.CH;
    face.mouthPress = 0.35 * m.PP;
    face.mouthUpperUp =
      share * (0.26 * m.aa + 0.3 * m.E + 0.22 * m.I + 0.25 * m.SS);
  }

  /** The moments a new phrase starts, after a pause. */
  phrases() {
    const starts = [];
    let last = -1;

    for (const { t, end } of this.cues) {
      if (t - last > 0.3) starts.push({ from: t, to: end });
      starts.at(-1).to = end;
      last = end;
    }

    return starts;
  }
}

/**
 * Something to do for a clip nobody wrote acting for: a gesture, a look or
 * a lean on every phrase. Same format as the clips' acting files.
 */
export function improvise(speech, seed) {
  const random = randomFrom(seed);
  let side = random() < 0.5 ? -1 : 1;

  return speech.phrases().map(({ from, to }) => {
    side = -side;
    const turn = side * (4 + 9 * random());

    const beat = {
      from,
      to,
      head: [6 * random() - 3, 7 * random() - 3.5, turn],
    };

    const kind = random();

    if (kind < 0.45) beat.gesture = 0.5 + 0.6 * random();
    else if (kind < 0.7) Object.assign(beat, { lean: 0.8, browDown: 0.35 });
    else beat.lantern = 0.5 + 0.5 * random();

    if (random() < 0.4) beat.gaze = [turn, 2 - 4 * random()];

    return beat;
  });
}

/** While nobody speaks: he watches the forest and lifts his lantern. */
export class Idling {
  constructor(seed) {
    this.random = randomFrom(seed);
    this.beats = [];
    this.next = 1.5;
  }

  at(t) {
    if (t > this.next) {
      const { random } = this;
      const to = t + 0.7 + 1.4 + 2.6 * random();
      const turn = (random() < 0.5 ? -1 : 1) * (8 + 18 * random());

      const beat = {
        from: t + 0.7,
        to,
        in: 0.7,
        out: 0.9,
        gaze: [turn * 0.8, 6 * random() - 3],
        head: [4 * random() - 2, 5 * random() - 2.5, turn],
      };

      if (random() < 0.35) beat.lantern = 0.9;

      if (random() < 0.25) beat.browInnerUp = 0.4;
      this.beats = [...this.beats.filter((b) => b.to + 1 > t), beat];
      this.next = to + 1.2 + 3.5 * random();
    }

    return this.beats;
  }
}
