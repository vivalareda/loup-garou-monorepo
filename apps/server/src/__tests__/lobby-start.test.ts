import type { LobbySettings } from '@repo/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DeathManager } from '@/core/death-manager';
import { Game } from '@/core/game';
import { AudioManager } from '@/segments/audio-manager';
import { SegmentsManager } from '@/segments/segments-manager';
import { SpecialScenarios } from '@/core/special-scenarios';
import type { Broadcaster } from '@/server/broadcaster';
import type { Connection, ConnectionHost } from '@/server/connection';
import { EventsActions } from '@/server/events-actions';
import { GameEvents } from '@/server/server-events';

/** A lobby of `playerCount` joined players, roles not dealt yet. */
const buildGame = (playerCount: number) => {
  const mockIo = {
    to: vi.fn().mockReturnThis(),
    emit: vi.fn(),
  } satisfies Broadcaster;

  const game = new Game(mockIo, new DeathManager());

  for (let index = 0; index < playerCount; index++) {
    game.addPlayer(`Player${index}`, `socket-${index}`);
  }

  return game;
};

describe('role distribution', () => {
  it.each([4, 5, 6, 8, 16, 32])(
    'deals exactly %i roles with floor(n / 3) werewolves and one HUNTER',
    (playerCount) => {
      const game = buildGame(playerCount);
      game.initRolesList();

      expect(game.availableRoles).toHaveLength(playerCount);
      expect(
        game.availableRoles.filter((role) => role === 'WEREWOLF')
      ).toHaveLength(Math.floor(playerCount / 3));

      // Hunter is now part of normal role generation
      expect(
        game.availableRoles.filter((role) => role === 'HUNTER')
      ).toHaveLength(1);
      // Cupid and Witch are always present for >= 4 players
      expect(
        game.availableRoles.filter((role) => role === 'CUPID')
      ).toHaveLength(1);
      expect(
        game.availableRoles.filter((role) => role === 'WITCH')
      ).toHaveLength(1);

      // The Seer joins from 5 players up; at 4 there is no free slot
      expect(
        game.availableRoles.filter((role) => role === 'SEER')
      ).toHaveLength(playerCount >= 5 ? 1 : 0);

      // Every player ends up with exactly one role
      game.assignRoles();

      for (const player of game.getPlayerList().values()) {
        expect(player.role).not.toBeNull();
      }
    }
  );
});

const expecting = (expectedPlayers: number): LobbySettings => ({
  expectedPlayers,
  werewolfCount: null,
});

const choosing = (werewolfCount: number): LobbySettings => ({
  expectedPlayers: null,
  werewolfCount,
});

