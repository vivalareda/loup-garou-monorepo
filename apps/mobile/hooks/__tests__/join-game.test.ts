import { DEFAULT_LOBBY_SETTINGS, type Player } from '@repo/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  parseLobbySettings,
  registerJoinListeners,
  submitJoin,
} from '@/hooks/use-join-game';
import { createFakeGameServer, type FakeGameServer } from './fake-game-server';

let server: FakeGameServer;

beforeEach(() => {
  server = createFakeGameServer();
  server.connect();
});

describe('submitJoin', () => {
  it('trims the name and emits player:join', () => {
    expect(submitJoin(server.socket, '  Alice  ')).toBe(true);
    expect(server.emitted()).toEqual([
      { event: 'player:join', args: ['Alice', null, { canBeCaptain: true }] },
    ]);
  });

  it("sends the creator's settings along", () => {
    const settings = {
      expectedPlayers: 12,
      werewolfCount: 3,
      hasCaptain: false,
    };

    submitJoin(server.socket, 'Alice', settings);
    expect(server.emitted()).toEqual([
      {
        event: 'player:join',
        args: ['Alice', settings, { canBeCaptain: true }],
      },
    ]);
  });

  it('emits nothing for an empty or whitespace-only name', () => {
    expect(submitJoin(server.socket, '')).toBe(false);
    expect(submitJoin(server.socket, '   ')).toBe(false);
    expect(server.emitted()).toEqual([]);
  });
});

describe('parseLobbySettings', () => {
  it.each([
    ['', '', null, null],
    [' ', ' ', null, null],
    ['4', '1', 4, 1],
    [' 32 ', '15', 32, 15],
    ['', '4', null, 4],
    ['15', '', 15, null],
  ])(
    'reads %j players and %j werewolves',
    (players, werewolves, expectedPlayers, werewolfCount) => {
      expect(
        parseLobbySettings(players, werewolves, {
          ...DEFAULT_LOBBY_SETTINGS,
          debateSeconds: 300,
          buzzOnTurn: false,
          waitBeforeNight: false,
        })
      ).toEqual({
        ok: true,
        settings: {
          expectedPlayers,
          werewolfCount,
          hasCaptain: true,
          debateSeconds: 300,
          werewolfSeconds: null,
          buzzOnTurn: false,
          waitBeforeNight: false,
          optionalRoles: [],
        },
      });
    }
  );

  it.each([
    ['3', '', 'Entrez entre 4 et 32 joueurs, ou laissez vide.'],
    ['33', '', 'Entrez entre 4 et 32 joueurs, ou laissez vide.'],
    ['abc', '', 'Entrez entre 4 et 32 joueurs, ou laissez vide.'],
    ['', '0', 'Entrez au moins 1 loup-garou, ou laissez vide.'],
    ['', '1.5', 'Entrez au moins 1 loup-garou, ou laissez vide.'],
    ['', '16', 'À 32 joueurs, 15 loups-garous au maximum.'],
    ['8', '4', 'À 8 joueurs, 3 loups-garous au maximum.'],
    ['4', '2', 'À 4 joueurs, 1 loup-garou au maximum.'],
  ])('refuses %j players and %j werewolves', (players, werewolves, error) => {
    expect(
      parseLobbySettings(players, werewolves, DEFAULT_LOBBY_SETTINGS)
    ).toEqual({ ok: false, error });
  });
});

describe('registerJoinListeners', () => {
  it('routes success to onJoined and rejection to a translated onRejected', () => {
    const onJoined = vi.fn();
    const onRejected = vi.fn();

    registerJoinListeners(server.socket, { onJoined, onRejected });

    const playerData = {
      type: 'waiting',
      name: 'Alice',
      socketId: 'alice-sid',
      sessionToken: 'token-1',
    } satisfies Player;

    server.send('lobby:player-data', playerData);
    server.send('lobby:join-rejected', 'Game is full');

    expect(onJoined).toHaveBeenCalledExactlyOnceWith(playerData);
    expect(onRejected).toHaveBeenCalledExactlyOnceWith(
      'La partie est complète.'
    );
  });

  it('falls back to a generic message for unknown rejection reasons', () => {
    const onRejected = vi.fn();

    registerJoinListeners(server.socket, { onJoined: vi.fn(), onRejected });
    server.send('lobby:join-rejected', 'Something exotic');

    expect(onRejected).toHaveBeenCalledExactlyOnceWith(
      'Impossible de rejoindre la partie.'
    );
  });

  it('cleanup removes both listeners so retries never stack handlers', () => {
    const onJoined = vi.fn();
    const onRejected = vi.fn();

    const cleanup = registerJoinListeners(server.socket, {
      onJoined,
      onRejected,
    });

    cleanup();

    server.send('lobby:player-data', {
      type: 'waiting',
      name: 'A',
      socketId: 's',
    });
    server.send('lobby:join-rejected', 'Game is full');

    expect(onJoined).not.toHaveBeenCalled();
    expect(onRejected).not.toHaveBeenCalled();
  });

  it('registering twice does not double-deliver after one cleanup', () => {
    const first = vi.fn();
    const second = vi.fn();

    const cleanupFirst = registerJoinListeners(server.socket, {
      onJoined: first,
      onRejected: vi.fn(),
    });

    registerJoinListeners(server.socket, {
      onJoined: second,
      onRejected: vi.fn(),
    });
    cleanupFirst();

    server.send('lobby:player-data', {
      type: 'waiting',
      name: 'A',
      socketId: 's',
    });

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
