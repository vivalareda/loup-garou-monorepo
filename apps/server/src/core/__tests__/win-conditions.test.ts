import { describe, expect, it } from 'vitest';
import { checkWinner } from '@/core/win-conditions';

const midGame = {
  totalPlayers: 6,
  pendingDeathCount: 0,
  livingVillagerCount: 3,
  livingWerewolfCount: 1,
  mixedCoupleAlive: false,
};

describe('checkWinner', () => {
  it.each([
    { livingWerewolfCount: 1, livingVillagerCount: 3 },
    { livingWerewolfCount: 3, livingVillagerCount: 3 },
    { livingWerewolfCount: 2, livingVillagerCount: 1 },
    { livingWerewolfCount: 1, livingVillagerCount: 1 },
  ])(
    'goes on at $livingWerewolfCount wolves against $livingVillagerCount',
    (living) => {
      expect(checkWinner({ ...midGame, ...living })).toBeNull();
    }
  );

  it('waits for queued deaths to resolve', () => {
    expect(
      checkWinner({ ...midGame, pendingDeathCount: 1, livingWerewolfCount: 0 })
    ).toBeNull();
  });

  it('has no winner in an empty lobby', () => {
    expect(
      checkWinner({
        ...midGame,
        totalPlayers: 0,
        livingVillagerCount: 0,
        livingWerewolfCount: 0,
      })
    ).toBeNull();
  });

  it('gives the village the win once no wolf is alive, even on a total wipe', () => {
    expect(checkWinner({ ...midGame, livingWerewolfCount: 0 })).toBe(
      'villagers'
    );
    expect(
      checkWinner({
        ...midGame,
        livingVillagerCount: 0,
        livingWerewolfCount: 0,
      })
    ).toBe('villagers');
  });

  it('gives the wolves the win once no villager is alive', () => {
    expect(checkWinner({ ...midGame, livingVillagerCount: 0 })).toBe(
      'werewolves'
    );
  });

  describe('with a werewolf in love with a villager', () => {
    const inLove = { ...midGame, mixedCoupleAlive: true };

    it('gives the couple the win once they are alone', () => {
      expect(
        checkWinner({
          ...inLove,
          livingVillagerCount: 1,
          livingWerewolfCount: 1,
        })
      ).toBe('lovers');
    });

    it('goes on while anyone else is alive', () => {
      expect(
        checkWinner({
          ...inLove,
          livingVillagerCount: 1,
          livingWerewolfCount: 2,
        })
      ).toBeNull();
    });
  });
});
