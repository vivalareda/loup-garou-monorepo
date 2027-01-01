import type { Role, VoteBoard } from '@repo/types';

/** The card of a dead player, and whose it was. */
export type DeadCard = { role: Role; name: string };

/**
 * Plays one narration clip and resolves when it has finished. The segment
 * loop awaits each clip, so a narrator's timing paces the game.
 *
 * `clip` is an asset path without extension, e.g. `werewolves/wake-up`.
 * `cards` are those to show with it, for the clips that show any.
 */
export type Narrator = {
  play(clip: string, cards?: readonly DeadCard[]): Promise<void>;
  /** Shows the day vote, or nothing for null. Absent without a screen. */
  showVotes?(board: VoteBoard | null): void;
};

/** Plays nothing; the default so tests and simulations never touch audio. */
export const silentNarrator: Narrator = {
  play: () => Promise.resolve(),
};
