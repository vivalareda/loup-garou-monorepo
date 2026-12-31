import type { SegmentsManager } from '@/segments/segments-manager';
import type { Broadcaster } from '@/server/broadcaster';
import type { Game } from './game';

/**
 * How long the debate lasts before the vote opens: what the room chose, unless
 * an env var shortens it for a test. Null or 0 opens the vote right away.
 */
function resolveDebateMs(chosenMs: number | null) {
  const raw = process.env.DAY_DISCUSSION_MS ?? process.env.DAY_VOTE_DELAY_MS;

  if (raw) {
    return Number(raw);
  }

  // Every deadline at once, where 0 or less means none
  const everyTimeoutMs = Number(process.env.SEGMENT_TIMEOUT_MS);

  return everyTimeoutMs > 0 ? everyTimeoutMs : chosenMs;
}

export class GameActions {
  private readonly game: Game;
  private readonly io: Broadcaster;
  private readonly segmentsManager: SegmentsManager;
  private dayVotingOpen = false;
  /** Today's dawn has announced the night's deaths. */
  private nightRevealed = false;
  private discussionOpen = false;
  private discussionTimer: NodeJS.Timeout | null = null;
  /** Null while there is no debate. */
  private discussionEndsAt: number | null = null;
  /** Called once the vote is open: nobody may be left to vote. */
  onVoteOpened: () => void = () => undefined;

  constructor(game: Game, io: Broadcaster, segmentsManager: SegmentsManager) {
    this.game = game;
    this.io = io;
    this.segmentsManager = segmentsManager;
  }

  cupidAction() {
    const cupid = this.game.getSpecialRolePlayer('CUPID');
    const socket = cupid?.getSocketId();

    if (!socket) {
      throw new Error('Cupid player not found');
    }

    this.io.to(socket).emit('cupid:pick-required');
  }

  loversAction() {
    const lovers = this.game.getLovers();
    // Overridable so headless tests don't sit through real-time delays
    const alertDelayMs = Number(process.env.LOVER_ALERT_DELAY_MS ?? 4000);

    // Wait a few seconds before prompting the cupid to pick lovers since lover audio file isn't awaited.
    // Both alerts belong to LOVERS: they are dropped if it ends first
    this.segmentsManager.afterDelay(alertDelayMs, () => {
      this.io
        .to(lovers[0].getSocketId())
        .emit('alert:player-is-lover', lovers[1].getName());
      this.io
        .to(lovers[1].getSocketId())
        .emit('alert:player-is-lover', lovers[0].getName());
    });

    // *This is for the dashboard only* Enable the close button after a delay, like in the mobile app
    this.segmentsManager.afterDelay(Math.min(alertDelayMs, 3000), () => {
      this.io.to(lovers[0].getSocketId()).emit('alert:lovers-can-close-alert');
      this.io.to(lovers[1].getSocketId()).emit('alert:lovers-can-close-alert');
    });
  }

  seerAction() {
    const seer = this.game.getSpecialRolePlayer('SEER');

    if (!seer) {
      return;
    }

    this.io.to(seer.getSocketId()).emit('seer:pick-required');
  }

  guardAction() {
    const guard = this.game.getSpecialRolePlayer('GUARD');

    if (!guard) {
      return;
    }

    this.io
      .to(guard.getSocketId())
      .emit('guard:pick-required', this.game.getGuardTargets());
  }

  werewolfAction() {
    // Clear last night's votes so a werewolf that has since died doesn't
    // leave a stale entry that makes hasAllWerewolvesAgreed() return false
    // forever (the surviving werewolves would never reach agreement).
    this.game.clearWerewolfVotes();

    for (const werewolf of this.game.getLivingWerewolves()) {
      this.io.to(werewolf.getSocketId()).emit('werewolf:pick-required');
    }
  }

  witchHealAction() {
    const witch = this.game.getSpecialRolePlayer('WITCH');
    const werewolfVictimSid = this.game.getWerewolfVictimSid();

    if (!witch) {
      console.log('No witch in the game, skipping witch heal action');

      return;
    }

    if (!werewolfVictimSid) {
      throw new Error(
        'No werewolf victim found - werewolves may not have reached agreement'
      );
    }

    this.io.to(witch.getSocketId()).emit('witch:can-heal', werewolfVictimSid);
  }

  witchPoisonAction() {
    const witch = this.game.getSpecialRolePlayer('WITCH');

    console.log(`[WITCH-POISON] Witch found: ${witch === undefined}`);

    if (!witch) {
      console.error('Witch player not found');

      return;
    }

    console.log(
      `[WITCH-POISON] Emitting poison prompt to witch ${witch.getName()}`
    );
    this.io.to(witch.getSocketId()).emit('witch:pick-poison-player');
  }

