import type { VillageNews } from '@repo/types';
import { listNames } from '@/lib/tie-line';

/**
 * Who the scapegoat lets vote, today or tomorrow; null when everybody may, or
 * once today's votes say it. Without a narrator, only the phones tell that
 * nobody is eliminated for want of voters.
 */
export function describeVoteLimit({ voteLimit, dayVotes }: VillageNews) {
  if (!voteLimit) {
    return null;
  }

  const { day, voterNames } = voteLimit;
  const isToday = day === 'today';

  if (voterNames.length === 0) {
    if (isToday && dayVotes) {
      return 'Faute de votants, personne n’est éliminé.';
    }

    return isToday
      ? 'Personne n’a le droit de vote aujourd’hui.'
      : 'Personne n’aura le droit de vote demain.';
  }

  if (isToday && dayVotes) {
    return null;
  }

  const time = isToday ? 'aujourd’hui' : 'demain';

  return `Droit de vote ${time}\u00A0: ${listNames(voterNames)}.`;
}

/** Whether `playerName`, alive, must watch the others vote today. */
export function cannotVote(
  { voteLimit, dayVotes }: VillageNews,
  playerName: string
) {
  return (
    voteLimit?.day === 'today' &&
    voteLimit.voterNames.length > 0 &&
    !dayVotes &&
    !voteLimit.voterNames.includes(playerName)
  );
}
