import type { GamePhase, SegmentType } from '@repo/types';
import { Cause, Effect, Fiber, FiberSet, Scope, Semaphore } from 'effect';
import type { Game } from '@/core/game';
import { GameActions } from '@/core/game-actions';
import type { SpecialScenarios } from '@/core/special-scenarios';
import { resolveMs } from '@/resolve-ms';
import type { AudioManager } from '@/segments/audio-manager';
import { pause } from '@/segments/pause';
import type { Broadcaster } from '@/server/broadcaster';
import { NightDawnResolution } from '@/server/night-dawn-resolution';

/**
 * How long the room lets the village debate and the werewolves disagree.
 * Null: as long as they like.
 */
export type TimeLimits = {
  debateMs: number | null;
  werewolfMs: number | null;
};

const NO_TIME_LIMITS: TimeLimits = { debateMs: null, werewolfMs: null };

/**
 * Per-segment deadline defaults. Each is overridable by its own env var;
 * SEGMENT_TIMEOUT_MS overrides all of them at once (used by tests and
 * headless simulations). A resolved value <= 0 disables the deadline.
 */
const SEGMENT_TIMEOUTS = {
  CUPID: { defaultMs: 120_000, envVar: 'CUPID_TIMEOUT_MS' },
  LOVERS: { defaultMs: 60_000, envVar: 'LOVERS_TIMEOUT_MS' },
  SEER: { defaultMs: 60_000, envVar: 'SEER_TIMEOUT_MS' },
  GUARD: { defaultMs: 60_000, envVar: 'GUARD_TIMEOUT_MS' },
  // None unless the room sets one (see TimeLimits)
  WEREWOLF: { defaultMs: 0, envVar: 'WEREWOLF_TIMEOUT_MS' },
  'WITCH-HEAL': { defaultMs: 60_000, envVar: 'WITCH_HEAL_TIMEOUT_MS' },
  'WITCH-POISON': { defaultMs: 60_000, envVar: 'WITCH_POISON_TIMEOUT_MS' },
  // None: a family argues for as long as it likes, before voting and with the
  // vote open
  DAY: { defaultMs: 0, envVar: 'DAY_VOTE_TIMEOUT_MS' },
} satisfies Record<CycleSegment, { defaultMs: number; envVar: string }>;

/** `chosenMs`: the limit the room set for this segment, if any. */
export function resolveSegmentTimeoutMs(
  segmentType: CycleSegment,
  chosenMs: number | null = null
): number {
  const config = SEGMENT_TIMEOUTS[segmentType];

  const rawValue = process.env[config.envVar] ?? process.env.SEGMENT_TIMEOUT_MS;

  if (rawValue === undefined || rawValue === '') {
    return chosenMs ?? config.defaultMs;
  }

  return Number(rawValue);
}

/**
 * Silence after the village is told to sleep, before the first role wakes:
 * everyone puts their phone down and closes their eyes.
 */
const resolveNightfallPauseMs = () => resolveMs('NIGHTFALL_PAUSE_MS', 4000);

/**
 * Silence after a role is sent back to sleep, before the next one (or the
 * village) wakes.
 */
const resolveSleepPauseMs = () => resolveMs('SLEEP_PAUSE_MS', 3000);

/**
 * How long the seer may look at a vision before being sent back to sleep,
 * unless they close it first.
 */
