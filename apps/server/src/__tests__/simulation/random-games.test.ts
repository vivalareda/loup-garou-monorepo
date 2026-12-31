import { OPTIONAL_ROLES } from '@repo/types';
import type { Role } from '@repo/types';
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

const GAMES = 80;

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
        // The second half deals a scapegoat, who takes at least 7 players
        ...(i < GAMES / 2
          ? { playerCount: 6, optionalRoles: [] satisfies Role[] }
          : { playerCount: 8, optionalRoles: ['SCAPEGOAT'] satisfies Role[] }),
      };
    })
  )(
    'game $seed (forceHunter=$forceHunter, lovers=$lovers) satisfies the audio invariants',
    async ({ seed, forceHunter, lovers, playerCount, optionalRoles }) => {
      // The assert* helpers assert through expect
      expect.hasAssertions();

      const sim = new GameSimulator({
        flush,
        rng: mulberry32(seed),
        forceHunterName: forceHunter,
        playerCount,
        optionalRoles,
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

  it('holds with the Ancien, whose fall takes the last shot away', async () => {
    const falls: boolean[] = [];

    for (let seed = 2000; seed < 2000 + GAMES; seed++) {
      const sim = new GameSimulator({
        flush,
        rng: mulberry32(seed),
        playerCount: 9,
        optionalRoles: ['ELDER'],
      });

      await sim.run();
      assertCompleted(sim);
      assertDeathAudioInvariants(sim);
      assertClipsExist(sim);
      falls.push(sim.game.arePowersLost());
    }

    // Both kinds of games were played
    expect(new Set(falls).size).toBe(2);
  });

  it.each(Array.from({ length: GAMES }, (_, i) => 2000 + i))(
    'game %i with a guard satisfies the audio invariants',
    async (seed) => {
      // The assert* helpers assert through expect
      expect.hasAssertions();

      const sim = new GameSimulator({
        flush,
        rng: mulberry32(seed),
        playerCount: 7 + (seed % 4),
        optionalRoles: ['GUARD'],
      });

      await sim.run();
      assertCompleted(sim);
      assertDeathAudioInvariants(sim);
      assertClipsExist(sim);
      expect(sim.audioLog).toContain('guard/wakes-up');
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

  it('holds with every optional role at once', async () => {
    const heard = new Set<string>();

    for (let seed = 3000; seed < 3000 + 2 * GAMES; seed++) {
      const sim = new GameSimulator({
        flush,
        rng: mulberry32(seed),
        playerCount: 11 + (seed % 6),
        optionalRoles: OPTIONAL_ROLES.map(({ role }) => role),
      });

      await sim.run();
      assertCompleted(sim);
      assertDeathAudioInvariants(sim);
      assertClipsExist(sim);

      for (const clip of sim.audioLog) {
        heard.add(clip);
      }
    }

    // Each role had its moment
    expect([...heard]).toEqual(
      expect.arrayContaining([
        'elder/powers-are-lost',
        'guard/wakes-up',
        'day/scapegoat-pays',
        'day/only-the-chosen-vote',
        'day/idiot-is-pardoned',
      ])
    );
  });
});
