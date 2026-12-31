import type { PlayerGameSnapshot } from '@repo/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyGameSnapshot } from '@/hooks/game-snapshot';
import { createRooms } from '@/hooks/room';
import { registerSessionRecovery } from '@/hooks/session-recovery';
import { useConnectionStore } from '@/hooks/use-connection-store';
import { isBuzzOnTurn, useGameStore } from '@/hooks/use-game-store';
import { useModalStore } from '@/hooks/use-modal-store';
import { usePlayerStore } from '@/hooks/use-player-store';
import { createFakeGameServer } from './fake-game-server';
import { createFakeRoomServer } from './fake-room-server';
import {
  createMemorySessionTokens,
  createSlowReadSessionTokens,
} from './memory-session-tokens';

const createRouter = () => ({ replace: vi.fn() });

const flushMicrotasks = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('applyGameSnapshot', () => {
  let router = createRouter();
  let sessions = createMemorySessionTokens();

  beforeEach(() => {
    router = createRouter();
    sessions = createMemorySessionTokens();
    useGameStore.getState().resetGame();
    usePlayerStore.getState().reset();
    useModalStore.getState().closeModal();
  });

  const baseSnapshot: PlayerGameSnapshot = {
    phase: 'WITCH-HEAL',
    players: [
      { name: 'Witch', socketId: 'witch-new-sid', isAlive: true },
      { name: 'Wolf', socketId: 'wolf-sid', isAlive: true },
      { name: 'Dead', socketId: 'dead-sid', isAlive: false },
    ],
    self: {
      type: 'game',
      name: 'Witch',
      socketId: 'witch-new-sid',
      isAlive: true,
      role: 'WITCH',
    },
    pendingPrompt: {
      kind: 'WITCH-HEAL',
      victimSid: 'wolf-sid',
      victimName: 'Wolf',
    },
  };

  it('restores state, reopens the pending prompt, and routes into the game', () => {
    applyGameSnapshot(baseSnapshot, router, sessions);

    expect(usePlayerStore.getState().player?.socketId).toBe('witch-new-sid');
    expect(useGameStore.getState().currentPhase).toBe('WITCH-HEAL');
    // Roster excludes self and the dead
    expect(useGameStore.getState().playersList).toEqual([
      { name: 'Wolf', socketId: 'wolf-sid' },
    ]);
    expect(useGameStore.getState().werewolvesVictim).toBe('Wolf');
    expect(useModalStore.getState().modalState).toEqual({
      type: 'WITCH-HEAL',
      open: true,
    });
    expect(router.replace).toHaveBeenCalledWith('/(game)/game-interface');
  });

  it('persists the session token carried by the snapshot', () => {
    // A seat reclaimed by name arrives with a token the device never stored
    applyGameSnapshot(
      {
        ...baseSnapshot,
        self: { ...baseSnapshot.self, sessionToken: 'recovered-token' },
      },
      router,
      sessions
    );

    expect(sessions.stored()).toBe('recovered-token');
  });

  it('closes a stale modal when the snapshot carries no pending prompt', () => {
    // The phase completed while we were offline: the werewolf modal from
    // before the disconnect must not survive into the new phase
    useModalStore.getState().setModalState({ type: 'WEREWOLVES', open: true });

    applyGameSnapshot(
      { ...baseSnapshot, phase: 'DAY', pendingPrompt: undefined },
      router,
      sessions
    );

    expect(useModalStore.getState().modalState).toEqual({ open: false });
  });

  it('keeps the vision the seer is reading through a reconnect', () => {
    useModalStore.getState().setModalState({ type: 'SEER-RESULT', open: true });

    applyGameSnapshot(
      { ...baseSnapshot, pendingPrompt: undefined },
      router,
      sessions
    );

    expect(useModalStore.getState().modalState).toMatchObject({
      type: 'SEER-RESULT',
    });
  });

  it('brings back a werewolf vote with its targets', () => {
    const targets = [{ name: 'Bob', socketId: 'bob-new-sid' }];

    applyGameSnapshot(
      {
        ...baseSnapshot,
        phase: 'WEREWOLF',
        pendingPrompt: { kind: 'WEREWOLF', targets },
      },
      router,
      sessions
    );

    expect(useGameStore.getState().villagersList).toEqual(targets);
    expect(useModalStore.getState().modalState).toMatchObject({
      type: 'WEREWOLVES',
    });
  });

  it('asks a dead hunter for his shot on the death screen', () => {
    const targets = [{ name: 'Wolf', socketId: 'wolf-sid' }];

    applyGameSnapshot(
      {
        ...baseSnapshot,
        phase: 'DAY',
        self: {
          type: 'game',
          name: 'Hunter',
          socketId: 'hunter-sid',
          isAlive: false,
          role: 'HUNTER',
        },
        pendingPrompt: { kind: 'HUNTER', targets },
      },
      router,
      sessions
    );

    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/death-screen');
    expect(useGameStore.getState().hunterTargets).toEqual(targets);
    expect(useModalStore.getState().modalState).toMatchObject({
      type: 'HUNTER',
    });
  });

  it('gives the guard their choice back', () => {
    const targets = [{ name: 'Wolf', socketId: 'wolf-sid' }];

    applyGameSnapshot(
      {
        ...baseSnapshot,
        phase: 'GUARD',
        pendingPrompt: { kind: 'GUARD', targets },
      },
      router,
      sessions
    );

    expect(useGameStore.getState().guardTargets).toEqual(targets);
    expect(useModalStore.getState().modalState).toMatchObject({
      type: 'GUARD',
    });
  });

  it('gives the captain their star and their choice back', () => {
    const targets = [{ name: 'Wolf', socketId: 'wolf-sid' }];

    applyGameSnapshot(
      {
        ...baseSnapshot,
        phase: 'DAY',
        isCaptain: true,
        pendingPrompt: { kind: 'CAPTAIN', targets },
      },
      router,
      sessions
    );

    expect(useGameStore.getState().isCaptain).toBe(true);
    expect(useGameStore.getState().captainTargets).toEqual(targets);
    expect(useModalStore.getState().modalState).toMatchObject({
      type: 'CAPTAIN',
    });

    // No longer the captain, in a later snapshot
    applyGameSnapshot(baseSnapshot, router, sessions);
    expect(useGameStore.getState().isCaptain).toBe(false);
  });

  it('still knows that the powers are lost', () => {
    applyGameSnapshot(
      { ...baseSnapshot, arePowersLost: true },
      router,
      sessions
    );
    expect(useGameStore.getState().arePowersLost).toBe(true);

    // Another game, in a later snapshot
    applyGameSnapshot(baseSnapshot, router, sessions);
    expect(useGameStore.getState().arePowersLost).toBe(false);
  });

  it('still tells the Ancien that their spare life is gone', () => {
    applyGameSnapshot(
      { ...baseSnapshot, isSpareLifeLost: true },
      router,
      sessions
    );
    expect(useGameStore.getState().isSpareLifeLost).toBe(true);

    // Another game, or a server that doesn't say
    applyGameSnapshot(baseSnapshot, router, sessions);
    expect(useGameStore.getState().isSpareLifeLost).toBe(false);
  });

  it('gives the scapegoat their choice back', () => {
    const targets = [{ name: 'Wolf', socketId: 'wolf-sid' }];

    applyGameSnapshot(
      {
        ...baseSnapshot,
        phase: 'DAY',
        pendingPrompt: { kind: 'SCAPEGOAT', targets },
      },
      router,
      sessions
    );

    expect(useGameStore.getState().scapegoatTargets).toEqual(targets);
    expect(useModalStore.getState().modalState).toMatchObject({
      type: 'SCAPEGOAT',
    });
  });

  it('knows again whether the night waits for them', () => {
    applyGameSnapshot(
      { ...baseSnapshot, phase: 'DAY', nightWaitsFor: ['Wolf'] },
      router,
      sessions
    );
    expect(useGameStore.getState().nightWaitsFor).toEqual(['Wolf']);

    // Night fell while they were away
    applyGameSnapshot(baseSnapshot, router, sessions);
    expect(useGameStore.getState().nightWaitsFor).toBeNull();
  });

  it('knows again who the pardoned idiot is', () => {
    applyGameSnapshot(
      { ...baseSnapshot, pardonedIdiotName: 'Wolf' },
      router,
      sessions
    );

    expect(useGameStore.getState().pardonedIdiotName).toBe('Wolf');

    // Not in the next game
    applyGameSnapshot(baseSnapshot, router, sessions);
    expect(useGameStore.getState().pardonedIdiotName).toBeNull();
  });

  it('restores the news and the other lover', () => {
    const news = { nightDeaths: [], dayDeaths: [], dayVoteTie: ['Ann', 'Bob'] };

    applyGameSnapshot(
      { ...baseSnapshot, news, loverName: 'Wolf' },
      router,
      sessions
    );

    expect(useGameStore.getState().news).toEqual(news);
    expect(useGameStore.getState().loverPartnerName).toBe('Wolf');
  });

  it('restores the settings and a debate without a time limit', () => {
    const settings = {
      expectedPlayers: null,
      werewolfCount: null,
      buzzOnTurn: false,
    };

    applyGameSnapshot(
      {
        ...baseSnapshot,
        settings,
        countdown: { phase: 'DAY-DISCUSSION', remainingMs: null },
      },
      router,
      sessions
    );

    const state = useGameStore.getState();
    expect(isBuzzOnTurn(state)).toBe(false);
    expect(state.countdown).toEqual({ phase: 'DAY-DISCUSSION', endsAt: null });
  });

  it('routes a dead player to the death screen', () => {
    applyGameSnapshot(
      {
        ...baseSnapshot,
        pendingPrompt: undefined,
        self: {
          type: 'game',
          name: 'Witch',
          socketId: 'witch-new-sid',
          isAlive: false,
          role: 'WITCH',
        },
      },
      router,
      sessions
    );

    expect(usePlayerStore.getState().isAlive).toBe(false);
    expect(router.replace).toHaveBeenCalledWith('/death-screen');
  });

  it('routes to the result screens with the reveal after the game finished', () => {
    const gameResult = {
      winningFaction: 'villagers' as const,
      players: [],
    };

    applyGameSnapshot(
      {
        ...baseSnapshot,
        phase: 'FINISHED',
        pendingPrompt: undefined,
        gameResult,
        didWin: true,
      },
      router,
      sessions
    );

    expect(useGameStore.getState().gameResult).toEqual(gameResult);
    expect(router.replace).toHaveBeenCalledWith('/winner-screen');
  });
});

