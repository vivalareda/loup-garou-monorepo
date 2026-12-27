import type { GamePhase, SegmentType } from '@repo/types';
import { Cause, Effect, Fiber, FiberSet, Scope, Semaphore } from 'effect';
import type { Game } from '@/core/game';
import { GameActions } from '@/core/game-actions';
import type { SpecialScenarios } from '@/core/special-scenarios';
import type { AudioManager } from '@/segments/audio-manager';
import type { Broadcaster } from '@/server/broadcaster';
import { NightDawnResolution } from '@/server/night-dawn-resolution';

/**
 * Per-segment deadline defaults. Each is overridable by its own env var;
 * SEGMENT_TIMEOUT_MS overrides all of them at once (used by tests and
 * headless simulations). A resolved value <= 0 disables the deadline.
 */
const SEGMENT_TIMEOUTS = {
  CUPID: { defaultMs: 120_000, envVar: 'CUPID_TIMEOUT_MS' },
  LOVERS: { defaultMs: 60_000, envVar: 'LOVERS_TIMEOUT_MS' },
  SEER: { defaultMs: 60_000, envVar: 'SEER_TIMEOUT_MS' },
  WEREWOLF: { defaultMs: 120_000, envVar: 'WEREWOLF_TIMEOUT_MS' },
  'WITCH-HEAL': { defaultMs: 60_000, envVar: 'WITCH_HEAL_TIMEOUT_MS' },
  'WITCH-POISON': { defaultMs: 60_000, envVar: 'WITCH_POISON_TIMEOUT_MS' },
  // A family argues for a while before voting — leave them room
  DAY: { defaultMs: 600_000, envVar: 'DAY_VOTE_TIMEOUT_MS' },
  HUNTER: { defaultMs: 60_000, envVar: 'HUNTER_TIMEOUT_MS' },
} satisfies Record<SegmentType, { defaultMs: number; envVar: string }>;

export function resolveSegmentTimeoutMs(segmentType: SegmentType): number {
  const config = SEGMENT_TIMEOUTS[segmentType];

  const rawValue = process.env[config.envVar] ?? process.env.SEGMENT_TIMEOUT_MS;

  if (rawValue === undefined || rawValue === '') {
    return config.defaultMs;
  }

  return Number(rawValue);
}

/**
 * The order segments play in, one night-and-day cycle after another.
 * A segment with nothing to do this time round is passed over (see
 * `shouldRun`). The hunter's revenge pick is not a segment of its own:
 * it runs inside the dawn and day-vote resolutions.
 */
export const SEGMENT_ORDER = [
  'CUPID',
  'LOVERS',
  'SEER',
  'WEREWOLF',
  'WITCH-HEAL',
  'WITCH-POISON',
  'DAY',
] as const satisfies readonly SegmentType[];

type CycleSegment = (typeof SEGMENT_ORDER)[number];

export class SegmentsManager {
  io: Broadcaster;
  game: Game;
  gameActions: GameActions;
  nightDawnResolution: NightDawnResolution;
  audioManager: AudioManager;
  /** Index into SEGMENT_ORDER. */
  currentSegment: number;
  specialScenarios: SpecialScenarios;
  private gameStarted = false;
  private gameFinished = false;
  /** Cleared once the cycle wraps: Cupid and Lovers only run on night one. */
  private isFirstNight = true;
  private readonly actions = {
    CUPID: () => this.gameActions.cupidAction(),
    LOVERS: () => this.gameActions.loversAction(),
    SEER: () => this.gameActions.seerAction(),
    WEREWOLF: () => this.gameActions.werewolfAction(),
    'WITCH-HEAL': () => this.gameActions.witchHealAction(),
    'WITCH-POISON': () => this.gameActions.witchPoisonAction(),
    DAY: () => this.gameActions.dayAction(),
  } satisfies Record<CycleSegment, () => void>;
  /**
   * The fibers of the segment being played: its intro, action and
   * deadline, the transition out of it, and whatever it runs meanwhile
   * (the dawn, a day vote, the lovers alerts). Ending the segment,
   * finishing or resetting the game interrupts them all, so no narration,
   * timer or hunter pick of a past segment or game runs on. The set lives
   * as long as the manager, so the scope it is made in is never closed.
   */
  private readonly segmentFibers = Effect.runSync(
    Scope.provide(FiberSet.make<void>(), Scope.makeUnsafe())
  );
  /**
   * Set while `advanceSegment` plays the segment's end clip: one
   * transition per segment, so a second call meanwhile (a wolf's repeated
   * agreeing vote, a deadline racing the last action) is a no-op.
   */
  private ending = false;
  /**
   * Held by a resolution (the dawn, a day vote) while it runs. A deadline
   * that expires meanwhile waits for it rather than cutting it short,
   * which would drop deaths it already set in motion (night deaths not
   * yet processed, a hunter's revenge, a lover's grief).
   */
  private readonly resolving = Semaphore.makeUnsafe(1);
  private deadlineEndsAt: number | null = null;

