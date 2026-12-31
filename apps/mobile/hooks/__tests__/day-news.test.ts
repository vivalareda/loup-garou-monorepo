import type { VillageNews } from '@repo/types';
import { describe, expect, it } from 'vitest';
import { describeNews } from '@/lib/day-news';

const news = (changes: Partial<VillageNews> = {}): VillageNews => ({
  nightDeaths: [],
  dayDeaths: [],
  dayVoteTie: [],
  ...changes,
});

const death = {
  playerId: 'd',
  playerName: 'Dan',
  cause: 'DAY_VOTE' as const,
  timestamp: new Date(),
};

describe('describeNews', () => {
  it('has nothing to say at night, nor of who died', () => {
    expect(describeNews(null)).toEqual([]);
    expect(
      describeNews(news({ nightDeaths: [death], dayDeaths: [death] }))
    ).toEqual([]);
  });

  it('tells of a tie', () => {
    expect(describeNews(news({ dayVoteTie: ['Ann', 'Bob'] }))).toEqual([
      'Égalité entre Ann et Bob : personne n’est éliminé.',
    ]);
  });

  it('tells that the powers are lost, without naming the dead', () => {
    expect(
      describeNews(news({ dayDeaths: [death], fallenElderName: 'Dan' }))
    ).toEqual([
      'L’Ancien est mort\u00A0: les villageois perdent leurs pouvoirs.',
    ]);
  });
});
