import { describe, expect, it } from 'vitest';
import { packPick, togglePick } from '@/lib/picks';

describe('togglePick', () => {
  const choices = ['ann', 'bob', 'carl'];

  it('picks, takes back, and stops at the limit', () => {
    expect(togglePick([], 'ann', { choices, limit: 1 })).toEqual(['ann']);
    expect(togglePick(['ann'], 'ann', { choices, limit: 1 })).toEqual([]);
    expect(togglePick(['ann'], 'bob', { choices, limit: 1 })).toEqual(['ann']);
    expect(togglePick(['ann'], 'bob', { choices })).toEqual(['ann', 'bob']);
  });

  it('forgets a picked player who left or reconnected', () => {
    const now = ['ann', 'bob-again', 'carl'];

    expect(
      togglePick(['bob'], 'bob-again', { choices: now, limit: 1 })
    ).toEqual(['bob-again']);
    expect(togglePick(['bob'], 'ann', { choices: now, limit: 1 })).toEqual([
      'ann',
    ]);
  });
});

describe('packPick', () => {
  const pack = {
    choices: ['bob', 'carl'],
    voters: { carl: ['Wolf', 'Ann'] },
    ownName: 'Ann',
  };

  it('is the last tap, before the server has counted it', () => {
    expect(packPick(['bob'], pack)).toEqual(['bob']);
  });

  it('is the vote the server holds, once a reconnection lost the tap', () => {
    expect(packPick([], pack)).toEqual(['carl']);
    expect(packPick(['carl-before'], pack)).toEqual(['carl']);
  });

  it('is nobody for a werewolf who has not voted, or an older server', () => {
    expect(packPick([], { ...pack, ownName: 'Eve' })).toEqual([]);
    expect(packPick([], { ...pack, voters: {} })).toEqual([]);
  });
});