const resolveSeerVisionMs = () => resolveMs('SEER_VISION_MS', 10_000);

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
  'GUARD',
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
  private timeLimits = NO_TIME_LIMITS;
  private gameStarted = false;
  private gameFinished = false;
  /** Cleared once the cycle wraps: Cupid and Lovers only run on night one. */
  private isFirstNight = true;
  /** A night begins with the next segment played: the narrator says so. */
  private isNightfall = true;
  /** Healing is over but not the witch's turn: her eyes are still open. */
  private isWitchAwake = false;
  /**
   * The segment's action ran and its players may answer it. Not yet while
   * the intro plays (everyone's eyes may still be open), and no longer once
   * the segment ends.
   */
  private actionOpen = false;
  /** The seer picked, and is looking at the vision. */
  private isVisionOpen = false;
  private readonly actions = {
    CUPID: () => this.gameActions.cupidAction(),
    LOVERS: () => this.gameActions.loversAction(),
    SEER: () => this.gameActions.seerAction(),
    GUARD: () => this.gameActions.guardAction(),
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
   * Set while `advanceSegment` plays the segment's end clip and pauses: one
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
  private deadlineFiber: Fiber.Fiber<void> | null = null;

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

  startGame(timeLimits = NO_TIME_LIMITS) {
    if (this.gameStarted) {
      return;
    }

    this.timeLimits = timeLimits;
    this.gameStarted = true;
    this.gameFinished = false;
    void this.playSegment();
  }

  getTimeLimits() {
    return this.timeLimits;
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

  /** Whether `segmentType` is waiting for its players to act right now. */
  isAwaitingAction(segmentType: SegmentType) {
    return this.actionOpen && this.isCurrentSegment(segmentType);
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
    this.audioManager.showVotes(null);
    this.currentSegment = 0;
    this.gameStarted = false;
    this.gameFinished = false;
    this.isFirstNight = true;
    this.isNightfall = true;
    this.isWitchAwake = false;
    this.audioManager.isBrief = false;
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
   * The debate's time is up: the narrator says so, then the vote opens on every
   * phone. After whatever is being told, like the grief of a lover. Without
   * anybody to vote, the day just ends.
   */
  callVote(): Promise<void> {
    return this.runResolution(
      Effect.gen({ self: this }, function* () {
        if (!this.game.isVotePointless()) {
          yield* this.audioManager.playAudio('day/vote-begins');
        }

        this.gameActions.startDayVote();
      })
    );
  }

  /**
   * Runs `effect` as part of the current segment: it is interrupted when
   * the segment ends or the game finishes or is reset. Resolves once it
   * completes or is interrupted, and rejects if it dies.
   */
  private runInSegment(effect: Effect.Effect<void>): Promise<void> {
    return this.settled(this.forkInSegment(effect));
  }

  private forkInSegment(effect: Effect.Effect<void>) {
    return Effect.runSync(FiberSet.run(this.segmentFibers, effect));
  }

  private settled(fiber: Fiber.Fiber<void>): Promise<void> {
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
    ).catch((error) => {
      this.game.record.failed('[SEGMENT] delayed action failed', error);
    });
  }

  /** Stops everything the current segment runs, its deadline included. */
  private interruptSegment() {
    this.deadlineEndsAt = null;
    this.deadlineFiber = null;
    this.actionOpen = false;
    this.isVisionOpen = false;
    Effect.runFork(FiberSet.clear(this.segmentFibers));
  }

  async playSegment() {
    const segmentType = SEGMENT_ORDER[this.currentSegment];

    // Passed over silently: clients only hear about segments that run
    if (!this.shouldRun(segmentType)) {
      this.game.record.note('no turn for', segmentType);
      await this.advanceSegment({ playEndAudio: false });

      return;
    }

    console.log(`[SEGMENT] Playing segment: ${segmentType}`);
    // Yesterday's is over, and today's only comes with the dawn
    this.game.clearNews();
    this.io.emit('game:phase-changed', this.getCurrentSegmentType());

    if (segmentType === 'DAY') {
      // Dawn (night-death reveal + day start) runs as one resolution
      // program; it pauses internally when the hunter must pick
      this.gameActions.beginDawn();
      this.startDeadline(segmentType);
      this.nightDawnResolution.run().catch((error) => {
        this.game.record.failed('night dawn resolution failed', error);
        this.recoverDay();
      });

      return;
    }

    const isNightfall = this.isNightfall;
    this.isNightfall = false;

    if (isNightfall) {
      this.game.recordLiving('night falls');
    }

    try {
      await this.runInSegment(
        Effect.gen({ self: this }, function* () {
          if (isNightfall) {
            yield* this.audioManager.playNightfallAudio();
            yield* pause(resolveNightfallPauseMs());
          }

          yield* segmentType === 'WITCH-POISON' && !this.isWitchAwake
            ? this.audioManager.playWitchWakesUpToPoisonAudio()
            : this.audioManager.playSegmentAudio(segmentType, true);
          this.actionOpen = true;
          this.actions[segmentType]();
          this.startDeadline(segmentType);
        })
      );
    } catch (error) {
      // Nobody can answer a prompt that was never sent: pass the segment
      // over rather than leave the table waiting
      this.game.record.failed(
        `[SEGMENT] ${segmentType} failed, skipping it`,
        error
      );
      await this.advanceSegment();
    }
  }

  /** The dawn broke down halfway: still give the village its day. */
  private recoverDay() {
    const isDayUnderway =
      this.gameActions.isDayVotingOpen() ||
      this.gameActions.isDiscussionActive();

    if (!this.isCurrentSegment('DAY') || isDayUnderway) {
      return;
    }

    if (this.game.getDeathQueue().length === 0) {
      this.gameActions.openDay();

      return;
    }

    this.gameActions.dayAction().catch((error) => {
      this.game.record.failed('day action failed', error);
      // Nothing else would move the game on
      this.gameActions.openDay();
    });
  }

  /** Whether `segmentType` has anything to do in the current game state. */
  private shouldRun(segmentType: CycleSegment) {
    if (segmentType === 'CUPID') {
      return this.isFirstNight;
    }

    if (segmentType === 'LOVERS') {
      return this.isFirstNight && this.game.getLovers().length === 2;
    }

    if (segmentType === 'SEER') {
      return (
        !this.game.arePowersLost() &&
        (this.game.getSpecialRolePlayer('SEER')?.isAlive ?? false)
      );
    }

    if (segmentType === 'GUARD') {
      return (
        !this.game.arePowersLost() &&
        (this.game.getSpecialRolePlayer('GUARD')?.isAlive ?? false)
      );
    }

    if (segmentType === 'WEREWOLF') {
      return this.game.canWerewolvesHunt();
    }

    const witchAlive =
      this.game.getSpecialRolePlayer('WITCH')?.isAlive ?? false;

    if (segmentType === 'WITCH-HEAL') {
      return (
        witchAlive &&
        this.game.canWitchHeal() &&
        this.game.getWerewolfVictimSid() !== undefined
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
  private startDeadline(segmentType: CycleSegment) {
    const timeoutMs = resolveSegmentTimeoutMs(
      segmentType,
      segmentType === 'WEREWOLF' ? this.timeLimits.werewolfMs : null
    );

    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      return;
    }

    this.replaceDeadline(segmentType, timeoutMs, () => {
      console.warn(`[SEGMENT] ${segmentType} timed out; applying fallback`);
      this.handleSegmentTimeout(segmentType);
    });
  }

  /** Calls `onExpiry` in `timeoutMs`, and drops the deadline before it. */
  private replaceDeadline(
    segmentType: CycleSegment,
    timeoutMs: number,
    onExpiry: () => void
  ) {
    if (this.deadlineFiber) {
      Effect.runFork(Fiber.interrupt(this.deadlineFiber));
    }

    this.deadlineEndsAt = Date.now() + timeoutMs;

    if (segmentType !== 'DAY') {
      // DAY announces its own countdowns: first the discussion window,
      // then the vote's remaining time
      this.io.emit('game:countdown', segmentType, timeoutMs);
    }

    this.deadlineFiber = this.forkInSegment(
      Effect.sleep(timeoutMs).pipe(
        Effect.andThen(
          Semaphore.withPermit(this.resolving, Effect.sync(onExpiry))
        )
      )
    );
    this.settled(this.deadlineFiber).catch((error) => {
      this.game.record.failed(
        `[SEGMENT] ${segmentType} deadline failed`,
        error
      );
    });
  }

  /**
   * The seer picked: they have nothing left to answer, but keep their eyes
   * open until they close the vision or its time runs out. Whatever was left
   * of their time to pick no longer counts.
   */
  openSeerVision() {
    this.actionOpen = false;
    const visionMs = resolveSeerVisionMs();

    if (!Number.isFinite(visionMs) || visionMs <= 0) {
      void this.finishSegment();

      return;
    }

    this.isVisionOpen = true;
    // Not a timeout for the phones: that would close the vision under the
    // eyes of a slow reader
    this.replaceDeadline('SEER', visionMs, () => void this.finishSegment());
  }

  /** The seer closed the vision; ignored once the night has moved on. */
  closeSeerVision() {
    if (this.isVisionOpen) {
      void this.finishSegment();
    }
  }

  getRemainingDeadlineMs() {
    if (this.deadlineEndsAt === null) {
      return null;
    }

    return Math.max(0, this.deadlineEndsAt - Date.now());
  }

  /**
   * Ends the current segment as if its deadline had passed: whoever it
   * waited on is gone for good.
   */
  giveUpOnSegment() {
    if (this.gameStarted && !this.gameFinished && !this.ending) {
      this.handleSegmentTimeout(SEGMENT_ORDER[this.currentSegment]);
    }
  }

  private handleSegmentTimeout(segmentType: SegmentType) {
    this.io.emit('game:phase-timed-out', segmentType);

    if (segmentType === 'DAY') {
      // Whatever partial votes exist are dropped: nobody dies, the night
      // begins. Matches the nobody-dies tie rule in spirit.
      this.game.clearDayVotes();
      this.gameActions.closeDayVote();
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

    // The end clip of a night segment is what sends its players back to
    // sleep, so it plays whether or not they acted
    void this.advanceSegment({ playEndAudio: segmentType !== 'DAY' });
  }

  isGameOver() {
    if (this.gameFinished) {
      return true;
    }

    const winner = this.game.checkIfWinner();

    if (winner === null) {
      return false;
    }

    Effect.runFork(this.audioManager.playWinnerAudio(winner));
    this.game.alertWinnersAndLosers(winner);
    this.markFinished();

    return true;
  }

  /**
   * Ends the game and stops its clocks: a pending deadline or day
   * discussion would otherwise outlive it and keep a Durable Object awake for nothing.
   */
  private markFinished() {
    this.gameFinished = true;
    this.interruptSegment();
    this.gameActions.closeDayVote();
    this.audioManager.showVotes(null);
  }

  async finishSegment() {
    await this.advanceSegment();
  }

  // playEndAudio: false lets callers that already narrated the segment's
  // outcome (day-vote resolution, tie) move on without the generic end audio
  //
  // Ending the segment interrupts its fibers, the caller's own included
  // (a deadline, a day-vote resolution): nothing runs after this call.
  // The end clip and the pause after it run as the segment's last fiber, so
  // a reset or a game end meanwhile drops the transition. Until they are
  // over the phase does not change: no phone reacts to the next role early.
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
        // A segment that was passed over woke nobody up
        this.isWitchAwake = playEndAudio && this.staysAwakeAfter(segmentType);

        if (playEndAudio && !this.isWitchAwake) {
          yield* this.audioManager.playSegmentAudio(segmentType, false);

          // After the day, eyes only close at the nightfall clip
          if (segmentType !== 'DAY') {
            yield* pause(resolveSleepPauseMs());
          }
        }

        this.ending = false;
        // The day is over
        this.audioManager.showVotes(null);
        this.currentSegment = (this.currentSegment + 1) % SEGMENT_ORDER.length;

        if (this.currentSegment === 0) {
          this.isFirstNight = false;
          this.isNightfall = true;
          this.audioManager.isBrief = true;
        }

        void this.playSegment();
      })
    );
  }

  /** The witch is only told to sleep once she is done with both potions. */
  private staysAwakeAfter(segmentType: CycleSegment) {
    return segmentType === 'WITCH-HEAL' && this.shouldRun('WITCH-POISON');
  }
}
