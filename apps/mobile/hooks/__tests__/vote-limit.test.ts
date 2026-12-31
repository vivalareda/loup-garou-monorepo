import type { VillageNews, VoteLimit } from '@repo/types';
import { describe, expect, it } from 'vitest';
import { cannotVote, describeVoteLimit } from '@/lib/vote-limit';

const news = (
  voteLimit?: VoteLimit,
  dayVotes?: VillageNews['dayVotes']
): VillageNews => ({
  nightDeaths: [],
  dayDeaths: [],
  dayVoteTie: [],
  voteLimit,
  dayVotes,
});

const today: VoteLimit = { day: 'today', voterNames: ['Ann', 'Bob'] };
const tomorrow: VoteLimit = { day: 'tomorrow', voterNames: ['Ann'] };

describe('describeVoteLimit', () => {
  it('says nothing when everybody votes', () => {
    expect(describeVoteLimit(news())).toBeNull();
  });

  it('names who may vote, today or tomorrow', () => {
    expect(describeVoteLimit(news(today))).toBe(
      'Droit de vote aujourd’hui\u00A0: Ann et Bob.'
    );
    expect(describeVoteLimit(news(tomorrow, []))).toBe(
      'Droit de vote demain\u00A0: Ann.'
    );
  });

  it('leaves it to the votes once today’s are known', () => {
    expect(describeVoteLimit(news(today, []))).toBeNull();
  });

  it('says it when none of the chosen players is left', () => {
    expect(describeVoteLimit(news({ ...today, voterNames: [] }))).toBe(
      'Personne n’a le droit de vote aujourd’hui.'
    );
    expect(describeVoteLimit(news({ ...today, voterNames: [] }, []))).toBe(
      'Faute de votants, personne n’est éliminé.'
    );
    expect(describeVoteLimit(news({ ...tomorrow, voterNames: [] }))).toBe(
      'Personne n’aura le droit de vote demain.'
    );
  });
});

describe('cannotVote', () => {
  it('is only true of the others, the day it applies, until the votes', () => {
    expect(cannotVote(news(today), 'Carl')).toBe(true);
    expect(cannotVote(news(today), 'Ann')).toBe(false);
    expect(cannotVote(news(tomorrow), 'Carl')).toBe(false);
    expect(cannotVote(news(today, []), 'Carl')).toBe(false);
    expect(cannotVote(news(), 'Carl')).toBe(false);
  });
});