  constructor(
    game: Game,
    io: Broadcaster,
    audioManager: AudioManager,
    specialScenarios: SpecialScenarios
  ) {
    this.io = io;
    this.game = game;
    this.audioManager = audioManager;
    this.gameActions = new GameActions(game, io, this);
    this.nightDawnResolution = new NightDawnResolution(game, this, io);
    this.specialScenarios = specialScenarios;
    this.currentSegment = 0;
  }

  getGameActions() {
    return this.gameActions;
  }

  startGame() {
    if (this.gameStarted) {
      return;
    }

    this.gameStarted = true;
    this.gameFinished = false;
    //TODO: add intro back audio (need to put async in front of firstNightSegment)
    // await this.playAudio('Intro');
    this.playSegment();
  }

  getCurrentSegmentType(): GamePhase {
    if (this.gameFinished) {
      return 'FINISHED';
    }

    if (!this.gameStarted) {
      return 'LOBBY';
    }

    return SEGMENT_ORDER[this.currentSegment];
  }

  isCurrentSegment(type: string) {
    return this.getCurrentSegmentType() === type;
  }

  hasStarted() {
    return this.gameStarted;
  }

  hasFinished() {
    return this.gameFinished;
  }

  resetForNewGame() {
    this.interruptSegment();
    this.ending = false;
    this.gameActions.closeDayVote();
    this.currentSegment = 0;
    this.gameStarted = false;
    this.gameFinished = false;
    this.isFirstNight = true;
  }

  isHunterInDeathQueue() {
    return this.game.hunterIsInDeathQueue();
  }

  isOneOfLoversInDeathQueue() {
    return this.game.isOneOfLoversInDeathQueue();
  }

  /**
   * Runs a resolution (the dawn, a day vote) as part of the current
   * segment: the segment's deadline waits for it, but a reset or the game
   * ending interrupts it, as does the resolution itself advancing the
   * segment. Resolves once it completes or is interrupted.
   */
  runResolution(resolution: Effect.Effect<void>): Promise<void> {
    return this.runInSegment(Semaphore.withPermit(this.resolving, resolution));
  }

  /**
   * Runs `effect` as part of the current segment: it is interrupted when
   * the segment ends or the game finishes or is reset. Resolves once it
   * completes or is interrupted, and rejects if it dies.
   */
  private runInSegment(effect: Effect.Effect<void>): Promise<void> {
    const fiber = Effect.runSync(FiberSet.run(this.segmentFibers, effect));

    return Effect.runPromise(
      Fiber.join(fiber).pipe(
        Effect.catchCauseIf(Cause.hasInterruptsOnly, () => Effect.void)
      )
    );
  }

  /** Calls `callback` after `delayMs`, unless the segment ends first. */
  afterDelay(delayMs: number, callback: () => void) {
    void this.runInSegment(
      Effect.sleep(delayMs).pipe(Effect.andThen(Effect.sync(callback)))
    );
  }

  /** Stops everything the current segment runs, its deadline included. */
  private interruptSegment() {
    this.deadlineEndsAt = null;
    Effect.runFork(FiberSet.clear(this.segmentFibers));
  }

  async playSegment() {
    const segmentType = SEGMENT_ORDER[this.currentSegment];

    // Passed over silently: clients only hear about segments that run
    if (!this.shouldRun(segmentType)) {
      await this.advanceSegment({ playEndAudio: false });

      return;
    }

    console.log(`[SEGMENT] Playing segment: ${segmentType}`);
    this.io.emit('game:phase-changed', this.getCurrentSegmentType());

    if (segmentType === 'DAY') {
      // Dawn (night-death reveal + day start) runs as one resolution
      // program; it pauses internally when the hunter must pick
      this.startDeadline(segmentType);
      this.nightDawnResolution.run().catch((error) => {
        console.error('night dawn resolution failed:', error);
      });

      return;
    }

    await this.runInSegment(
      Effect.gen({ self: this }, function* () {
        yield* this.audioManager.playSegmentAudio(segmentType, true);
        this.actions[segmentType]();
        this.startDeadline(segmentType);
      })
    );
  }

