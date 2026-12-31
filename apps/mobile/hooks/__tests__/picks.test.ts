import { describe, expect, it } from 'vitest';
import { togglePick } from '@/lib/picks';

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
