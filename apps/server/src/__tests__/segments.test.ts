import { Effect } from 'effect';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DeathManager } from '@/core/death-manager';
import { Game } from '@/core/game';
import { SpecialScenarios } from '@/core/special-scenarios';
import { AudioManager } from '@/segments/audio-manager';
import { SEGMENT_ORDER, SegmentsManager } from '@/segments/segments-manager';
import type { Broadcaster } from '@/server/broadcaster';

describe('Audio segment order', () => {
  let mockIo: Broadcaster;
  let game: Game;
  let deathManager: DeathManager;
  let audioManager: AudioManager;
  let segmentsManager: SegmentsManager;
  let specialScenarios: SpecialScenarios;

  beforeEach(() => {
    mockIo = {
      to: vi.fn().mockReturnThis(),
      emit: vi.fn(),
    } satisfies Broadcaster;

    deathManager = new DeathManager();
    game = new Game(mockIo, deathManager);
    audioManager = new AudioManager(deathManager);
    specialScenarios = new SpecialScenarios(game, audioManager);

    // audioManager.playSegmentAudio = vi.fn().mockResolvedValue(undefined);
    audioManager.playVillagersWonAudio = vi.fn(() => Effect.void);
    audioManager.playWerewolvesWonAudio = vi.fn(() => Effect.void);
    audioManager.playHunterAudio = vi.fn(() => Effect.void);
    audioManager.playLoverAudio = vi.fn(() => Effect.void);

    segmentsManager = new SegmentsManager(
      game,
      mockIo,
      audioManager,
      specialScenarios
    );

    // eventsActions = new EventsActions(game, segmentsManager, mockIo);
  });

  describe('First Night Segments', () => {
    it('should play cupid segment when a game start', async () => {
      game.addPlayer('Player1', 'socket-1');
      game.addPlayer('Player2', 'socket-2');
      game.addPlayer('Player3', 'socket-3');
      game.addPlayer('Player4', 'socket-4');

      game.assignRoles();

      const segmentAudioSpy = vi.spyOn(audioManager, 'playSegmentAudio');

      segmentsManager.startGame();

      await new Promise((resolve) => setTimeout(resolve, 100));

      expect(segmentsManager.getCurrentSegmentType()).toBe('CUPID');
      expect(segmentAudioSpy).toHaveBeenCalledWith('CUPID', true);
    });
  });

  describe('Death audio sequences', () => {
    it('should play: wake-up → death announcement → reveal → vote when there are deaths', async () => {
      game.addPlayer('Player1', 'socket-1');
      game.addPlayer('Player2', 'socket-2');
      game.addPlayer('Player3', 'socket-3');
      game.addPlayer('Player4', 'socket-4');

      game.assignRoles();
      const players = Array.from(game.getPlayerList().values());

      for (const player of players) {
        game.setPlayerTeams(player);
      }

      const daySegmentIndex = SEGMENT_ORDER.indexOf('DAY');

      segmentsManager.currentSegment = daySegmentIndex;

      // A hunter victim would park the dawn on the revenge pick, and the
      // only werewolf's death would end the game; this test covers the
      // plain death-announcement path
      const victim = players.find(
        (player) =>
          player.getRole() !== 'HUNTER' && player.getRole() !== 'WEREWOLF'
      );

      if (!victim) {
        throw new Error('no plain victim available');
      }

      // In love, but not with the victim: nobody dies of grief
      const [first, second] = players.filter((player) => player !== victim);
      game.setLovers([first.getSocketId(), second.getSocketId()]);

      game.addPendingDeath(victim.getSocketId(), 'WEREWOLVES');

      const playAudioSpy = vi.spyOn(audioManager, 'playAudio');

      await segmentsManager.playSegment();
      await new Promise((resolve) => setTimeout(resolve, 100));

      const calls = playAudioSpy.mock.calls.map((call) => call[0]);

      expect(calls).toEqual([
        'dawn/village-wakes-up',
        'dawn/someone-died',
        expect.stringMatching(/^reveal\//),
        'day/vote-begins',
      ]);
    });

    it('should play: wake-up → nobody died → debate when there are NO deaths', async () => {
      game.addPlayer('Player1', 'socket-1');
      game.addPlayer('Player2', 'socket-2');
      game.addPlayer('Player3', 'socket-3');
      game.addPlayer('Player4', 'socket-4');

      game.assignRoles();
      const players = Array.from(game.getPlayerList().values());
      game.setLovers([players[0].getSocketId(), players[1].getSocketId()]);

      for (const player of players) {
        game.setPlayerTeams(player);
      }

      const daySegmentIndex = SEGMENT_ORDER.indexOf('DAY');

      segmentsManager.currentSegment = daySegmentIndex;

      const audioManagerSpy = vi.spyOn(audioManager, 'playSegmentAudio');

      await segmentsManager.playSegment();
      await new Promise((resolve) => setTimeout(resolve, 100));

      expect(audioManagerSpy).toHaveBeenCalledWith('DAY', true);
    });
  });
});