describe('registerSessionRecovery', () => {
  let router = createRouter();
  let server = createFakeGameServer();
  let sessions = createMemorySessionTokens();
  let roomServer = createFakeRoomServer();

  beforeEach(() => {
    router = createRouter();
    server = createFakeGameServer();
    sessions = createMemorySessionTokens();
    roomServer = createFakeRoomServer();

    useGameStore.getState().resetGame();
    usePlayerStore.getState().reset();
    useConnectionStore.setState({
      status: 'connected',
      recoveryFailed: false,
      roomCode: null,
    });
  });

  /** Registers on rooms built around the same socket and session storage. */
  const register = () => {
    const rooms = createRooms(
      server.socket,
      roomServer,
      sessions,
      createMemorySessionTokens()
    );

    registerSessionRecovery(router, server.socket, sessions, rooms);

    return rooms;
  };

  const rejoins = () =>
    server.emitted().filter((frame) => frame.event === 'player:rejoin');

  it('re-identifies with the stored token whenever the socket connects', async () => {
    sessions = createMemorySessionTokens('token-123');
    register();

    server.connect();
    await flushMicrotasks();

    expect(rejoins()).toEqual([
      { event: 'player:rejoin', args: ['token-123'] },
    ]);
  });

  it('does not send a token read that finished after a room change', async () => {
    const slowSessions = createSlowReadSessionTokens();
    sessions = slowSessions;
    const rooms = register();

    roomServer.exists.mockResolvedValue(true);
    roomServer.connect.mockImplementation(() => server.connect());
    server.connect();

    // The player moves to room B while room A's token is still being read,
    // and room B's connection is open when that read finishes
    await rooms.joinByCode('ROOMB234');
    slowSessions.finishRead('token-from-room-a');
    await flushMicrotasks();

    expect(server.socket.connected).toBe(true);
    expect(rejoins()).toEqual([]);
  });

  it('attempts the initial restore when the socket connected before registration', async () => {
    sessions = createMemorySessionTokens('token-123');
    server.connect();

    register();
    await flushMicrotasks();

    expect(rejoins()).toEqual([
      { event: 'player:rejoin', args: ['token-123'] },
    ]);
  });

  it('does not rejoin when no token is stored', async () => {
    register();

    server.connect();
    await flushMicrotasks();

    expect(rejoins()).toEqual([]);
  });

  it('tracks reconnecting status while the transport is down', () => {
    register();
    server.connect();

    server.drop();
    expect(useConnectionStore.getState().status).toBe('reconnecting');

    server.connect();
    expect(useConnectionStore.getState().status).toBe('connected');
  });

  it('resets everything and returns to the join screen when recovery fails mid-game', async () => {
    sessions = createMemorySessionTokens('token-123');
    usePlayerStore.getState().setPlayer({
      type: 'game',
      name: 'Alice',
      socketId: 'alice-sid',
      isAlive: true,
      role: 'WITCH',
    });
    register();
    server.connect();

    server.send('player:rejoin-failed');
    await flushMicrotasks();

    expect(sessions.stored()).toBeNull();
    expect(usePlayerStore.getState().player).toBeNull();
    expect(useConnectionStore.getState().recoveryFailed).toBe(true);
    expect(router.replace).toHaveBeenCalledWith('/join');
  });

  describe('when a reconnect is refused', () => {
    beforeEach(() => {
      useConnectionStore.setState({ roomCode: 'ABCD2345' });
    });

    it('leaves a room that no longer exists', async () => {
      roomServer.exists.mockResolvedValue(false);
      register();

      server.refuse();
      await flushMicrotasks();

      expect(roomServer.exists).toHaveBeenCalledWith('ABCD2345');
      expect(useConnectionStore.getState().roomCode).toBeNull();
      expect(router.replace).toHaveBeenCalledWith('/');
    });

    it('keeps reconnecting to a room that still exists', async () => {
      roomServer.exists.mockResolvedValue(true);
      register();

      server.refuse();
      await flushMicrotasks();

      expect(useConnectionStore.getState().roomCode).toBe('ABCD2345');
      expect(router.replace).not.toHaveBeenCalled();
    });

    it('keeps reconnecting while the server is unreachable', async () => {
      roomServer.exists.mockRejectedValue(
        new TypeError('Network request failed')
      );
      register();

      server.refuse();
      await flushMicrotasks();

      expect(useConnectionStore.getState().roomCode).toBe('ABCD2345');
      expect(router.replace).not.toHaveBeenCalled();
    });
  });

  it("sends a relaunched app whose seat is gone to its room's join screen", async () => {
    // rooms.restore() reconnected to the saved room; no player restored yet
    useConnectionStore.setState({ roomCode: 'ABCD2345' });
    sessions = createMemorySessionTokens('token-123');
    register();
    server.connect();

    server.send('player:rejoin-failed');
    await flushMicrotasks();

    expect(sessions.stored()).toBeNull();
    expect(router.replace).toHaveBeenCalledWith('/join');
  });

  it('silently clears a stale token when recovery fails outside any room', async () => {
    sessions = createMemorySessionTokens('token-123');
    register();
    server.connect();

    server.send('player:rejoin-failed');
    await flushMicrotasks();

    expect(sessions.stored()).toBeNull();
    expect(router.replace).not.toHaveBeenCalled();
  });
});
