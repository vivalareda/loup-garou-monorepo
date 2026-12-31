import { describe, expect, it } from 'vitest';
import { formatTimeLimit } from '@/lib/game-labels';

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
