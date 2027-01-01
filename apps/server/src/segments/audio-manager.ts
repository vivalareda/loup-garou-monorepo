import type { SegmentType, VoteBoard, WinningFaction } from '@repo/types';
import { Effect, Semaphore } from 'effect';
import type { DeathManager } from '@/core/death-manager';
import type { DeathStory } from '@/server/death-story';
import { type Clip, SHORT_CLIPS } from './clips';
import { type DeadCard, type Narrator, silentNarrator } from './narrator';

/**
 * Narration as Effects: a sequence of clips runs one clip after the
 * other, and interrupting the fiber that runs it (its segment ended, the
 * game finished or was reset) stops it before the next clip.
 */
export class AudioManager {
  deathManager: DeathManager;
  private readonly narrator: Narrator;
  /** Held while a clip is heard: the narrator says one thing at a time. */
  private readonly speaker = Semaphore.makeUnsafe(1);
  /** The table heard the full lines already: see SHORT_CLIPS. */
  isBrief = false;

  constructor(deathManager: DeathManager, narrator: Narrator = silentNarrator) {
    this.deathManager = deathManager;
    this.narrator = narrator;
  }

  /** Night falls and the whole village closes its eyes. */
  playNightfallAudio() {
    return this.playAudio('night/village-falls-asleep');
  }

  getSegmentStartAudio(segment: Exclude<SegmentType, 'HUNTER'>) {
    switch (segment) {
      case 'CUPID':
        return 'cupid/wakes-up';
      case 'LOVERS':
        return 'lovers/wake-up';
      case 'SEER':
        return 'seer/wakes-up';
      case 'GUARD':
        return 'guard/wakes-up';
      case 'WEREWOLF':
        return 'werewolves/wake-up';
      case 'WITCH-HEAL':
        return 'witch/wakes-up-to-a-victim';
      case 'WITCH-POISON':
        return 'witch/has-a-potion-left';
      case 'DAY':
        return this.getDeathAnnouncementAudio();
      default:
        throw new Error(
          `No start audio defined for segment: ${segment satisfies never}`
        );
    }
  }

  getSegmentEndAudio(segment: Exclude<SegmentType, 'HUNTER'>) {
    switch (segment) {
      case 'CUPID':
        return 'cupid/falls-asleep';
      case 'LOVERS':
        return 'lovers/fall-asleep';
      case 'SEER':
        return 'seer/falls-asleep';
      case 'GUARD':
        return 'guard/falls-asleep';
      case 'WEREWOLF':
        return 'werewolves/fall-asleep';
      case 'WITCH-HEAL':
      case 'WITCH-POISON':
        return 'witch/falls-asleep';
      case 'DAY':
        return 'day/village-has-voted';
      default:
        throw new Error(
          `No start audio defined for segment: ${segment satisfies never}`
        );
    }
  }

  getDeathAnnouncementAudio() {
    // Phones don't show who died: the table only learns how many from this
    switch (this.deathManager.getDeathsToTell().size) {
      case 0:
        return 'dawn/nobody-died';
      case 1:
        return 'dawn/someone-died';
      case 2:
        return 'dawn/two-died';
      default:
        return 'dawn/many-died';
    }
  }

  /** The witch has nobody to heal tonight: she only wakes up to poison. */
  playWitchWakesUpToPoisonAudio() {
    return this.playAudio('witch/wakes-up-with-a-potion-left');
  }

  playVillagersWonAudio() {
    return this.playAudio('end/villagers-won');
  }

  playWerewolvesWonAudio() {
    return this.playAudio('end/werewolves-won');
  }

