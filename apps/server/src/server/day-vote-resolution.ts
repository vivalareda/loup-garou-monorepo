import type { DeathCause, PlayerListItem } from '@repo/types';
import { Deferred, Effect } from 'effect';
import type { Game } from '@/core/game';
import type { Player } from '@/core/player';
import { resolveMs } from '@/resolve-ms';
import type { Clip } from '@/segments/clips';
import { pause } from '@/segments/pause';
import type { SegmentsManager } from '@/segments/segments-manager';
import type { Broadcaster } from '@/server/broadcaster';
import { tellDeaths } from '@/server/death-story';

/**
 * Silence after each death of the day, before the story goes on: a
 * recording can't say the name, so the table does.
 */
const resolveVerdictPauseMs = () => resolveMs('VERDICT_PAUSE_MS', 4000);

/** A tie the captain is asked to settle. */
type CaptainDecision = {
  captain: Player;
  /** Who they choose among: the tied players, themself left out. */
  accused: readonly Player[];
  pick: Deferred.Deferred<Player | null>;
};

/** The scapegoat, asked who may vote tomorrow. */
type ScapegoatChoice = {
  scapegoat: Player;
  /** Nobody when they leave the game before choosing. */
  pick: Deferred.Deferred<readonly Player[]>;
};

/** The day is over, but the living may still be talking about it. */
type NightWait = {
  /** Those who said they are ready to sleep. */
  ready: Set<Player>;
  /** Ends the wait: everyone is ready, or someone left for good. */
  over: Deferred.Deferred<void>;
};

/** Who fell since the vote, and whom the hunter shot. */
type Fallen = { cast: Player[]; target: Player | null };

/**
 * Resolves everything that follows a day-vote elimination as one linear
 * Effect program: the elimination itself, a lover dying of grief, a dead
 * hunter's revenge shot, and any chain of those.
 *
 * When the hunter needs to pick a revenge target the program parks on a
 * Deferred until the socket handler feeds the pick in through
 * submitHunterPick — the "are we mid day-vote?" context lives in the
 * program's position, not in flags spread across handlers.
 */
export class DayVoteResolution {
  private pendingHunterPick: Deferred.Deferred<string | null> | null = null;
  private captainDecision: CaptainDecision | null = null;
  private scapegoatChoice: ScapegoatChoice | null = null;
  private nightWait: NightWait | null = null;
  /** Whether the room lets everyone talk until they are ready for the night. */
  waitsBeforeNight = true;
  /** Players gone for good today whose death is still to be followed up. */
  private departed: Player[] = [];

  constructor(
    private readonly game: Game,
    private readonly segmentsManager: SegmentsManager,
    private readonly io: Broadcaster
  ) {}

  /**
   * Called by the hunter socket handler. Returns false when no day-vote
   * resolution is waiting on a pick, so the caller can fall back to the
   * night-death hunter flow.
   */
  submitHunterPick(targetSid: string) {
    const pick = this.pendingHunterPick;

    if (!pick) {
      return false;
    }

    this.pendingHunterPick = null;
    Deferred.doneUnsafe(pick, Effect.succeed(targetSid));

    return true;
  }

  /** The hunter's phone is gone for good: nobody is left to shoot. */
  giveUpHunterPick() {
    if (this.pendingHunterPick) {
      Deferred.doneUnsafe(this.pendingHunterPick, Effect.succeed(null));
    }
  }

  hasPendingPick() {
    return this.pendingHunterPick !== null;
  }

  isCaptainDeciding() {
    return this.captainDecision !== null;
  }

  /** Who `player` may eliminate now, if they are the captain deciding a tie. */
  getCaptainTargets(player: Player): PlayerListItem[] | null {
    const decision = this.captainDecision;

    return decision?.captain === player
      ? this.livingAccused(decision).map((accused) =>
          accused.getPlayerForClient()
        )
      : null;
  }

  /** The captain chose. False when the target is not theirs to eliminate. */
  submitCaptainPick(targetSid: string) {
    const decision = this.captainDecision;

    const target =
      decision &&
      this.livingAccused(decision).find(
        (accused) => accused.getSocketId() === targetSid
      );

    if (!target) {
      return false;
    }

    this.endCaptainDecision(target);

    return true;
  }

