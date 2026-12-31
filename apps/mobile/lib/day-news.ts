import type { VillageNews } from '@repo/types';
import { describeTie } from '@/lib/tie-line';

/**
 * What the day changes for the village, a line each: a tie, and the powers it
 * lost. Never who died nor who voted for whom, which the players tell the
 * table themselves.
 */
export function describeNews(news: VillageNews | null) {
  if (!news) {
    return [];
  }

  const lines = [
    describeTie(news),
    news.fallenElderName === undefined
      ? null
      : 'L’Ancien est mort\u00A0: les villageois perdent leurs pouvoirs.',
  ];

  return lines.filter((line) => line !== null);
}
