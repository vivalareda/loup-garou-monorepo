import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatTimeLimit } from '@/lib/game-labels';
import { deathsTitle, tallyVotes } from '@/lib/village-news';

describe('tallyVotes', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('works on Hermes, which has no toSorted()', () => {
    vi.spyOn(Array.prototype, 'toSorted').mockImplementation(() => {
      throw new TypeError('undefined is not a function');
    });

    expect(tallyVotes([{ voterName: 'Ann', targetName: 'Bob' }])).toEqual([
      { targetName: 'Bob', voterNames: ['Ann'] },
    ]);
  });

  it('groups the voters by target, the most voted first', () => {
    const votes = ['Ann>Bob', 'Bob>Carl', 'Carl>Dan', 'Dan>Carl', 'Eve>Carl'];

    const tallies = tallyVotes(
      votes.map((vote) => {
        const [voterName = '', targetName = ''] = vote.split('>');

        return { voterName, targetName };
      })
    );

    expect(tallies).toEqual([
      { targetName: 'Carl', voterNames: ['Bob', 'Dan', 'Eve'] },
      { targetName: 'Bob', voterNames: ['Ann'] },
      { targetName: 'Dan', voterNames: ['Carl'] },
    ]);
  });

  it('has nothing to group when nobody voted', () => {
    expect(tallyVotes([])).toEqual([]);
  });
});

describe('deathsTitle', () => {
  it.each([
    [0, 'night', 'Personne n’est mort cette nuit'],
    [1, 'night', 'Mort cette nuit'],
    [2, 'night', 'Morts cette nuit'],
    [2, 'day', 'Morts aujourd’hui'],
  ] as const)('says %i dead of the %s', (count, when, title) => {
    expect(deathsTitle(count, when)).toBe(title);
  });
});

describe('formatTimeLimit', () => {
  it.each([
    [null, 'Sans limite'],
    [30, '30 s'],
    [90, '1 min 30'],
    [300, '5 min'],
  ])('shows %j seconds', (seconds, label) => {
    expect(formatTimeLimit(seconds)).toBe(label);
  });
});
