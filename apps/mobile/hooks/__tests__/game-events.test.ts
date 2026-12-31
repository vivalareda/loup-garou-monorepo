import type { GameEndResult, Player } from '@repo/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { registerGameEventListeners } from '@/hooks/game-events';
import { useGameStore } from '@/hooks/use-game-store';
import { useModalStore } from '@/hooks/use-modal-store';
import { usePlayerStore } from '@/hooks/use-player-store';
import { createFakeGameServer } from './fake-game-server';
import { createMemorySessionTokens } from './memory-session-tokens';

const createRouter = () => ({ replace: vi.fn() });

const alice: Player = {
  type: 'game',
  name: 'Alice',
  socketId: 'alice-sid',
  isAlive: true,
  role: 'WITCH',
};

const gameEndResult: GameEndResult = {
  winningFaction: 'villagers',
  players: [
    { name: 'Alice', socketId: 'alice-sid', role: 'WITCH', isAlive: false },
    { name: 'Bob', socketId: 'bob-sid', role: 'WEREWOLF', isAlive: false },
  ],
};

describe('registerGameEventListeners', () => {
  let router = createRouter();
  let server = createFakeGameServer();
  let sessions = createMemorySessionTokens();

  beforeEach(() => {
    router = createRouter();
    server = createFakeGameServer();
    server.connect();
    sessions = createMemorySessionTokens('token-123');

    useGameStore.getState().resetGame();
    usePlayerStore.getState().reset();
    useModalStore.getState().closeModal();
  });

  const register = () =>
    registerGameEventListeners(router, server.socket, sessions);

  it('routes a player who died on the first night to the winner screen at game end', () => {
    register();

    // Night one: the player dies and is routed to the death screen
    server.send('alert:player-is-dead');
    expect(usePlayerStore.getState().isAlive).toBe(false);
    expect(router.replace).toHaveBeenCalledWith('/death-screen');

    // Much later: the game ends — the SAME registration (mounted in the
    // (game) layout, not the game-interface screen) must still route them
    server.send('alert:player-won', gameEndResult);

    expect(router.replace).toHaveBeenLastCalledWith('/winner-screen');
    expect(useGameStore.getState().gameResult).toEqual(gameEndResult);
  });

  it('routes a dead player to the loser screen and stores the reveal payload', () => {
    register();

    server.send('alert:player-is-dead');
    server.send('alert:player-lost', gameEndResult);

    expect(router.replace).toHaveBeenLastCalledWith('/loser-screen');
    expect(useGameStore.getState().gameResult).toEqual(gameEndResult);
  });

  it('takes a vote away from a player who dies while it is open', () => {
    register();

    usePlayerStore.getState().setPlayer(alice);

    server.send('day:voting-phase-start');
    expect(useModalStore.getState().modalState.open).toBe(true);

    // Their lover left the game for good
    server.send('alert:player-is-dead');

    expect(useModalStore.getState().modalState.open).toBe(false);
    expect(router.replace).toHaveBeenCalledWith('/death-screen');
  });

  it('never asks the dead to vote', () => {
    register();

    usePlayerStore.getState().setPlayer(alice);
    server.send('alert:player-is-dead');
    server.send('day:voting-phase-start');

    expect(useModalStore.getState().modalState.open).toBe(false);
  });

  it('no longer asks the idiot the village pardoned to vote', () => {
    register();
    useGameStore.getState().initializeSocketListeners(server.socket);
    usePlayerStore.getState().setPlayer(alice);

    server.send('day:idiot-pardoned', 'Bob');
    server.send('day:voting-phase-start');
    expect(useModalStore.getState().modalState.open).toBe(true);

    useModalStore.getState().closeModal();
    server.send('day:idiot-pardoned', 'Alice');
    server.send('day:voting-phase-start');
    expect(useModalStore.getState().modalState.open).toBe(false);
  });

  it('never asks someone who has not joined to vote', () => {
    register();

    server.send('day:voting-phase-start');

    expect(useModalStore.getState().modalState.open).toBe(false);
  });

  it('offers the hunter exactly the targets the server allows', () => {
    register();
    const targets = [{ name: 'Bob', socketId: 'bob-sid' }];

    server.send('alert:player-is-dead');
    server.send('hunter:pick-required', targets);

    expect(useGameStore.getState().hunterTargets).toEqual(targets);
    expect(useModalStore.getState().modalState).toMatchObject({
      type: 'HUNTER',
    });
  });

  it('asks the guard whom to protect, as those they may choose change', () => {
    register();
    useGameStore.getState().initializeSocketListeners(server.socket);
    usePlayerStore.getState().setPlayer(alice);
    const bob = { name: 'Bob', socketId: 'bob-sid' };
    const self = { name: alice.name, socketId: alice.socketId };

    server.send('guard:pick-required', [bob, self]);
    const { modalState } = useModalStore.getState();
    expect(modalState).toMatchObject({ type: 'GUARD' });
    expect(useGameStore.getState().guardTargets).toEqual([bob, self]);

    // Bob left: the same prompt stays open, without him
    server.send('guard:pick-required', [self]);
    expect(useModalStore.getState().modalState).toBe(modalState);
    expect(useGameStore.getState().guardTargets).toEqual([self]);

    server.send('game:phase-timed-out', 'GUARD');
    expect(useModalStore.getState().modalState.open).toBe(false);
  });

  it('asks the scapegoat who votes tomorrow, as the living change', () => {
    register();
    const ann = { name: 'Ann', socketId: 'ann-sid' };
    const bob = { name: 'Bob', socketId: 'bob-sid' };

    server.send('scapegoat:pick-required', [ann, bob]);
    const { modalState } = useModalStore.getState();
    expect(modalState).toMatchObject({ type: 'SCAPEGOAT' });
    expect(useGameStore.getState().scapegoatTargets).toEqual([ann, bob]);

    // Ann left: the same prompt stays open, without her
    server.send('scapegoat:pick-required', [bob]);
    expect(useModalStore.getState().modalState).toBe(modalState);
    expect(useGameStore.getState().scapegoatTargets).toEqual([bob]);
  });

  it('asks the captain to choose among the tied players, as they change', () => {
    register();
    useGameStore.getState().initializeSocketListeners(server.socket);
    const ann = { name: 'Ann', socketId: 'ann-sid' };
    const bob = { name: 'Bob', socketId: 'bob-sid' };

    server.send('day:vote-tie', ['Ann', 'Bob'], 'Alice');
    server.send('captain:pick-required', [ann, bob]);
    const { modalState } = useModalStore.getState();
    expect(modalState).toMatchObject({ type: 'CAPTAIN' });
    expect(useGameStore.getState().captainTargets).toEqual([ann, bob]);

    // Ann left: the same prompt stays open, without her
    server.send('captain:pick-required', [bob]);
    expect(useModalStore.getState().modalState).toBe(modalState);
    expect(useGameStore.getState().captainTargets).toEqual([bob]);

    // Bob too: nobody is left to choose
    server.send('day:vote-tie', ['Ann', 'Bob']);
    expect(useModalStore.getState().modalState.open).toBe(false);
  });

  it('names the victim to the witch, even when it is herself', () => {
    register();
    usePlayerStore.getState().setPlayer(alice);
    useGameStore.setState({
      playersList: [{ name: 'Bob', socketId: 'bob-sid' }],
    });

    server.send('witch:can-heal', 'alice-sid');
    expect(useGameStore.getState().werewolvesVictim).toBe('Alice');

    server.send('witch:can-heal', 'bob-sid');
    expect(useGameStore.getState().werewolvesVictim).toBe('Bob');
  });

  it('asks Cupid and the lovers again in the next game', () => {
    register();

    server.send('cupid:pick-required');
    server.send('alert:player-is-lover', 'Bob');
    useModalStore.getState().closeModal();

    server.send('cupid:pick-required');
    expect(useModalStore.getState().modalState).toMatchObject({
      type: 'CUPID',
    });

    server.send('alert:player-is-lover', 'Ann');
    expect(useModalStore.getState().modalState).toMatchObject({
      type: 'LOVER',
    });
    expect(useGameStore.getState().loverPartnerName).toBe('Ann');
  });

  it('forgets the previous vote when the werewolves are asked again', () => {
    register();
    useGameStore.setState({
      werewolfVotes: { 'bob-sid': 1 },
      werewolfVoters: { 'bob-sid': ['Ann'] },
    });

    server.send('werewolf:pick-required');

    expect(useGameStore.getState().werewolfVotes).toEqual({});
    expect(useGameStore.getState().werewolfVoters).toEqual({});
  });

  it('defers the death redirect while a modal is open', () => {
    register();

    useModalStore.getState().setModalState({ type: 'SEER-RESULT', open: true });
    server.send('alert:player-is-dead');

    expect(router.replace).not.toHaveBeenCalled();
    expect(useGameStore.getState().pendingRedirect).toBe(true);
  });

  it('resets every store and returns to the join screen on game:restarted', () => {
    register();

    // Simulate a finished game's worth of state
    usePlayerStore.getState().setPlayer({
      type: 'game',
      name: 'Alice',
      socketId: 'alice-sid',
      isAlive: false,
      role: 'WITCH',
    });
    usePlayerStore.getState().playerIsDead();
    useGameStore.setState({
      playersList: [{ name: 'Bob', socketId: 'bob-sid' }],
      villagersList: [{ name: 'Bob', socketId: 'bob-sid' }],
      roleAssigned: 'WITCH',
      currentPhase: 'FINISHED',
      news: { nightDeaths: [], dayDeaths: [], dayVoteTie: ['Bob'] },
      werewolvesVictim: 'Bob',
      pendingRedirect: true,
      gameResult: gameEndResult,
      isCaptain: true,
      pardonedIdiotName: 'Bob',
    });
    useModalStore.getState().setModalState({ type: 'DAY-VOTE', open: true });

    server.send('game:restarted');

    const gameState = useGameStore.getState();
    expect(gameState.playersList).toEqual([]);
    expect(gameState.villagersList).toEqual([]);
    expect(gameState.roleAssigned).toBeNull();
    expect(gameState.currentPhase).toBe('LOBBY');
    expect(gameState.news).toBeNull();
    expect(gameState.werewolvesVictim).toBeNull();
    expect(gameState.pendingRedirect).toBe(false);
    expect(gameState.gameResult).toBeNull();
    expect(gameState.isCaptain).toBe(false);
    expect(gameState.pardonedIdiotName).toBeNull();

    expect(usePlayerStore.getState().player).toBeNull();
    expect(usePlayerStore.getState().isAlive).toBe(true);
    expect(useModalStore.getState().modalState.open).toBe(false);
    expect(sessions.stored()).toBeNull();
    expect(router.replace).toHaveBeenCalledWith('/join');
  });

  it('opens the seer pick modal and stores the vision result', () => {
    register();

    server.send('seer:pick-required');
    expect(useModalStore.getState().modalState).toEqual({
      type: 'SEER',
      open: true,
    });

    server.send('seer:vision-result', 'Bob', 'WEREWOLF');
    expect(useGameStore.getState().seerVision).toEqual({
      playerName: 'Bob',
      role: 'WEREWOLF',
    });
    expect(useModalStore.getState().modalState).toEqual({
      type: 'SEER-RESULT',
      open: true,
    });
  });

  it('closes any open prompt modal when the game ends', () => {
    register();

    // A hunter pick that the server timed out stays open client-side, and
    // the player's death redirect was deferred behind it
    useModalStore.getState().setModalState({ type: 'HUNTER', open: true });
    useGameStore.getState().setPendingRedirect(true);
    server.send('alert:player-lost', gameEndResult);

    expect(useModalStore.getState().modalState.open).toBe(false);
    // The stale redirect must not clobber the end screen
    expect(useGameStore.getState().pendingRedirect).toBe(false);
    expect(router.replace).toHaveBeenLastCalledWith('/loser-screen');

    useModalStore.getState().setModalState({ type: 'DAY-VOTE', open: true });
    server.send('alert:player-won', gameEndResult);

    expect(useModalStore.getState().modalState.open).toBe(false);
    expect(router.replace).toHaveBeenLastCalledWith('/winner-screen');
  });

  it('surfaces server action errors, translated', () => {
    register();

    server.send('alert:action-error', 'Cannot start the vote now');
    expect(useGameStore.getState().actionError).toBe(
      'Impossible de lancer le vote maintenant.'
    );

    server.send('alert:action-error', 'No narrator connected');
    expect(useGameStore.getState().actionError).toBe(
      'Aucun narrateur connecté.'
    );

    server.send('alert:action-error', 'Some unknown message');
    expect(useGameStore.getState().actionError).toBe('Some unknown message');
  });

  it('stores the partner name and opens the modal on alert:player-is-lover', () => {
    register();

    server.send('alert:player-is-lover', 'Bob');

    expect(useGameStore.getState().loverPartnerName).toBe('Bob');
    expect(useModalStore.getState().modalState).toEqual({
      type: 'LOVER',
      open: true,
    });
  });

  it('stops routing after cleanup runs', () => {
    const cleanup = register();

    cleanup();
    server.send('alert:player-won', gameEndResult);

    expect(router.replace).not.toHaveBeenCalled();
  });
});
