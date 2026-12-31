import { describe, expect, it } from 'vitest';

import { GameSimulator } from '@/simulation/game-simulator';
import {
  assertCompleted,
  assertDeathAudioInvariants,
  assertClipsExist,
} from '@/simulation/audio-validators';

/** Deterministic 32-bit PRNG so the random-games suite is reproducible. */
function mulberry32(seed: number) {
  let state = seed >>> 0;

  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

const GAMES = 40;

/** Enough of them that the village often condemns its idiot. */
const IDIOT_SEEDS = Array.from({ length: 40 }, (_, index) => 2000 + index);

/**
 * Broad, reproducible coverage: runs many random games (half with a forced
 * hunter, lovers random / random-with-hunter) and asserts the audio
 * invariants hold for every one. A failure is a real, reproducible bug —
 * print the seed + role/lover layout to reproduce.
 */
describe('random game audio invariants', () => {
  it.each(
    Array.from({ length: GAMES }, (_, i) => {
      const withHunter = i % 2 === 0;

      const lovers =
        i % 3 === 0 ? ('random-with-hunter' as const) : ('random' as const);

      return {
        seed: 1000 + i,
        forceHunter: withHunter ? 'Player2' : null,
        lovers,
      };
    })
  )(
    'game $seed (forceHunter=$forceHunter, lovers=$lovers) satisfies the audio invariants',
    async ({ seed, forceHunter, lovers }) => {
      // The assert* helpers assert through expect
      expect.hasAssertions();

      const sim = new GameSimulator({
        flush,
        rng: mulberry32(seed),
        forceHunterName: forceHunter,
        lovers,
      });

      await sim.run();

      // On a failure, surface the reproducible layout before the assertion
      // message so the role/lover/death sequence is visible in CI output.
      if (sim.error) {
        const layout = sim.aliveSids();
        console.error('FAILED seed', seed, 'error', sim.error, 'alive', layout);
      }

      assertCompleted(sim);
      assertDeathAudioInvariants(sim);
      assertClipsExist(sim);
    }
  );
});

describe('random games with the village idiot', () => {
  it('all end, and pardon them at most once each', async () => {
    let pardons = 0;

    for (const seed of IDIOT_SEEDS) {
      const sim = new GameSimulator({
        flush,
        rng: mulberry32(seed),
        playerCount: 8 + (seed % 5),
        optionalRoles: ['VILLAGE_IDIOT'],
      });

      await sim.run();
      assertCompleted(sim);
      assertDeathAudioInvariants(sim);
      assertClipsExist(sim);

      const pardonClips = sim.audioLog.filter(
        (clip) => clip === 'day/idiot-is-pardoned'
      ).length;

      expect(pardonClips, `seed ${seed}`).toBeLessThan(2);
      pardons += pardonClips;
    }

    expect(pardons).toBeGreaterThan(5);
  });
});
