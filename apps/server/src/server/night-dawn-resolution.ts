import { Deferred, Effect } from 'effect';
import type { Game } from '@/core/game';
import type { Player } from '@/core/player';
import type { Clip } from '@/segments/clips';
import type { SegmentsManager } from '@/segments/segments-manager';
import type { Broadcaster } from '@/server/broadcaster';
import { tellDeaths } from '@/server/death-story';

/**
 * Resolves the night/dawn death flow as one linear Effect program:
 * the dawn reveal of queued night deaths, a dead lover's partner
 * dying of grief, and a dead hunter's revenge shot — which parks on
 * a Deferred until the socket handler feeds the pick in through
 * submitHunterPick.
 *
 * Unlike the day-vote flow, deaths here stay queued until
 * GameActions.revealNightDeaths() → Game.processPendingDeaths() runs
 * them; the resolution only queues, plays audio, pauses for the pick,
 * and then reveals the deaths and opens the day.
 */
export class NightDawnResolution {
  private pendingHunterPick: Deferred.Deferred<string | null> | null = null;
  /** The hunter was asked for a target this dawn (he shoots only once). */
  private hunterHadHisShot = false;
  /** Whom he shot. */
  private hunterTarget: Player | null = null;
  /** Whose cards the narrator has turned over this dawn. */
  private readonly revealed = new Set<Player>();

  constructor(
    private readonly game: Game,
    private readonly segmentsManager: SegmentsManager,
    private readonly io: Broadcaster
  ) {}

  /**
   * Kick off the dawn resolution as a background promise. It runs as
   * part of the current segment: a reset or the game ending interrupts
   * it, pending pick included, while the DAY deadline waits for it.
   */
  run(): Promise<void> {
    this.hunterHadHisShot = false;
    this.hunterTarget = null;
    this.revealed.clear();

    return this.segmentsManager.runResolution(this.resolveDawn());
  }

  /**
   * Called by the hunter socket handler. Returns false when no night
   * resolution is waiting on a pick, so the caller can log a warning.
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

  private resolveDawn(): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      const audioManager = this.segmentsManager.audioManager;
      const specialScenarios = this.segmentsManager.specialScenarios;

      // Branch A — hunter is in the death queue
      if (this.isHunterToShoot()) {
        const hunter = this.game.getSpecialRolePlayer('HUNTER');

        if (!hunter) {
          throw new Error(
            'tried to play hunter segment but hunter player not found'
          );
        }

        const partner = this.game.getPartner(hunter);

        if (partner?.isAlive) {
          // A partner the night already struck keeps their own cause
          if (!this.game.isInDeathQueue(partner.getSocketId())) {
            this.game.addPartnerSuicide(
              hunter.getSocketId(),
              partner.getSocketId()
            );
          }

          yield* specialScenarios.hunterIsLover();
        } else {
          // The dead may be a couple he is not part of too
          if (!partner && this.game.isOneOfLoversInDeathQueue()) {
            yield* audioManager.playLoverAudio();
            yield* specialScenarios.tellOtherDeaths();
          } else {
            yield* audioManager.playSegmentAudio('DAY', true);
          }

          yield* audioManager.playHunterAudio();
        }

        yield* this.hunterPickAndContinue();

        return;
      }

      // Branch B/C — a lover is in the death queue
      if (this.game.isOneOfLoversInDeathQueue()) {
        if (this.game.isPartnerHunter() && !this.game.arePowersLost()) {
          // Branch B — surviving partner is the hunter
          yield* specialScenarios.partnerIsHunter();
          yield* this.hunterPickAndContinue();

          return;
        }

        // Branch C — lover died, partner is not the hunter
        yield* audioManager.playLoverAudio();
        yield* specialScenarios.tellOtherDeaths();
        yield* this.startDay('day/debate-begins');

        return;
      }

      // Branch D — no special deaths
      yield* audioManager.playSegmentAudio('DAY', true);
      yield* this.startDay('day/debate-begins');
    });
  }

  /** The night doomed the hunter, and he still has his last shot. */
  private isHunterToShoot() {
    return !this.game.arePowersLost() && this.game.hunterIsInDeathQueue();
  }

  private findUnrevealed() {
    return this.game
      .getNightDead()
      .filter((player) => !this.revealed.has(player));
  }

  /**
   * Turns over the cards of the night's dead and carries out their deaths,
   * which may end the game, then opens the vote, or first the debate with
   * `debateClip` if it has a limit. A player who left for good while the dawn
   * was narrated may have doomed the hunter meanwhile: he still gets his shot.
   */
  private startDay(debateClip: Clip): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      const gameActions = this.segmentsManager.getGameActions();

      // Someone may leave for good while the narrator talks
      while (true) {
        if (!this.hunterHadHisShot && this.isHunterToShoot()) {
          yield* this.segmentsManager.audioManager.playSecondLoverIsHunterAudio();
          yield* this.hunterPickAndContinue();

          return;
        }

        const dead = this.findUnrevealed();
        const story = tellDeaths(this.game, dead, this.hunterTarget);

        if (!story) {
          break;
        }

        for (const player of dead) {
          this.revealed.add(player);
        }

        yield* this.segmentsManager.audioManager.playReveal(story);
      }

      if (!gameActions.revealNightDeaths()) {
        return;
      }

      if (this.game.announcePowerLoss()) {
        yield* this.segmentsManager.audioManager.playAudio(
          'elder/powers-are-lost'
        );
      }

      yield* this.announceDay(debateClip);
      gameActions.openDay();
    });
  }

  /** What comes next, and who alone may vote if the scapegoat chose. */
  private announceDay(debateClip: Clip): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      const audioManager = this.segmentsManager.audioManager;
      const isVotePointless = this.game.isVotePointless();

      if (this.segmentsManager.getGameActions().hasDebate()) {
        yield* audioManager.playAudio(debateClip);
      } else if (!isVotePointless) {
        yield* audioManager.playAudio('day/vote-begins');
      }

      if (this.game.isVoteLimited() && !isVotePointless) {
        yield* audioManager.playAudio('day/only-the-chosen-vote');
      }
    });
  }

  /**
   * Steps shared by every branch the hunter dies in: pause for the
   * hunter's pick, run post-pick consequences, then start the day.
   */
  private hunterPickAndContinue(): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      this.game.updateHunterPlayerList();
      this.hunterHadHisShot = true;

      // Pause until the socket handler feeds in the pick
      const targetSid = yield* this.awaitHunterPick();

      const target =
        targetSid === null
          ? undefined
          : this.game.getPlayerBySocketId(targetSid);

      if (targetSid === null || !target?.isAlive) {
        console.warn('Night-dawn hunter took no shot — no revenge kill');
        yield* this.startDay('day/debate-begins-after-hunter');

        return;
      }

      // Post-pick consequences
      this.game.killHunterRevenge(targetSid);
      this.hunterTarget = target;

      const partner = this.game.getPartner(target);

      if (
        partner?.isAlive &&
        !this.game.isInDeathQueue(partner.getSocketId())
      ) {
        this.game.addPartnerSuicide(targetSid, partner.getSocketId());
        yield* this.segmentsManager.audioManager.playHunterKilledLover();
      } else {
        yield* this.segmentsManager.audioManager.playShotAudio();
      }

      yield* this.startDay('day/debate-begins-after-hunter');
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
}
