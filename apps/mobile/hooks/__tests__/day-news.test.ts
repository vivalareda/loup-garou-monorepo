import type { VillageNews } from '@repo/types';
import { describe, expect, it } from 'vitest';
import { describeNews } from '@/lib/day-news';

const news = (changes: Partial<VillageNews> = {}): VillageNews => ({
  nightDeaths: [],
  dayDeaths: [],
  dayVoteTie: [],
  ...changes,
});

const carl = { isPardonedIdiot: false };
const idiot = { isPardonedIdiot: true };

const death = {
  playerId: 'd',
  playerName: 'Dan',
  cause: 'DAY_VOTE' as const,
  timestamp: new Date(),
};

describe('describeNews', () => {
  it('has nothing to say at night, nor of who died', () => {
    expect(describeNews(null, carl)).toEqual([]);
    expect(
      describeNews(news({ nightDeaths: [death], dayDeaths: [death] }), carl)
    ).toEqual([]);
  });

  it('tells of a pardon once, even after a tie', () => {
    const pardon = [
      'Bob, l’Idiot du village, est gracié : il reste en jeu, mais ne vote plus.',
    ];

    const pardoned = news({
      dayVoteTie: ['Ann', 'Bob'],
      pardonedIdiotName: 'Bob',
    });

    expect(describeNews(pardoned, carl)).toEqual(pardon);
    expect(describeNews(pardoned, idiot)).toEqual(pardon);
  });

  it('reminds the idiot alone, the days after', () => {
    expect(describeNews(news(), idiot)).toEqual(['Vous ne votez plus.']);
    expect(describeNews(news(), carl)).toEqual([]);
  });
});
