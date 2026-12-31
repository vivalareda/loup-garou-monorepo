import { expect } from 'vitest';
import { findMissingClips } from '@/server/clip-files';
import type { GameSimulator } from '@/simulation/game-simulator';

/**
 * Audio files that play as part of a lover grief / lover-death cascade,
 * gathered from `audio-manager.ts` and `special-scenarios.ts`. When a lover
 * dies (night kill, poison, or day vote), at least one of these must appear
 * in the recorded audio log. The hunter-is-lover combo cues belong to BOTH
 * sets because that branch plays both the hunter-pick and the lover-grief
 * audio.
 */
export const LOVER_CUES = [
  'dawn/victim-had-a-lover',
  'day/victim-had-a-lover',
  'day/grieving-lover-is-hunter',
  'dawn/grieving-lover-is-hunter',
  'dawn/hunter-and-lover-died',
  'dawn/hunter-shot-a-lover',
] as const;

/**
 * Audio files that play when a hunter dies and is asked for a revenge pick
 * (night kill, poison, or day vote), plus the hunter-is-lover combo cues.
 */
export const HUNTER_CUES = [
  'dawn/hunter-takes-last-shot',
  'day/hunter-takes-last-shot',
  'day/grieving-lover-is-hunter',
  'dawn/grieving-lover-is-hunter',
  'dawn/hunter-and-lover-died',
  'dawn/hunter-shot-a-lover',
] as const;

export const WINNER_CUES = [
  'end/villagers-won',
  'end/werewolves-won',
  'end/lovers-won',
] as const;

function intersects(log: string[], cues: readonly string[]) {
  return cues.some((cue) => log.includes(cue));
}

/**
 * The game reached a real terminal state: a winner is set, no error was
 * thrown, and the winner audio played.
 */
export function assertCompleted(sim: GameSimulator) {
  expect(sim.error).toBeNull();
  expect(sim.winner).not.toBeNull();
  expect(intersects(sim.audioLog, WINNER_CUES)).toBe(true);
}

/**
 * Death-audio invariants:
 *  - if any dead player was a lover, a lover-grief cue played;
 *  - if any dead player was a hunter, a hunter-pick cue played, unless the
 *    villagers lost their powers;
 *  - if `hunter:pick-required` was emitted, a hunter cue played (the emit
 *    is the strongest signal — the game actually asked for a revenge pick).
 */
export function assertDeathAudioInvariants(sim: GameSimulator) {
  const loverDied = sim.deathLog.some((sid) => sim.isLover(sid));

  if (loverDied) {
    expect(intersects(sim.audioLog, LOVER_CUES)).toBe(true);
  }

  const hunterDied = sim.deathLog.some((sid) => sim.roleOf(sid) === 'HUNTER');

  if (hunterDied && !sim.game.arePowersLost()) {
    expect(intersects(sim.audioLog, HUNTER_CUES)).toBe(true);
  }

  if (sim.io.emitted('hunter:pick-required')) {
    expect(intersects(sim.audioLog, HUNTER_CUES)).toBe(true);
  }
}

/** Every clip the game asked for exists: a missing one is silence. */
export function assertClipsExist(sim: GameSimulator) {
  expect(findMissingClips([...new Set(sim.audioLog)])).toEqual([]);
}