  /**
   * Someone left for good or came back on another socket, which may change
   * whom the captain chooses among: asks them again, or gives up when there is
   * nobody left to choose, no captain, or only werewolves with the pardoned
   * idiot.
   */
  refreshCaptainDecision() {
    const decision = this.captainDecision;

    if (!decision) {
      return;
    }

    if (
      this.game.getCaptain() !== decision.captain ||
      this.livingAccused(decision).length === 0 ||
      this.game.areWerewolvesAloneWithIdiot()
    ) {
      this.endCaptainDecision(null);

      return;
    }

    this.askCaptain(decision);
  }

  private endCaptainDecision(target: Player | null) {
    if (this.captainDecision) {
      Deferred.doneUnsafe(this.captainDecision.pick, Effect.succeed(target));
      this.captainDecision = null;
    }
  }

  private livingAccused({ accused }: CaptainDecision) {
    return accused.filter((player) => player.isAlive);
  }

  private askCaptain(decision: CaptainDecision) {
    this.io.to(decision.captain.getSocketId()).emit(
      'captain:pick-required',
      this.livingAccused(decision).map((accused) =>
        accused.getPlayerForClient()
      )
    );
  }

  isScapegoatChoosing() {
    return this.scapegoatChoice !== null;
  }

  /** Who `player` may let vote tomorrow, if they are the scapegoat choosing. */
  getScapegoatTargets(player: Player): PlayerListItem[] | null {
    const choice = this.scapegoatChoice;

    return choice?.scapegoat === player
      ? this.possibleVoters(choice).map((voter) => voter.getPlayerForClient())
      : null;
  }

  /** The scapegoat chose. False unless it is one or more of their targets. */
  submitScapegoatPick(voterSids: readonly string[]) {
    const choice = this.scapegoatChoice;

    const voters = choice
      ? this.possibleVoters(choice).filter((voter) =>
          voterSids.includes(voter.getSocketId())
        )
      : [];

    if (voters.length === 0 || voters.length < new Set(voterSids).size) {
      return false;
    }

    this.endScapegoatChoice(voters);

    return true;
  }

  /**
   * Someone left for good or came back on another socket: asks the scapegoat
   * again among those who are there, or gives up when they left themself.
   */
  refreshScapegoatChoice() {
    const choice = this.scapegoatChoice;

    if (!choice) {
      return;
    }

    const { scapegoat } = choice;
    const voters = this.possibleVoters(choice);

    if (!scapegoat.isAlive || voters.length === 0) {
      this.endScapegoatChoice([]);

      return;
    }

    this.io.to(scapegoat.getSocketId()).emit(
      'scapegoat:pick-required',
      voters.map((voter) => voter.getPlayerForClient())
    );
  }

  private possibleVoters({ scapegoat }: ScapegoatChoice) {
    return this.game
      .getAlivePlayers()
      .filter((player) => player.canVoteByDay && player !== scapegoat);
  }

  private endScapegoatChoice(voters: readonly Player[]) {
    if (this.scapegoatChoice) {
      Deferred.doneUnsafe(this.scapegoatChoice.pick, Effect.succeed(voters));
      this.scapegoatChoice = null;
    }
  }

  /**
   * The names of those the night waits for, or null when it doesn't wait. As
   * for a vote, not for whoever is disconnected, until they come back.
   */
  getNightWaitNames() {
    return this.nightWait
      ? this.unready(this.nightWait).map((player) => player.getName())
      : null;
  }

  /** `player` is ready for the night. Ignored unless it waits for them. */
  submitReadyForNight(player: Player) {
    if (this.nightWait && player.isAlive) {
      this.nightWait.ready.add(player);
      this.refreshNightWait();
    }
  }

  /** Someone got ready, dropped or came back: tells everyone who is left. */
  refreshNightWait() {
    const wait = this.nightWait;

    if (!wait) {
      return;
    }

    const unready = this.unready(wait);

    this.io.emit(
      'day:night-waits-for',
      unready.map((player) => player.getName())
    );

    // With every phone away, wait for one to come back
    const isAnyoneThere = this.game
      .getAlivePlayers()
      .some((player) => player.isConnected);

    if (unready.length === 0 && isAnyoneThere) {
      Deferred.doneUnsafe(wait.over, Effect.void);
    }
  }

  private unready({ ready }: NightWait) {
    return this.game
      .getAlivePlayers()
      .filter((player) => player.isConnected && !ready.has(player));
  }

  /**
   * Leaves the village all the time it wants to talk about its day: the night
   * begins once every living player is ready. Whoever leaves for good meanwhile
   * is followed up at once, without asking the others again. Where the room
   * turned that off, the night doesn't wait.
   */
  private awaitVillageReady(): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      const ready = new Set<Player>();

