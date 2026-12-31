import type { VillageNews } from '@repo/types';
import { describeTie } from '@/lib/tie-line';
import { cannotVote, describeVoteLimit } from '@/lib/vote-limit';

/**
 * What the day changes for the village, a line each: a tie, who may vote.
 * Never who died nor who voted for whom, which the players tell the table
 * themselves. `reader` is the living player reading them, if they live.
 */
export function describeNews(
  news: VillageNews | null,
  reader?: { name: string }
) {
  if (!news) {
    return [];
  }

  const lines = [
    describeTie(news),
    describeVoteLimit(news),
    reader && cannotVote(news, reader.name)
      ? 'Vous ne votez pas aujourd’hui.'
      : null,
  ];

  return lines.filter((line) => line !== null);
}
