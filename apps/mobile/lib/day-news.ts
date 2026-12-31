import type { VillageNews } from '@repo/types';
import { describeTie } from '@/lib/tie-line';
import { cannotVote, describeVoteLimit } from '@/lib/vote-limit';

/** The living player reading the news. */
type Reader = { name: string; isPardonedIdiot: boolean };

/**
 * What the day changes for the village, a line each: a tie, a pardon, the
 * powers it lost, who may vote. Never who died nor who voted for whom, which
 * the players tell the table themselves.
 */
export function describeNews(news: VillageNews | null, reader?: Reader) {
  if (!news) {
    return [];
  }

  const { pardonedIdiotName, fallenElderName } = news;

  const lines = [
    describeTie(news),
    pardonedIdiotName === undefined
      ? null
      : `${pardonedIdiotName}, l’Idiot du village, est gracié\u00A0: il reste en jeu, mais ne vote plus.`,
    fallenElderName === undefined
      ? null
      : 'L’Ancien est mort\u00A0: les villageois perdent leurs pouvoirs.',
    describeVoteLimit(news),
    reader ? describeReader(news, reader) : null,
  ];

  return lines.filter((line) => line !== null);
}

/** What only concerns the reader's own vote. */
function describeReader(news: VillageNews, { name, isPardonedIdiot }: Reader) {
  if (isPardonedIdiot) {
    // The day of the pardon, everyone is told already
    return news.pardonedIdiotName === undefined ? 'Vous ne votez plus.' : null;
  }

  return cannotVote(news, name) ? 'Vous ne votez pas aujourd’hui.' : null;
}