  handleWerewolfVote(socketId: string, targetPlayer: string) {
    this.game.handleWerewolfVote(socketId, targetPlayer);
  }

  handleWerewolfUpdateVote(
    socketId: string,
    targetPlayer: string,
    oldVote: string
  ) {
    this.game.handleWerewolfUpdateVote(socketId, targetPlayer, oldVote);
  }

  broadcastWerewolfVotes() {
    this.game.broadcastWerewolfVotes();
  }

  /** A new day dawns: nothing of the night has been told yet. */
  beginDawn() {
    this.nightRevealed = false;
    this.game.settleElderNight();
    this.game.endProtection();
    this.game.beginDay();
  }

  isNightRevealed() {
    return this.nightRevealed;
  }

  /** The whole start of a day at once: the deaths, then the debate or vote. */
  async dayAction() {
    if (this.revealNightDeaths()) {
      this.game.announcePowerLoss();
      this.openDay();
    }
  }

  /**
   * Carries out and announces the night's deaths. Returns false when they
   * end the game.
   */
  revealNightDeaths() {
    this.closeDayVote();
    this.nightRevealed = true;
    // Announced even when nobody died, so phones drop yesterday's news
    this.game.announceDawn(this.game.processPendingDeaths());

    // Delegate the victory check so the segments manager records the
    // FINISHED state — a local checkIfWinner would end the game without
    // marking it finished, leaving game:restart permanently rejected.
    if (this.segmentsManager.isGameOver()) {
      return false;
    }

    this.game.renewCaptain();
    this.game.tellElderOfSpareLifeLoss();

    return true;
  }

  private getDebateMs() {
    const debateMs = resolveDebateMs(
      this.segmentsManager.getTimeLimits().debateMs
    );

    return debateMs !== null && Number.isFinite(debateMs) && debateMs > 0
      ? debateMs
      : null;
  }

  /** Whether the village debates for a set time before it votes. */
  hasDebate() {
    return this.getDebateMs() !== null;
  }

  /**
   * Opens the vote for everyone at once, or the debate if the room gives it a
   * time: the narrator then calls for the vote when it is up.
   */
  openDay() {
    const debateMs = this.getDebateMs();

    // Someone may have left for good since the dawn was told
    if (debateMs === null || this.game.isVotePointless()) {
      this.startDayVote();

      return;
    }

    this.discussionOpen = true;
    this.io.emit('game:countdown', 'DAY-DISCUSSION', debateMs);
    this.discussionEndsAt = Date.now() + debateMs;
    this.discussionTimer = setTimeout(() => {
      this.discussionTimer = null;
      this.segmentsManager.callVote().catch((error) => {
        this.game.record.failed('calling the vote failed', error);
        this.startDayVote();
      });
    }, debateMs);
    this.discussionTimer.unref?.();
  }

  /**
   * Stops the clock of the debate: it is up to the caller to call the vote.
   * False when there is no debate, or when its time was up already.
   */
  stopDebateTimer() {
    if (!this.discussionTimer) {
      return false;
    }

    clearTimeout(this.discussionTimer);
    this.discussionTimer = null;

    return true;
  }

  /**
   * Open the day vote: ends the discussion window. Idempotent. It stays open
   * until every living player who is there, and may vote, has voted.
   */
  startDayVote() {
    if (this.dayVotingOpen || !this.segmentsManager.isCurrentSegment('DAY')) {
      return;
    }

    this.endDiscussion();
    this.dayVotingOpen = true;

    if (this.game.isVotePointless()) {
      console.log('☀ Nobody can vote today');
    } else if (this.game.isVoteLimited()) {
      for (const voter of this.game.getVoters()) {
        this.io.to(voter.getSocketId()).emit('day:voting-phase-start');
      }
    } else {
      this.io.emit('day:voting-phase-start');
    }

    this.io.emit(
      'game:countdown',
      'DAY',
      this.segmentsManager.getRemainingDeadlineMs()
    );
    this.onVoteOpened();
  }

  isDayVotingOpen() {
    return this.dayVotingOpen;
  }

  isDiscussionActive() {
    return this.discussionOpen;
  }

  /** Null when there is no debate. */
  getDiscussionRemainingMs() {
    return this.discussionEndsAt === null
      ? null
      : Math.max(0, this.discussionEndsAt - Date.now());
  }

  closeDayVote() {
    this.endDiscussion();
    this.dayVotingOpen = false;
  }

  private endDiscussion() {
    this.discussionOpen = false;

    this.stopDebateTimer();
    this.discussionEndsAt = null;
  }
}
