import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  buzzOnSpareLifeLost,
  callToPrompt,
  remindUntilAnswered,
} from '@/hooks/prompt-reminders';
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

describe('remindUntilAnswered', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not buzz the moment the prompt opens', () => {
    const buzz = vi.fn();
    remindUntilAnswered(buzz);

    vi.advanceTimersByTime(19_999);

    expect(buzz).not.toHaveBeenCalled();
  });

  it('buzzes every 20s for two minutes, then once a minute', () => {
    const buzz = vi.fn();
    remindUntilAnswered(buzz);

    vi.advanceTimersByTime(120_000);
    expect(buzz).toHaveBeenCalledTimes(6);

    vi.advanceTimersByTime(59_999);
    expect(buzz).toHaveBeenCalledTimes(6);

    vi.advanceTimersByTime(1);
    expect(buzz).toHaveBeenCalledTimes(7);
  });

  it('keeps reminding for as long as the prompt stays open', () => {
    const buzz = vi.fn();
    remindUntilAnswered(buzz);

    vi.advanceTimersByTime(120_000 + 30 * 60_000);

    expect(buzz).toHaveBeenCalledTimes(6 + 30);
  });

  it('stops once the prompt is answered', () => {
    const buzz = vi.fn();
    const stop = remindUntilAnswered(buzz);

    vi.advanceTimersByTime(40_000);
    stop();
    vi.advanceTimersByTime(10 * 60_000);

    expect(buzz).toHaveBeenCalledTimes(2);
  });
});

describe('callToPrompt', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    'CUPID',
    'LOVER',
    'SEER',
    'GUARD',
    'WEREWOLVES',
    'WITCH-HEAL',
    'WITCH-POISON',
    'HUNTER',
    'DAY-VOTE',
    'CAPTAIN',
  ] as const)('buzzes the moment a %s prompt opens', (type) => {
    const buzz = vi.fn();
    const stop = callToPrompt({ type, open: true }, true, buzz);

    expect(buzz).toHaveBeenCalledTimes(1);
    stop?.();
  });

  it('only reminds, as before, where the creator turned it off', () => {
    const buzz = vi.fn();
    callToPrompt({ type: 'DAY-VOTE', open: true }, false, buzz);

    vi.advanceTimersByTime(19_999);
    expect(buzz).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(buzz).toHaveBeenCalledTimes(1);
  });

  it('keeps calling a voter who takes an hour, until they vote', () => {
    const buzz = vi.fn();
    const stop = callToPrompt({ type: 'DAY-VOTE', open: true }, true, buzz);

    vi.advanceTimersByTime(60 * 60_000);
    expect(buzz).toHaveBeenCalledTimes(1 + 6 + 58);

    stop?.();
    vi.advanceTimersByTime(60 * 60_000);
    expect(buzz).toHaveBeenCalledTimes(1 + 6 + 58);
  });

  it('stays still when there is nothing to answer, or only a vision to read', () => {
    const buzz = vi.fn();
    callToPrompt({ open: false }, true, buzz);
    callToPrompt({ type: 'SEER-RESULT', open: true }, true, buzz);
    expect(buzz).not.toHaveBeenCalled();
  });
});
