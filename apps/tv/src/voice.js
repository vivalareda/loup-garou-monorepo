import { Speech } from './motion.js';
import { Sounds } from './sounds.js';

export async function readJson(url) {
  const response = await fetch(url);

  if (!response.ok) throw new Error(`${url}: ${response.status}`);

  return response.json();
}

/** Plays the clips, with the narrator acting them. */
export class Voice {
  /** @param {import('./narrator.js').Narrator} narrator */
  constructor(narrator) {
    this.narrator = narrator;
    this.sounds = new Sounds();
    /** Seconds the lips wait for the sound: TVs and sound bars lag. */
    this.delay = Number(localStorage.getItem('delay') ?? 0);
    this.playing = null;
    this.step = -1;
    this.stepAt = 0;
  }

  /**
   * Resolves once the clip was heard, was cut short or failed to play. Some
   * clips are about `roles`, which he shows, and the `names` of who had them.
   */
  async say(clip, roles, names) {
    this.stop();
    const turn = {};
    this.playing = turn;

    try {
      const [lips, sound, acting] = await Promise.all([
        // Without its lip sync, a clip is still worth hearing
        readJson(`./lipsync/${clip}.json`).catch(console.error),
        fetch(`./audio/${clip}.mp3`),
        // Without one, he improvises
        readJson(`./acting/${clip}.json`).catch(console.error),
      ]);

      if (!sound.ok) throw new Error(`No recording of ${clip}`);
      const url = URL.createObjectURL(await sound.blob());

      try {
        const effects = await this.sounds.ready(acting?.sounds);

        if (this.playing !== turn) return;
        await this.playToEnd(turn, new Audio(url), effects, () => {
          if (lips) this.narrator.speak(new Speech(lips), acting, roles, names);
        });
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch (error) {
      console.error(`Could not say ${clip}:`, error);
    } finally {
      if (this.playing === turn) this.stop();
    }
  }

  playToEnd(turn, audio, effects, act) {
    return new Promise((resolve, reject) => {
      Object.assign(turn, { audio, resolve });
      audio.addEventListener('ended', resolve);
      audio.addEventListener('error', () => reject(audio.error));
      audio.addEventListener(
        'playing',
        () => {
          if (this.playing === turn) {
            this.sounds.play(effects, audio.currentTime);
          }
        },
        { once: true }
      );

      act();
      audio.play().catch(reject);
    });
  }

  stop() {
    const turn = this.playing;
    this.playing = null;
    turn?.audio?.pause();
    turn?.resolve?.();
    this.sounds.hush();
    this.narrator.hush();
  }

  /**
   * Where the sound is, for the lips. `currentTime` only moves in steps on
   * some TVs, which would make them stutter: count from the last step.
   */
  time(now) {
    const audio = this.playing?.audio;

    if (!audio) return 0;

    if (audio.currentTime !== this.step) {
      this.step = audio.currentTime;
      this.stepAt = now;
    }

    const since = audio.paused ? 0 : Math.min(0.3, now - this.stepAt);

    return this.step + since - this.delay;
  }

  /** Makes the lips move later (or earlier), and remembers it. */
  shiftLips(seconds) {
    this.delay = Math.round((this.delay + seconds) * 100) / 100;
    localStorage.setItem('delay', this.delay);
  }
}
