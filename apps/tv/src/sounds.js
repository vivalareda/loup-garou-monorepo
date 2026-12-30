/** Seconds to fade out when his clip is over or cut short. */
const FADE = 0.5;

/**
 * Sound effects over the narrator's voice. An acting file asks for them:
 * `"sounds": [{ "name", "at", "volume" }]`.
 */
export class Sounds {
  constructor() {
    this.context = new AudioContext({ latencyHint: 'playback' });
    /** @type {Map<string, Promise<AudioBuffer>>} */
    this.loaded = new Map();
    this.playing = [];
  }

  load(name) {
    if (!this.loaded.has(name)) {
      const read = async () => {
        const response = await fetch(`./sounds/${name}.mp3`);

        if (!response.ok) throw new Error(`No sound called ${name}`);

        return this.context.decodeAudioData(await response.arrayBuffer());
      };

      this.loaded.set(name, read());
    }

    return this.loaded.get(name);
  }

  /** Gets the sounds of a clip ready. He speaks without those that fail. */
  async ready(plan = []) {
    if (plan.length === 0) return [];
    // Browsers may keep it asleep until somebody touches the page
    this.context.resume().catch(console.error);

    const sounds = await Promise.all(
      plan.map(async ({ name, at, volume = 1 }) => {
        try {
          return { buffer: await this.load(name), at, volume };
        } catch (error) {
          console.error(`Could not load the sound ${name}:`, error);

          return null;
        }
      })
    );

    return sounds.filter(Boolean);
  }

  /**
   * @param {{ buffer: AudioBuffer, at: number, volume: number }[]} sounds
   * @param {number} said where the voice is, in seconds
   */
  play(sounds, said) {
    const { context } = this;

    for (const { buffer, at, volume } of sounds) {
      const source = new AudioBufferSourceNode(context, { buffer });
      const gain = new GainNode(context, { gain: volume });
      source.connect(gain).connect(context.destination);
      source.start(context.currentTime + Math.max(0, at - said));
      this.playing.push({ source, gain });
    }
  }

  hush() {
    const now = this.context.currentTime;

    for (const { source, gain } of this.playing) {
      gain.gain.setTargetAtTime(0, now, FADE / 4);
      source.stop(now + FADE);
    }

    this.playing = [];
  }
}