  playSegmentAudio(segment: SegmentType, isStarting: boolean) {
    return Effect.gen({ self: this }, function* () {
      // The hunter's pick has no clips of its own: the resolution it
      // happens in tells the story
      if (segment === 'HUNTER') {
        return;
      }

      if (!isStarting) {
        yield* this.playAudio(this.getSegmentEndAudio(segment));

        return;
      }

      switch (segment) {
        case 'LOVERS':
          // Dont wait for the audio to finish if it's the lovers segment.
          // It starts right away, as a child of the caller's fiber, so it
          // can't begin after its segment ended
          yield* Effect.forkChild(
            this.playAudio(this.getSegmentStartAudio(segment)),
            { startImmediately: true }
          );
          break;
        case 'DAY':
          yield* this.playAudio('dawn/village-wakes-up');
          yield* this.playAudio(this.getDeathAnnouncementAudio());
          break;
        default:
          yield* this.playAudio(this.getSegmentStartAudio(segment));
      }
    });
  }

  /** Turns over the cards of `cast` while `clip` tells who they were. */
  playReveal({ clip, cast }: DeathStory) {
    return this.playAudio(
      clip,
      cast.map((player) => ({
        role: player.getRole(),
        name: player.getName(),
      }))
    );
  }

  /** Shows who votes against whom next to the narrator; null takes it away. */
  showVotes(board: VoteBoard | null) {
    this.narrator.showVotes?.(board);
  }

  /** The hunter shoots. */
  playShotAudio() {
    return this.playAudio('hunter/fires');
  }

  playHunterAudio() {
    return this.playAudio('dawn/hunter-takes-last-shot');
  }

  playSecondLoverIsHunterAudio() {
    return this.playAudio('dawn/grieving-lover-is-hunter');
  }

  nightHasEndedAudio() {
    return this.playAudio('dawn/village-wakes-up');
  }

  playHunterIsLoverAudio() {
    return this.playAudio('dawn/hunter-and-lover-died');
  }

  /** The shot took a couple along: three deaths, unless the night had more. */
  playHunterKilledLover() {
    return Effect.gen({ self: this }, function* () {
      if (this.deathManager.getDeathsToTell().size > 3) {
        yield* this.playShotAudio();
        yield* this.playAudio('day/victim-had-a-lover');
      } else {
        yield* this.playAudio('dawn/hunter-shot-a-lover');
      }
    });
  }

  /** Someone else than the couple the narrator just told of. */
  playSomeoneElseDiedAudio() {
    return this.playAudio('dawn/someone-else-died');
  }

  playLoverAudio() {
    return Effect.gen({ self: this }, function* () {
      yield* this.playAudio('dawn/village-wakes-up');
      yield* this.playAudio('dawn/victim-had-a-lover');
    });
  }

  playWinnerAudio(winner: WinningFaction): Effect.Effect<void> {
    switch (winner) {
      case 'werewolves':
        return this.playWerewolvesWonAudio();
      case 'villagers':
        return this.playVillagersWonAudio();
      case 'lovers':
        return this.playAudio('end/lovers-won');
      default:
        throw new Error(`Unknown faction: ${winner satisfies never}`);
    }
  }

  /**
   * Plays one clip, once the clip being heard is over. Interrupting it
   * stops the wait, not the narrator: a clip that has started plays on, and
   * the next one, whoever asks for it, still waits for its end. A clip
   * interrupted before its turn is never heard. A clip that fails to play
   * is skipped: the game goes on without it.
   */
  playAudio(file: Clip, cards?: readonly DeadCard[]) {
    return Effect.uninterruptibleMask((restore) =>
      Effect.gen({ self: this }, function* () {
        yield* restore(Semaphore.take(this.speaker, 1));

        const heard = this.speak(
          this.isBrief ? (SHORT_CLIPS[file] ?? file) : file,
          cards
        );

        yield* restore(Effect.promise(() => heard));
      })
    );
  }

  private async speak(file: Clip, cards?: readonly DeadCard[]) {
    try {
      await (cards
        ? this.narrator.play(file, cards)
        : this.narrator.play(file));
    } catch (error) {
      console.error(`Could not play ${file}:`, error);
    } finally {
      Effect.runSync(Semaphore.release(this.speaker, 1));
    }
  }
}
