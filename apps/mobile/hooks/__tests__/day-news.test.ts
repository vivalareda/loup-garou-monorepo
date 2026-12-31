import type { VillageNews } from '@repo/types';
import { describe, expect, it } from 'vitest';
import { describeNews } from '@/lib/day-news';

const news = (changes: Partial<VillageNews> = {}): VillageNews => ({
  nightDeaths: [],
  dayDeaths: [],
  dayVoteTie: [],
  ...changes,
});

const carl = { name: 'Carl' };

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

  it('tells whoever was not chosen that they do not vote, unless dead', () => {
    const limited = news({
      voteLimit: { day: 'today', voterNames: ['Ann'] },
    });

    const limit = 'Droit de vote aujourd’hui : Ann.';
    expect(describeNews(limited, carl)).toEqual([
      limit,
      'Vous ne votez pas aujourd’hui.',
    ]);
    expect(describeNews(limited)).toEqual([limit]);
  });
});
