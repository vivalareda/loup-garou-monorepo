import type { WinningFaction } from '@repo/types';

/**
 * Decides the winner once queued deaths have resolved, from the living team
 * sizes and the couple. Returns null while the game should go on: it is played
 * to the end, however outnumbered a side is.
 */
export function checkWinner(params: {
  totalPlayers: number;
  pendingDeathCount: number;
  livingVillagerCount: number;
  livingWerewolfCount: number;
  /** The lovers are both alive, and one of them is a werewolf. */
  mixedCoupleAlive: boolean;
}): WinningFaction | null {
  const {
    totalPlayers,
    pendingDeathCount,
    livingVillagerCount,
    livingWerewolfCount,
    mixedCoupleAlive,
  } = params;

  // The game is only decided once every queued death has been resolved:
  // alive counts are meaningless while victims are still in the queue
  if (pendingDeathCount > 0) {
    return null;
  }

  // An empty lobby has no winner; a total wipe still counts as a village
  // win below — eradicating the werewolves is the village's win condition
  if (totalPlayers === 0) {
    return null;
  }

  if (livingWerewolfCount === 0) {
    return 'villagers';
  }

  if (livingVillagerCount === 0) {
    return 'werewolves';
  }

  // A werewolf in love with a villager plays for the couple, who win once
  // they are alone
  if (mixedCoupleAlive && livingWerewolfCount + livingVillagerCount === 2) {
    return 'lovers';
  }

  return null;
}
