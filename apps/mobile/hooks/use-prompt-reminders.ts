import { ImpactFeedbackStyle, impactAsync } from 'expo-haptics';
import { useEffect } from 'react';
import { callToPrompt } from '@/hooks/prompt-reminders';
import {
  isBuzzOnTurn,
  isNightWaitingFor,
  useGameStore,
} from '@/hooks/use-game-store';
import { useModalStore } from '@/hooks/use-modal-store';
import { usePlayerStore } from '@/hooks/use-player-store';

const TAPS_PER_BUZZ = 3;
const TAP_GAP_MS = 150;

/** A few strong taps in a row: one alone is easy to miss on a table. */
export function buzz() {
  for (let tap = 0; tap < TAPS_PER_BUZZ; tap += 1) {
    setTimeout(() => {
      impactAsync(ImpactFeedbackStyle.Heavy).catch((error) => {
        console.error('Failed to vibrate for a turn reminder', error);
      });
    }, tap * TAP_GAP_MS);
  }
}

/**
 * Vibrates the phone as a prompt opens, unless the room's creator turned that
 * off, then on the reminder schedule (prompt-reminders.ts) while it waits on this player. The store hands out a new modalState for
 * every prompt, so each one restarts the schedule from the beginning. The end
 * of the day, which waits for everyone, only buzzes as it comes.
 */
export function usePromptReminders() {
  const modalState = useModalStore((state) => state.modalState);

  useEffect(() => {
    // PromptPresenter just closed it: it was not for this player
    if (useModalStore.getState().modalState !== modalState) {
      return;
    }

    // Read here and not watched: other changes to the lobby must not buzz
    return callToPrompt(
      modalState,
      isBuzzOnTurn(useGameStore.getState()),
      buzz
    );
  }, [modalState]);

  const ownName = usePlayerStore((state) => state.player?.name);

  const isNightWaiting = useGameStore((state) =>
    isNightWaitingFor(state, ownName)
  );

  // Once, and never again: the village takes all the time it wants to talk
  useEffect(() => {
    if (isNightWaiting && isBuzzOnTurn(useGameStore.getState())) {
      buzz();
    }
  }, [isNightWaiting]);
}
