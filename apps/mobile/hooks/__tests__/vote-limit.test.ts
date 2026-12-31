import type { VillageNews, VoteLimit } from '@repo/types';
import { describe, expect, it } from 'vitest';
import { cannotVote, describeVoteLimit } from '@/lib/vote-limit';

const news = (
  voteLimit?: VoteLimit,
  changes: Partial<VillageNews> = {}
): VillageNews => ({
  nightDeaths: [],
  dayDeaths: [],
  dayVoteTie: [],
  voteLimit,
  ...changes,
});

const today: VoteLimit = { day: 'today', voterNames: ['Ann', 'Bob'] };
const tomorrow: VoteLimit = { day: 'tomorrow', voterNames: ['Ann'] };
const tie = { dayVoteTie: ['Ann', 'Bob'] };

const executed: Partial<VillageNews> = {
  dayDeaths: [
    {
      playerId: 'd',
      playerName: 'Dan',
      cause: 'DAY_VOTE',
      timestamp: new Date(),
    },
  ],
};

describe('describeVoteLimit', () => {
  it('says nothing when everybody votes', () => {
    expect(describeVoteLimit(news())).toBeNull();
  });

  it('names who may vote, today or tomorrow', () => {
    expect(describeVoteLimit(news(today))).toBe(
      'Droit de vote aujourd’hui : Ann et Bob.'
    );
    expect(describeVoteLimit(news(tomorrow, tie))).toBe(
      'Droit de vote demain : Ann.'
    );
  });

  it.each([tie, executed, { pardonedIdiotName: 'Dan' }])(
    'says no more of today once the vote is over: %o',
    (outcome) => {
      expect(describeVoteLimit(news(today, outcome))).toBeNull();
    }
  );

  it('says it when none of the chosen players is left', () => {
    expect(describeVoteLimit(news({ ...today, voterNames: [] }))).toBe(
      'Personne n’a le droit de vote aujourd’hui : personne ne sera éliminé.'
    );
    expect(describeVoteLimit(news({ ...tomorrow, voterNames: [] }))).toBe(
      'Personne n’aura le droit de vote demain.'
    );
  });
});

describe('cannotVote', () => {
  it('is only true of the others, the day it applies, until the vote ends', () => {
    expect(cannotVote(news(today), 'Carl')).toBe(true);
    expect(cannotVote(news(today), 'Ann')).toBe(false);
    expect(cannotVote(news(tomorrow), 'Carl')).toBe(false);
    expect(cannotVote(news(today, executed), 'Carl')).toBe(false);
    expect(cannotVote(news(), 'Carl')).toBe(false);
  });
});
