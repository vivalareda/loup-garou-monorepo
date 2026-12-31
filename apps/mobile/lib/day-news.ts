import type { VillageNews } from '@repo/types';
import { describeTie } from '@/lib/tie-line';

/** The living player reading the news. */
type Reader = { isPardonedIdiot: boolean };

/**
 * What the day changes for the village, a line each: a tie, a pardon. Never who
 * died nor who voted for whom, which the players tell the table themselves.
 */
export function describeNews(news: VillageNews | null, reader?: Reader) {
  if (!news) {
    return [];
  }

  const { pardonedIdiotName } = news;

  const lines = [
    describeTie(news),
    pardonedIdiotName === undefined
      ? null
      : `${pardonedIdiotName}, l’Idiot du village, est gracié\u00A0: il reste en jeu, mais ne vote plus.`,
    // The day of the pardon, everyone is told already
    reader?.isPardonedIdiot && pardonedIdiotName === undefined
      ? 'Vous ne votez plus.'
      : null,
  ];

  return lines.filter((line) => line !== null);
}
