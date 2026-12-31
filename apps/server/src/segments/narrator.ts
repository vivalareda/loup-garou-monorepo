import type { Role } from '@repo/types';

/**
 * Plays one narration clip and resolves when it has finished. The segment
 * loop awaits each clip, so a narrator's timing paces the game.
 *
 * `clip` is an asset path without extension, e.g. `werewolves/wake-up`.
 * `roles` are the cards to show with it, for the clips that show any.
 */
export type Narrator = {
  play(clip: string, roles?: readonly Role[]): Promise<void>;
};

/** Plays nothing; the default so tests and simulations never touch audio. */
export const silentNarrator: Narrator = {
  play: () => Promise.resolve(),
};
