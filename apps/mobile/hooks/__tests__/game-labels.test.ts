import { describe, expect, it } from 'vitest';
import { formatTimeLimit, GUIDE_ROLES } from '@/lib/game-labels';

describe('GUIDE_ROLES', () => {
  it('shows every role once, the optional ones apart', () => {
    expect(GUIDE_ROLES.usual).toEqual([
      'WEREWOLF',
      'VILLAGER',
      'WITCH',
      'CUPID',
      'HUNTER',
      'SEER',
    ]);
    expect(GUIDE_ROLES.optional).toEqual([
      'ELDER',
      'GUARD',
      'SCAPEGOAT',
      'VILLAGE_IDIOT',
    ]);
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
