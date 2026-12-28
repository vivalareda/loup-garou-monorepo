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
  it.each([4, 5, 6, 8, 16])(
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

  /** `count` players joined, in order, as P1..Pn. */
  const joinPlayers = (count: number) =>
    Array.from({ length: count }, (_, index) => {
      const mock = connect(`p${index + 1}-sid`);
      mock.fire('player:join', `P${index + 1}`);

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
      'p1-sid'
    );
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

  it('refuses a seventeenth player', () => {
    joinPlayers(16);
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
