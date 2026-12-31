import { ImpactFeedbackStyle, impactAsync } from 'expo-haptics';
import { useEffect } from 'react';
import { callToPrompt } from '@/hooks/prompt-reminders';
import { isBuzzOnTurn, useGameStore } from '@/hooks/use-game-store';
import { useModalStore } from '@/hooks/use-modal-store';
import { buzzOnSpareLifeLost } from '@/hooks/spare-life-buzz';

const TAPS_PER_BUZZ = 3;
const TAP_GAP_MS = 150;

/** A few strong taps in a row: one alone is easy to miss on a table. */
function buzz() {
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
 * every prompt, so each one restarts the schedule from the beginning. Also
 * buzzes once when the Ancien loses their spare life.
 */
export function usePromptReminders() {
  const modalState = useModalStore((state) => state.modalState);

  useEffect(() => buzzOnSpareLifeLost(buzz), []);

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
}
