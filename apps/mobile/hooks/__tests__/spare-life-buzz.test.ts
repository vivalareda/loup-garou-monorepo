import { describe, expect, it, vi } from 'vitest';
import { buzzOnSpareLifeLost } from '@/hooks/spare-life-buzz';
import { useGameStore } from '@/hooks/use-game-store';

describe('buzzOnSpareLifeLost', () => {
  it('buzzes once, the moment the Ancien loses their spare life', () => {
    useGameStore.getState().resetGame();
    const buzz = vi.fn();
    const stop = buzzOnSpareLifeLost(buzz);

    const { setIsSpareLifeLost, setCurrentPhase, resetGame } =
      useGameStore.getState();

    setIsSpareLifeLost(false);
    expect(buzz).not.toHaveBeenCalled();

    setIsSpareLifeLost(true);
    expect(buzz).toHaveBeenCalledTimes(1);

    // Told again as they reconnect, and the game goes on
    setIsSpareLifeLost(true);
    setCurrentPhase('WEREWOLF');
    expect(buzz).toHaveBeenCalledTimes(1);

    resetGame();
    expect(buzz).toHaveBeenCalledTimes(1);
    stop();
  });

  it('stays quiet when the app is relaunched after it', () => {
    useGameStore.getState().setIsSpareLifeLost(true);
    const buzz = vi.fn();
    const stop = buzzOnSpareLifeLost(buzz);
    useGameStore.getState().setCurrentPhase('DAY');
    expect(buzz).not.toHaveBeenCalled();
    stop();
    useGameStore.getState().resetGame();
  });
});