describe('starting the game from the lobby', () => {
  type Handler = (...args: unknown[]) => void;

  let connectionHandler: ((socket: Connection) => void) | undefined;
  let game: Game;
  let segmentsManager: SegmentsManager;

  const makeMockSocket = (id: string) => {
    const handlers = new Map<string, Handler>();

    const socket = {
      id,
      on: vi.fn((event: string, cb: Handler) => {
        handlers.set(event, cb);

        return socket;
      }),
      emit: vi.fn(),
      broadcast: { emit: vi.fn() },
    };

    return {
      socket: socket satisfies Connection,
      fire: (event: string, ...args: unknown[]) =>
        handlers.get(event)?.(...args),
    };
  };

  beforeEach(() => {
    const mockIo = {
      on: vi.fn((event: string, cb: (socket: Connection) => void) => {
        if (event === 'connection') {
          connectionHandler = cb;
        }
      }),
      to: vi.fn().mockReturnThis(),
      emit: vi.fn(),
    } satisfies ConnectionHost;

    const deathManager = new DeathManager();
    game = new Game(mockIo, deathManager);
    const audioManager = new AudioManager(deathManager);
    segmentsManager = new SegmentsManager(
      game,
      mockIo,
      audioManager,
      new SpecialScenarios(game, audioManager)
    );
    const eventsActions = new EventsActions(game, segmentsManager, mockIo);
    new GameEvents(
      game,
      segmentsManager,
      mockIo,
      eventsActions
    ).setupSocketHandlers();
  });

  const connect = (sid: string) => {
    const mock = makeMockSocket(sid);
    connectionHandler?.(mock.socket);

    return mock;
  };

  /**
   * `count` players joined, in order, as P1..Pn; P1, who created the lobby,
   * may have chosen `settings`.
   */
  const joinPlayers = (
    count: number,
    settings?: Partial<LobbySettings> | string
  ) =>
    Array.from({ length: count }, (_, index) => {
      const mock = connect(`p${index + 1}-sid`);
      mock.fire(
        'player:join',
        `P${index + 1}`,
        index === 0 ? settings : undefined
      );

      return mock;
    });

  let start: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    start = vi.spyOn(segmentsManager, 'startGame');
    vi.spyOn(segmentsManager, 'playSegment').mockResolvedValue(undefined);
  });

  it('starts when the host asks, with whoever joined, and never by itself', () => {
    const [host] = joinPlayers(7);
    expect(start).not.toHaveBeenCalled();

    host.fire('lobby:start-game');
    expect(start).toHaveBeenCalledTimes(1);
    expect(game.getPlayerList().size).toBe(7);

    for (const player of game.getPlayerList().values()) {
      expect(player.role).not.toBeNull();
    }
  });

  it('tells the lobby who its host is', () => {
    const [, guest] = joinPlayers(2);
    guest.fire('lobby:get-players-list');

    expect(guest.socket.emit).toHaveBeenCalledWith(
      'lobby:players-list',
      [
        expect.objectContaining({ name: 'P1', socketId: 'p1-sid' }),
        expect.objectContaining({ name: 'P2', socketId: 'p2-sid' }),
      ],
      'p1-sid',
      { expectedPlayers: null, werewolfCount: null, hasCaptain: true },
      true
    );
  });

  const countWerewolves = () => game.getWerewolves().length;

  describe('with a number of werewolves chosen by the creator', () => {
    it('deals that many', () => {
      const [host] = joinPlayers(15, choosing(4));
      host.fire('lobby:start-game');
      expect(countWerewolves()).toBe(4);
    });

    it('deals fewer when too few players joined', () => {
      const [host] = joinPlayers(6, choosing(4));
      host.fire('lobby:start-game');
      expect(countWerewolves()).toBe(2);
    });

    it.each([
      choosing(0),
      choosing(16),
      choosing(2.5),
      { werewolfCount: 4 },
      '4',
    ])('keeps one in three when the settings are %j', (settings) => {
      const [host] = joinPlayers(15, settings);
      host.fire('lobby:start-game');
      expect(countWerewolves()).toBe(5);
    });

    it('keeps the number for the next game', () => {
      const [host] = joinPlayers(15, choosing(4));
      host.fire('lobby:start-game');
      vi.spyOn(segmentsManager, 'hasFinished').mockReturnValueOnce(true);
      host.fire('game:restart');

      const [nextHost] = joinPlayers(15);
      nextHost.fire('lobby:start-game');
      expect(start).toHaveBeenCalledTimes(2);
      expect(countWerewolves()).toBe(4);
    });
  });

  describe('with a number of players announced by the creator', () => {
    it('starts by itself when the last one joins', () => {
      joinPlayers(5, expecting(6));
      expect(start).not.toHaveBeenCalled();

      connect('last-sid').fire('player:join', 'Last');
      expect(start).toHaveBeenCalledTimes(1);

      for (const player of game.getPlayerList().values()) {
        expect(player.role).not.toBeNull();
      }
    });

    it('waits for a player who is reconnecting, and holds their seat', () => {
      const guest = joinPlayers(4, expecting(5))[1];
      const token = game.getPlayerBySocketId('p2-sid')?.sessionToken ?? '';
      guest.fire('disconnect');
      connect('p5-sid').fire('player:join', 'P5');
      expect(start).not.toHaveBeenCalled();

      const extra = connect('extra-sid');
      extra.fire('player:join', 'Extra');
      expect(extra.socket.emit).toHaveBeenCalledWith(
        'lobby:join-rejected',
        'Game is full'
      );

      connect('p2-new-sid').fire('player:rejoin', token);
      expect(start).toHaveBeenCalledTimes(1);
    });

    it('still lets the host start without the missing players', () => {
      const [host] = joinPlayers(4, expecting(8));
      host.fire('lobby:start-game');
      expect(start).toHaveBeenCalledTimes(1);
    });

    it('tells the lobby how many are expected', () => {
      const [, guest] = joinPlayers(2, expecting(8));
      guest.fire('lobby:get-players-list');
      expect(guest.socket.emit).toHaveBeenCalledWith(
        'lobby:players-list',
        expect.any(Array),
        'p1-sid',
        { ...expecting(8), hasCaptain: true },
        true
      );
    });

    it('ignores the number of anyone but the first player', () => {
      joinPlayers(3);
      connect('p4-sid').fire('player:join', 'P4', expecting(4));
      expect(start).not.toHaveBeenCalled();
    });

    it.each([0, 3, 33, 4.5])(
      'leaves the start to the host when the number is %s',
      (expectedPlayers) => {
        joinPlayers(5, expecting(expectedPlayers));
        expect(start).not.toHaveBeenCalled();
      }
    );

    it('forgets the number for the next game', () => {
      joinPlayers(4, expecting(4));
      expect(start).toHaveBeenCalledTimes(1);
      vi.spyOn(segmentsManager, 'hasFinished').mockReturnValueOnce(true);
      connect('any-sid').fire('game:restart');

      for (const name of ['P1', 'P2', 'P3', 'P4', 'P5']) {
        connect(`${name}-again-sid`).fire('player:join', name);
      }

      expect(start).toHaveBeenCalledTimes(1);
      expect(game.getPlayerList().size).toBe(5);
    });
  });

  it('refuses anyone but the host', () => {
    const [, guest] = joinPlayers(4);
    // Nor a socket that never joined, as a narrator's
    const watcher = connect('watcher-sid');

    for (const other of [guest, watcher]) {
      other.fire('lobby:start-game');
      expect(other.socket.emit).toHaveBeenCalledWith(
        'alert:action-error',
        'Only the host can start the game'
      );
    }

    expect(start).not.toHaveBeenCalled();
  });

  it('refuses fewer than four players', () => {
    const [host] = joinPlayers(3);
    host.fire('lobby:start-game');
    expect(host.socket.emit).toHaveBeenCalledWith(
      'alert:action-error',
      'Not enough players'
    );
    expect(start).not.toHaveBeenCalled();
  });

  it('refuses a thirty-third player', () => {
    joinPlayers(32);
    const late = connect('late-sid');
    late.fire('player:join', 'Late');
    expect(late.socket.emit).toHaveBeenCalledWith(
      'lobby:join-rejected',
      'Game is full'
    );
  });

  it('passes the host on when the host leaves the lobby', () => {
    const [host, guest] = joinPlayers(5);
    host.fire('lobby:leave');
    guest.fire('lobby:start-game');
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('keeps the host through a session rejoin on a new socket', () => {
    joinPlayers(4);
    const token = game.getPlayerBySocketId('p1-sid')?.sessionToken ?? '';
    const back = connect('p1-new-sid');
    back.fire('player:rejoin', token);
    back.fire('lobby:start-game');
    expect(start).toHaveBeenCalledTimes(1);
  });
});
