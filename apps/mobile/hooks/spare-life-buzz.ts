import { useGameStore } from '@/hooks/use-game-store';

/**
 * Calls `buzz` when the Ancien learns that their spare life is gone, live or
 * as they reconnect, but not again when they relaunch the app: by then the
 * snapshot has said so before any game screen is up. Returns what stops it.
 */
export function buzzOnSpareLifeLost(buzz: () => void): () => void {
  return useGameStore.subscribe((state, previous) => {
    if (state.isSpareLifeLost && !previous.isSpareLifeLost) {
      buzz();
    }
  });
}
