import type { SegmentType, WinningFaction } from '@repo/types';
import { Effect } from 'effect';
import type { DeathManager } from '@/core/death-manager';
import { type Narrator, silentNarrator } from './narrator';

/**
 * Narration as Effects: a sequence of clips runs one clip after the
 * other, and interrupting the fiber that runs it (its segment ended, the
 * game finished or was reset) stops it before the next clip.
 */
export class AudioManager {
  deathManager: DeathManager;
  private readonly narrator: Narrator;

  constructor(deathManager: DeathManager, narrator: Narrator = silentNarrator) {
    this.deathManager = deathManager;
    this.narrator = narrator;
  }

  /** Night falls and the whole village closes its eyes. */
  playNightfallAudio() {
    return this.playAudio('Intro');
  }

  getSegmentStartAudio(segment: Exclude<SegmentType, 'HUNTER'>) {
    switch (segment) {
      case 'CUPID':
        return 'Cupidon/Cupidon-1';
      case 'LOVERS':
        return 'Lovers/combined_lover';
      case 'SEER':
        return 'Seer/Seer-1';
      case 'WEREWOLF':
        return 'Werewolves/Werewolves-1';
      case 'WITCH-HEAL':
        return 'Witch/Witch-1';
      case 'WITCH-POISON':
        return 'Witch/Witch-poison';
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
        return 'Cupidon/Cupidon-2';
      case 'LOVERS':
        return 'Lovers/Lover-3';
      case 'SEER':
        return 'Seer/Seer-2';
      case 'WEREWOLF':
        return 'Werewolves/Werewolves-2';
      case 'WITCH-HEAL':
      case 'WITCH-POISON':
        return 'Witch/Witch-end';
      case 'DAY':
        return 'Day-vote/Vote-Death';
      default:
        throw new Error(
          `No start audio defined for segment: ${segment satisfies never}`
        );
    }
  }

  getDeathAnnouncementAudio() {
    if (this.deathManager.getPendingDeaths().length > 0) {
      return 'Night-end/one-death';
    }

    // Not the lower-case `no-death` clip, which also wakes the village up:
    // the wake-up clip has just played
    return 'Night-end/No-deaths';
  }

  playVillagersWonAudio() {
    return this.playAudio('End-game/Villagers-won');
  }

  playWerewolvesWonAudio() {
    return this.playAudio('End-game/Werewolves-won');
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
          yield* this.playAudio('Night-end/Wake-up-everyone');
          yield* this.playAudio(this.getDeathAnnouncementAudio());
          break;
        default:
          yield* this.playAudio(this.getSegmentStartAudio(segment));
      }
    });
  }

  playHunterAudio() {
    return Effect.gen({ self: this }, function* () {
      yield* this.playAudio('Night-end/Wake-up-everyone');
      yield* this.playAudio('Night-end/Deaths');
      yield* this.playAudio('Hunter/Hunter');
    });
  }

  /** The hunter died, and a couple he is not part of was struck too. */
  playHunterAndLoverAudio() {
    return Effect.gen({ self: this }, function* () {
      yield* this.playAudio('Night-end/Wake-up-everyone');
      yield* this.playAudio('Special-death/pre-day-vote-lover-2');
      yield* this.playAudio('Hunter/Hunter');
    });
  }

  playSecondLoverIsHunterAudio() {
    return Effect.gen({ self: this }, function* () {
      console.log('playing Pre-day-vote/Second-lover-hunter');
      yield* this.playAudio('Pre-day-vote/Second-lover-hunter');
    });
  }

  nightHasEndedAudio() {
    return this.playAudio('Night-end/Wake-up-everyone');
  }

  playHunterIsLoverAudio() {
    return this.playAudio('Special-scenarios/hunter-is-lover');
  }

  playHunterKilledLover() {
    return this.playAudio('Night-end/hunter-killed-lover');
  }

  playLoverAudio() {
    return Effect.gen({ self: this }, function* () {
      yield* this.playAudio('Night-end/Wake-up-everyone');
      yield* this.playAudio('Special-death/pre-day-vote-lover-2');
    });
  }

  playWinnerAudio(winner: WinningFaction): Effect.Effect<void> {
    switch (winner) {
      case 'werewolves':
        return this.playWerewolvesWonAudio();
      case 'villagers':
        return this.playVillagersWonAudio();
      case 'lovers':
        // No clip was recorded for them: the phones tell
        return Effect.void;
      default:
        throw new Error(`Unknown faction: ${winner satisfies never}`);
    }
  }

  /**
   * Plays one clip. Interrupting it stops the wait, not the narrator:
   * the clip itself plays on, but nothing sequenced after it starts. A
   * clip that fails to play is skipped: the game goes on without it.
   */
  playAudio(file: string) {
    return Effect.promise(async () => {
      try {
        await this.narrator.play(file);
      } catch (error) {
        console.error(`Could not play ${file}:`, error);
      }
    });
  }
}
