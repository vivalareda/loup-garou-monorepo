import type { DeathCause } from '@repo/types';
import { Deferred, Effect } from 'effect';
import type { Game } from '@/core/game';
import type { Player } from '@/core/player';
import { resolveMs } from '@/resolve-ms';
import type { Clip } from '@/segments/clips';
import { pause } from '@/segments/pause';
import type { SegmentsManager } from '@/segments/segments-manager';
import type { Broadcaster } from '@/server/broadcaster';

/**
 * Silence after the narrator asks for the name of whoever was voted out: a
 * recording can't say it, so the table does.
 */
const resolveVerdictPauseMs = () => resolveMs('VERDICT_PAUSE_MS', 4000);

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

    try {
      await this.segmentsManager.runResolution(
        Effect.gen({ self: this }, function* () {
          yield* this.resolveDepartures();
          this.segmentsManager.isGameOver();
        })
      );
    } finally {
      // Interrupted by a reset or the end of the game or day
      this.departed = this.departed.filter((other) => other !== player);
    }
  }

  /** The vote ended in a tie: nobody dies of it, and the night begins. */
  runTie(tiedPlayerNames: string[]) {
    return this.segmentsManager.runResolution(
      Effect.gen({ self: this }, function* () {
        this.game.clearDayVotes();
        this.game.announceDayVoteTie(tiedPlayerNames);
        yield* this.play('day/nobody-is-executed');
        yield* this.endDay();
      })
    );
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
      yield* this.resolveDepartures();

      if (!this.segmentsManager.isGameOver()) {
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
        this.killPlayer(votedPlayer, 'DAY_VOTE');
        yield* this.play('day/someone-is-condemned');
        yield* pause(resolveVerdictPauseMs());
        yield* this.resolveConsequences(votedPlayer);
      }

      yield* this.endDay();
    });
  }

  /**
   * A player just died during the day: their lover dies of grief, and if
   * any of the dead was the hunter he takes a revenge shot — recursively,
   * since the revenge target can itself be a lover.
   */
  private resolveConsequences(
    dead: Player,
    diedOfGrief = false
  ): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      const partner = this.game.isPlayerLover(dead)
        ? this.game.getPartner(dead)
        : undefined;

      if (partner?.isAlive) {
        yield* this.play('day/victim-had-a-lover');
        this.killPlayer(partner, 'PARTNER_SUICIDE');
        yield* this.resolveConsequences(partner, true);
      }

      // A hunter who left the game has nobody holding the phone to shoot
      if (dead.getRole() === 'HUNTER' && !dead.hasLeft) {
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
          yield* this.resolveConsequences(target);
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