  /** Whether `segmentType` has anything to do in the current game state. */
  private shouldRun(segmentType: CycleSegment) {
    if (segmentType === 'CUPID' || segmentType === 'LOVERS') {
      return this.isFirstNight;
    }

    if (segmentType === 'SEER') {
      return this.game.getSpecialRolePlayer('SEER')?.isAlive ?? false;
    }

    const witchAlive =
      this.game.getSpecialRolePlayer('WITCH')?.isAlive ?? false;

    if (segmentType === 'WITCH-HEAL') {
      return (
        witchAlive &&
        this.game.canWitchHeal() &&
        Boolean(this.game.getWerewolfTarget())
      );
    }

    if (segmentType === 'WITCH-POISON') {
      return witchAlive && this.game.canWitchPoison();
    }

    return true;
  }

  /**
   * Times the segment out unless it ends first: the deadline is a sleep
   * among the segment's fibers, so ending the segment cancels it.
   */
  private startDeadline(segmentType: SegmentType) {
    const timeoutMs = resolveSegmentTimeoutMs(segmentType);

    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      return;
    }

    this.deadlineEndsAt = Date.now() + timeoutMs;

    if (segmentType !== 'DAY') {
      // DAY announces its own countdowns: first the discussion window,
      // then the vote's remaining time
      this.io.emit('game:countdown', segmentType, timeoutMs);
    }

    const timeOut = Effect.sync(() => {
      console.warn(`[SEGMENT] ${segmentType} timed out; applying fallback`);
      this.handleSegmentTimeout(segmentType);
    });

    void this.runInSegment(
      Effect.sleep(timeoutMs).pipe(
        Effect.andThen(Semaphore.withPermit(this.resolving, timeOut))
      )
    );
  }

  getRemainingDeadlineMs() {
    if (this.deadlineEndsAt === null) {
      return null;
    }

    return Math.max(0, this.deadlineEndsAt - Date.now());
  }

  private handleSegmentTimeout(segmentType: SegmentType) {
    this.io.emit('game:phase-timed-out', segmentType);

    if (segmentType === 'DAY') {
      // Whatever partial votes exist are dropped: nobody dies, the night
      // begins. Matches the nobody-dies tie rule in spirit.
      this.game.clearDayVotes();
    }

    if (segmentType === 'CUPID' && this.game.getLovers().length === 0) {
      const cupidSid = this.game.getSpecialRolePlayer('CUPID')?.getSocketId();

      const lovers = this.game
        .getAlivePlayers()
        .filter((player) => player.getSocketId() !== cupidSid)
        .slice(0, 2)
        .map((player) => player.getSocketId());

      if (lovers.length === 2) {
        this.game.setLovers(lovers);
      }
    }

    void this.advanceSegment({ playEndAudio: false });
  }

  isGameOver() {
    const winner = this.game.checkIfWinner();

    if (winner === 'villagers') {
      Effect.runFork(this.audioManager.playVillagersWonAudio());
      this.game.alertWinnersAndLosers(winner);
      this.markFinished();

      return true;
    }

    if (winner === 'werewolves') {
      Effect.runFork(this.audioManager.playWerewolvesWonAudio());
      this.game.alertWinnersAndLosers(winner);
      this.markFinished();

      return true;
    }

    return false;
  }

  /**
   * Ends the game and stops its clocks: a pending deadline or day
   * discussion would otherwise outlive it (the DAY one by up to 10 min)
   * and keep a Durable Object awake for nothing.
   */
  private markFinished() {
    this.gameFinished = true;
    this.interruptSegment();
    this.gameActions.closeDayVote();
  }

  async finishSegment() {
    await this.advanceSegment();
  }

  // playEndAudio: false lets callers that already narrated the segment's
  // outcome (day-vote resolution, tie) move on without the generic end audio
  //
  // Ending the segment interrupts its fibers, the caller's own included
  // (a deadline, a day-vote resolution): nothing runs after this call.
  // The end clip runs as the segment's last fiber, so a reset or a game
  // end meanwhile drops the transition.
  async advanceSegment({
    playEndAudio = true,
  }: { playEndAudio?: boolean } = {}) {
    if (this.ending) {
      return;
    }

    this.ending = true;
    this.interruptSegment();
    const segmentType = SEGMENT_ORDER[this.currentSegment];

    await this.runInSegment(
      Effect.gen({ self: this }, function* () {
        if (playEndAudio) {
          yield* this.audioManager.playSegmentAudio(segmentType, false);
        }

        this.ending = false;
        this.currentSegment = (this.currentSegment + 1) % SEGMENT_ORDER.length;

        if (this.currentSegment === 0) {
          this.isFirstNight = false;
        }

        this.playSegment();
      })
    );
  }
}
