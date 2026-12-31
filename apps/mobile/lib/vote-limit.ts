import type { VillageNews } from '@repo/types';
import { listNames } from '@/lib/tie-line';

/** Today's vote took place, and ended in some way. */
const hasVoteEnded = ({
  dayVoteTie,
  dayDeaths,
  pardonedIdiotName,
}: VillageNews) =>
  dayVoteTie.length > 0 ||
  pardonedIdiotName !== undefined ||
  dayDeaths.some((death) => death.cause === 'DAY_VOTE');

/**
 * Who the scapegoat lets vote, today or tomorrow; null when everybody may, or
 * once today's vote is over. Without a narrator, only the phones tell that
 * nobody is eliminated for want of voters.
 */
export function describeVoteLimit(news: VillageNews) {
  const { voteLimit } = news;

  if (!voteLimit) {
    return null;
  }

  const { day, voterNames } = voteLimit;
  const isToday = day === 'today';

  if (voterNames.length === 0) {
    return isToday
      ? 'Personne n’a le droit de vote aujourd’hui : personne ne sera éliminé.'
      : 'Personne n’aura le droit de vote demain.';
  }

  if (isToday && hasVoteEnded(news)) {
    return null;
  }

  const time = isToday ? 'aujourd’hui' : 'demain';

  return `Droit de vote ${time} : ${listNames(voterNames)}.`;
}

/** Whether `playerName`, alive, must watch the others vote today. */
export function cannotVote(news: VillageNews, playerName: string) {
  const { voteLimit } = news;

  return (
    voteLimit?.day === 'today' &&
    voteLimit.voterNames.length > 0 &&
    !hasVoteEnded(news) &&
    !voteLimit.voterNames.includes(playerName)
  );
}