      do {
        yield* this.resolveDepartures();

        if (!this.waitsBeforeNight || this.segmentsManager.isGameOver()) {
          return;
        }

        const over = yield* Deferred.make<void>();
        const wait = { ready, over };
        this.nightWait = wait;
        this.refreshNightWait();

        yield* Deferred.await(over).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              if (this.nightWait === wait) {
                this.nightWait = null;
              }
            })
          )
        );

        // Nobody can answer while the story of a lover left behind is told
        if (this.departed.some((player) => this.livingPartnerOf(player))) {
          this.io.emit('day:night-waits-for', []);
        }
      } while (this.departed.length > 0);
    });
  }

  private livingPartnerOf(player: Player) {
    const partner = this.game.isPlayerLover(player)
      ? this.game.getPartner(player)
      : undefined;

    return partner?.isAlive ? partner : undefined;
  }

  /**
   * The village voted `votedPlayer` out — run the full death chain. It
   * runs as part of the current segment: a reset or the game ending
   * interrupts it, pending pick included, while the DAY deadline waits
   * for it.
   */
  run(votedPlayer: Player) {
    return this.segmentsManager.runResolution(
      this.resolveElimination(votedPlayer)
    );
  }

  /**
   * `player` left the game for good during the day: whoever loved them
   * dies of grief, with the same chain as after a vote. The day goes on
   * unless that decides the game.
   */
  async runDeparture(player: Player) {
    this.departed.push(player);

    // Whoever loved them must not wait for the village to be ready
    if (this.nightWait) {
      Deferred.doneUnsafe(this.nightWait.over, Effect.void);
    }

    try {
      await this.segmentsManager.runResolution(
        Effect.gen({ self: this }, function* () {
          yield* this.resolveDepartures();

          if (!this.segmentsManager.isGameOver()) {
            this.game.renewCaptain();
          }
        })
      );
    } finally {
      // Interrupted by a reset or the end of the game or day
      this.departed = this.departed.filter((other) => other !== player);
    }
  }

  /**
   * The vote ended in a tie. While the scapegoat lives, they die of it instead
   * of the tied players. Else the captain settles it; without a captain, or if
   * they leave before choosing, nobody dies of it. Then the night begins.
   */
  runTie(tiedPlayers: readonly Player[]) {
    return this.segmentsManager.runResolution(
      Effect.gen({ self: this }, function* () {
        this.game.clearDayVotes();
        const scapegoat = this.game.getScapegoat();

        if (scapegoat) {
          yield* this.sacrifice(scapegoat, tiedPlayers);
          yield* this.endDay();

          return;
        }

        const captain = this.game.getCaptain();

        const condemned = captain
          ? yield* this.settleTie(tiedPlayers, captain)
          : null;

        // Someone who left meanwhile may have left the werewolves alone with
        // the pardoned idiot: they don't condemn one of their own
        if (condemned?.isAlive && !this.game.areWerewolvesAloneWithIdiot()) {
          yield* this.condemn(condemned);
        } else {
          this.game.announceDayVoteTie(tiedPlayers, null);
          yield* this.play('day/nobody-is-executed');
        }

        yield* this.endDay();
      })
    );
  }

  /** Nobody who may vote is left: nobody is executed, and the night begins. */
  runWithoutVoters() {
    this.game.record.note('no vote today, nobody has anyone to vote for');

    return this.segmentsManager.runResolution(
      Effect.gen({ self: this }, function* () {
        // Without a narrator, leave everyone time to read it on the phones
        yield* Effect.all(
          [this.play('day/nobody-is-executed'), pause(resolveVerdictPauseMs())],
          { concurrency: 'unbounded', discard: true }
        );
        yield* this.endDay();
      })
    );
  }

  /**
   * The scapegoat chooses who votes tomorrow, then dies, and whoever follows.
   * If they leave the game first, everybody votes tomorrow.
   */
  private sacrifice(
    scapegoat: Player,
    tiedPlayers: readonly Player[]
  ): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      this.game.announceScapegoat(tiedPlayers, scapegoat);
      // Without a narrator, leave everyone time to read it on the phones
      yield* Effect.all(
        [this.play('day/scapegoat-pays'), pause(resolveVerdictPauseMs())],
        { concurrency: 'unbounded', discard: true }
      );

      // Someone who left meanwhile may have decided the game
      if (this.segmentsManager.isGameOver()) {
        return;
      }

      const voters = yield* this.awaitScapegoatPick(scapegoat);

      if (voters.length > 0) {
        this.game.limitTomorrowsVote(voters);
      }

      if (scapegoat.isAlive) {
        this.killPlayer(scapegoat, 'SCAPEGOAT');
        yield* pause(resolveVerdictPauseMs());
        // `scapegoat-pays` turned their card over: only those of the others are left
        yield* this.resolveConsequences(scapegoat);
      }
    });
  }

  private awaitScapegoatPick(
    scapegoat: Player
  ): Effect.Effect<readonly Player[]> {
    return Effect.gen({ self: this }, function* () {
      const pick = yield* Deferred.make<readonly Player[]>();
      const choice = { scapegoat, pick };
      this.scapegoatChoice = choice;
      // They may have left while the narrator talked
      this.refreshScapegoatChoice();

      // They take all the time they need
      return yield* Deferred.await(pick).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            if (this.scapegoatChoice === choice) {
              this.scapegoatChoice = null;
            }
          })
        )
      );
    });
  }

  /**
   * The captain chooses whom of the tied players to eliminate. When tied too
   * they are spared, which already condemns the other one if there is only one.
   */
  private settleTie(
    tiedPlayers: readonly Player[],
    captain: Player
  ): Effect.Effect<Player | null> {
    return Effect.gen({ self: this }, function* () {
      const accused = tiedPlayers.filter((player) => player !== captain);
      const isCaptainTied = accused.length < tiedPlayers.length;

      this.game.announceDayVoteTie(tiedPlayers, captain);
      // Without a narrator there is only the phones' text, gone once someone
      // is eliminated: leave them time to read it
      yield* Effect.all(
        [
          this.play(
            isCaptainTied
              ? 'day/captain-is-spared'
              : 'day/captain-breaks-the-tie'
          ),
          pause(resolveVerdictPauseMs()),
        ],
        { concurrency: 'unbounded', discard: true }
      );

      if (isCaptainTied && accused.length === 1) {
        this.game.record.note(
          'the tied captain is spared, so the only other tied player is condemned',
          accused[0]?.getName()
        );

        return accused[0];
      }

      return yield* this.awaitCaptainPick(captain, accused);
    });
  }

  private awaitCaptainPick(
    captain: Player,
    accused: readonly Player[]
  ): Effect.Effect<Player | null> {
    return Effect.gen({ self: this }, function* () {
      const pick = yield* Deferred.make<Player | null>();
      const decision = { captain, accused, pick };
      this.captainDecision = decision;
      // Some of them may have left while the narrator talked
      this.refreshCaptainDecision();

      // The captain takes all the time they need
      return yield* Deferred.await(pick).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            if (this.captainDecision === decision) {
              this.captainDecision = null;
            }
          })
        )
      );
    });
  }

  /**
   * Follows up on those who left during the day. The vote's resolution does
   * it too before it ends the day: a departure waiting for its turn behind
   * that resolution would be dropped along with the day.
   */
  private resolveDepartures(): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      for (
        let player = this.departed.shift();
        player;
        player = this.departed.shift()
      ) {
        yield* this.resolveConsequences(player);
      }
    });
  }

  private endDay(): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      yield* this.awaitVillageReady();

      if (!this.segmentsManager.isGameOver()) {
        this.game.renewCaptain();

        // The resolution already told the story of this day — skip the
        // generic day end audio. Ending DAY interrupts this resolution.
        yield* Effect.promise(() =>
          this.segmentsManager.advanceSegment({ playEndAudio: false })
        );
      }
    });
  }

  private resolveElimination(votedPlayer: Player): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      // "The village has spoken"
      yield* this.play('day/village-has-voted');

      this.game.clearDayVotes();

      // They may have left for good, or died of grief, since the vote
      if (votedPlayer.isAlive) {
        yield* this.condemn(votedPlayer);
      }

      yield* this.endDay();
    });
  }

  /** Eliminates `player`, whose name the table says, and whoever follows. */
  private condemn(player: Player): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      if (player.getRole() === 'VILLAGE_IDIOT' && !this.game.arePowersLost()) {
        yield* this.play('day/idiot-is-pardoned');

        // The phones don't give away what the narrator is about to say. They
        // may have left for good meanwhile
        if (player.isAlive) {
          this.game.pardonIdiot(player);
        }

        yield* pause(resolveVerdictPauseMs());

        return;
      }

      this.killPlayer(player, 'DAY_VOTE');
      yield* this.play('day/someone-is-condemned');
      yield* pause(resolveVerdictPauseMs());
      yield* this.resolveConsequences(player, [player]);
    });
  }

  /**
   * `dead` died during the day: whoever loved them or gets shot follows. Only
   * then do the cards turn over: those of `cast`, who fell already, and theirs.
   */
  private resolveConsequences(
    dead: Player,
    cast: readonly Player[] = []
  ): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      const fallen: Fallen = { cast: [...cast], target: null };
      yield* this.followUp(dead, fallen);
      const story = tellDeaths(this.game, fallen.cast, fallen.target);

      if (story) {
        yield* this.segmentsManager.audioManager.playReveal(story);
      }

      // Once the elder's card is up; a finished game has no powers to lose
      if (this.game.checkIfWinner() === null && this.game.announcePowerLoss()) {
        // As for a tie: without a narrator, leave them time to read it
        yield* Effect.all(
          [this.play('elder/powers-are-lost'), pause(resolveVerdictPauseMs())],
          { concurrency: 'unbounded', discard: true }
        );
      }
    });
  }

  /**
   * The lover of `dead` dies of grief, and if any of the dead was the hunter
   * he takes a revenge shot — recursively, since the revenge target can itself
   * be a lover. Adds them to `fallen`.
   */
  private followUp(
    dead: Player,
    fallen: Fallen,
    diedOfGrief = false
  ): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      const partner = this.livingPartnerOf(dead);

      if (partner) {
        yield* this.play('day/victim-had-a-lover');
        this.killPlayer(partner, 'PARTNER_SUICIDE');
        fallen.cast.push(partner);
        yield* pause(resolveVerdictPauseMs());
        yield* this.followUp(partner, fallen, true);
      }

      // A hunter who left the game has nobody holding the phone to shoot
      if (
        dead.getRole() === 'HUNTER' &&
        !dead.hasLeft &&
        !this.game.arePowersLost()
      ) {
        yield* this.play(
          diedOfGrief
            ? 'day/grieving-lover-is-hunter'
            : 'day/hunter-takes-last-shot'
        );

        const targetSid = yield* this.awaitHunterPick();

        if (targetSid === null) {
          return;
        }

        const target = this.game.getPlayerBySocketId(targetSid);

        if (target?.isAlive) {
          this.killPlayer(target, 'HUNTER_REVENGE');
          fallen.cast.push(target);
          fallen.target = target;
          yield* this.segmentsManager.audioManager.playShotAudio();
          yield* pause(resolveVerdictPauseMs());
          yield* this.followUp(target, fallen);
        }
      }
    });
  }

  private awaitHunterPick(): Effect.Effect<string | null> {
    return Effect.gen({ self: this }, function* () {
      const hunter = this.game.getSpecialRolePlayer('HUNTER');
      const targets = this.game.getHunterTargets();

      // Nobody to ask, or nobody left to shoot
      if (!hunter || hunter.hasLeft || targets.length === 0) {
        return null;
      }

      const pick = yield* Deferred.make<string | null>();
      this.pendingHunterPick = pick;
      this.io.to(hunter.getSocketId()).emit('hunter:pick-required', targets);

      // He takes all the time he needs
      return yield* Deferred.await(pick).pipe(
        // Picked, given up or interrupted: the pick is no longer pending.
        // A newer pick may be pending by now, so only clear our own
        Effect.ensuring(
          Effect.sync(() => {
            if (this.pendingHunterPick === pick) {
              this.pendingHunterPick = null;
            }
          })
        )
      );
    });
  }

  private killPlayer(player: Player, cause: DeathCause) {
    // They may have left for good while the narrator told their story
    if (!player.isAlive) {
      return;
    }

    // Someone who left may have queued this same death for the next dawn
    this.game.removePendingDeath(player.getSocketId());
    this.game.losePowersIfElder(player, cause);
    this.game.handlePlayerDeath(player);
    this.game.announceDayDeath(player, cause);

    // Someone who left took their lover along while the village votes:
    // whoever voted for the lover must pick someone else
    if (this.segmentsManager.getGameActions().isDayVotingOpen()) {
      for (const voterSid of this.game.removeVotesAgainst(
        player.getSocketId()
      )) {
        this.io.to(voterSid).emit('day:voting-phase-start');
      }
    }
  }

  private play(file: Clip) {
    return this.segmentsManager.audioManager.playAudio(file);
  }
}
