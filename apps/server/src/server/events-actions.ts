import type { Game } from '@/core/game';
import type { Player } from '@/core/player';
import type { SegmentsManager } from '@/segments/segments-manager';
import type { Broadcaster } from '@/server/broadcaster';
import { DayVoteResolution } from '@/server/day-vote-resolution';

export class EventsActions {
  private readonly game: Game;
  private readonly segmentsManager: SegmentsManager;
  private readonly dayVoteResolution: DayVoteResolution;

  constructor(game: Game, segmentsManager: SegmentsManager, io: Broadcaster) {
    this.game = game;
    this.segmentsManager = segmentsManager;
    this.dayVoteResolution = new DayVoteResolution(game, segmentsManager, io);
    segmentsManager.getGameActions().onVoteOpened = () => {
      this.tryCompleteDayVote().catch((error) => {
        this.game.record.failed('opening the vote failed', error);
      });
    };
  }

  /**
   * Routes a hunter pick to whichever resolution is paused waiting for
   * it. Returns false when neither is waiting.
   */
  submitHunterPick(targetSid: string) {
    return (
      this.dayVoteResolution.submitHunterPick(targetSid) ||
      this.segmentsManager.nightDawnResolution.submitHunterPick(targetSid)
    );
  }

  giveUpHunterPick() {
    this.dayVoteResolution.giveUpHunterPick();
    this.segmentsManager.nightDawnResolution.giveUpHunterPick();
  }

  /** Is any resolution currently paused waiting on a hunter pick? */
  hasPendingHunterPick() {
    return (
      this.dayVoteResolution.hasPendingPick() ||
      this.segmentsManager.nightDawnResolution.hasPendingPick()
    );
  }

  isCaptainDeciding() {
    return this.dayVoteResolution.isCaptainDeciding();
  }

  getCaptainTargets(player: Player) {
    return this.dayVoteResolution.getCaptainTargets(player);
  }

  submitCaptainPick(targetSid: string) {
    return this.dayVoteResolution.submitCaptainPick(targetSid);
  }

  refreshCaptainDecision() {
    this.dayVoteResolution.refreshCaptainDecision();
  }

  isScapegoatChoosing() {
    return this.dayVoteResolution.isScapegoatChoosing();
  }

  getScapegoatTargets(player: Player) {
    return this.dayVoteResolution.getScapegoatTargets(player);
  }

  submitScapegoatPick(voterSids: readonly string[]) {
    return this.dayVoteResolution.submitScapegoatPick(voterSids);
  }

  refreshScapegoatChoice() {
    this.dayVoteResolution.refreshScapegoatChoice();
  }

  setWaitBeforeNight(isOn: boolean) {
    this.dayVoteResolution.waitsBeforeNight = isOn;
  }

  getNightWaitNames() {
    return this.dayVoteResolution.getNightWaitNames();
  }

  submitReadyForNight(player: Player) {
    this.dayVoteResolution.submitReadyForNight(player);
  }

  refreshNightWait() {
    this.dayVoteResolution.refreshNightWait();
  }

  /**
   * A player left for good (their death is already recorded) while the
   * village was debating or voting: their lover follows them, and the vote
   * may now be complete.
   */
  async resolveDayDeparture(player: Player) {
    await this.dayVoteResolution.runDeparture(player);

    if (this.segmentsManager.isCurrentSegment('DAY')) {
      await this.tryCompleteDayVote();
    }
  }

  /** Direct entry into the elimination chain, used by mock scenarios. */
  resolveDayVote(player: Player) {
    return this.dayVoteResolution.run(player);
  }

  handleWerewolfVote(werewolfSid: string, targetSid: string) {
    this.game.handleWerewolfVote(werewolfSid, targetSid);
    this.tryCompleteWerewolfVote();
  }

  /**
   * Finish the werewolf phase when every required (living, connected)
   * werewolf has voted for the same target. Also called when a werewolf
   * disconnects or dies, since that can be the event that completes the
   * vote. Returns whether the phase completed.
   */
  tryCompleteWerewolfVote() {
    if (!this.game.hasAllWerewolvesAgreed()) {
      return false;
    }

    // No votes at all (e.g. every wolf is gone): leave it to the segment
    // deadline rather than resolving a night with no victim
    if (!this.game.getWerewolfTarget()) {
      return false;
    }

    this.game.handleAllWerewolvesAgree();
    this.segmentsManager.finishSegment();

    return true;
  }

  /**
   * Records a vote and resolves the day once it was the last one. Returns
   * false when the vote was refused (either player is dead, pardoned or
   * unknown, or the scapegoat did not choose the voter).
   */
  async handleDayVote(voterSid: string, targetPlayer: string) {
    const voter = this.game.getPlayerBySocketId(voterSid);

    if (!voter || !this.game.mayVote(voter)) {
      console.warn(
        `day:player-voted rejected from ${voterSid} (voter not alive or not allowed)`
      );

      return false;
    }

    const target = this.game.getPlayerBySocketId(targetPlayer);

    if (!target?.canVoteByDay) {
      console.warn(
        `day:player-voted rejected: target ${targetPlayer} not alive, pardoned or not found`
      );

      return false;
    }

    this.game.handleDayVote(voterSid, targetPlayer);
    await this.tryCompleteDayVote();

    return true;
  }

  /**
   * Shows the day vote as it stands while it is open. Once it closes, the last
   * one stays until the night or the end of the game.
   */
  refreshVoteBoard() {
    if (this.segmentsManager.getGameActions().isDayVotingOpen()) {
      this.segmentsManager.audioManager.showVotes(this.game.getVoteBoard());
    }
  }

  /**
   * Resolve the day vote when every required (living, connected) player
   * has voted, or nobody can (any more). Also called when a player
   * disconnects, since that can be the event that completes the vote. The
   * vote closes right then: the resolution narrates for a while, and nothing
   * in the meantime may resolve the same votes again.
   */
  async tryCompleteDayVote() {
    const gameActions = this.segmentsManager.getGameActions();
    this.refreshVoteBoard();

    // Nothing left to debate either: the day ends as if its time was up
    if (this.game.isVotePointless() && gameActions.stopDebateTimer()) {
      await this.segmentsManager.callVote();

      return;
    }

    if (gameActions.isDayVotingOpen() && this.game.isVotePointless()) {
      gameActions.closeDayVote();
      await this.dayVoteResolution.runWithoutVoters();

      return;
    }

    if (
      !(
        gameActions.isDayVotingOpen() &&
        this.game.hasAllPlayersVoted() &&
        this.game.hasAnyDayVote()
      )
    ) {
      return;
    }

    gameActions.closeDayVote();

    const result = this.game.getDayVoteResult();

    if (result.kind === 'tie') {
      const names = result.tiedPlayers.map((player) => player.getName());
      console.log(`☀ Day vote tie between: ${names.join(', ')}`);
      await this.dayVoteResolution.runTie(result.tiedPlayers);

      return;
    }

    await this.dayVoteResolution.run(result.player);
  }
}
