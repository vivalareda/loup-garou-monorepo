import { optionalRoleSeats } from '@repo/types';

type Lobby = {
  /** How many optional roles the creator turned on. */
  roleCount: number;
  /** How many players there will be or, when nobody knows, are already in. */
  playerCount: number;
  /** More players may still join: that count is not the last word. */
  isOpen: boolean;
  werewolfCount: number | null;
};

/**
 * How many of the optional roles this game deals, when there are more of them
 * than seats; null when all of them are dealt. It says what will happen, and
 * never how many players to be: the game does without them.
 */
export function describeExtraRoles({
  roleCount,
  playerCount,
  isOpen,
  werewolfCount,
}: Lobby) {
  const dealt = optionalRoleSeats(playerCount, werewolfCount);

  if (dealt >= roleCount) {
    return null;
  }

  if (dealt > 0) {
    return dealt === 1
      ? `Un seul des ${roleCount} rôles en plus sera tiré au sort.`
      : `${dealt} des ${roleCount} rôles en plus seront tirés au sort.`;
  }

  const isAlone = roleCount === 1;

  if (isOpen) {
    return isAlone
      ? 'Pas pour l’instant, faute de joueurs.'
      : 'Aucun pour l’instant, faute de joueurs.';
  }

  return isAlone
    ? `À ${playerCount} joueurs, il ne sera pas distribué.`
    : `À ${playerCount} joueurs, aucun ne sera distribué.`;
}
