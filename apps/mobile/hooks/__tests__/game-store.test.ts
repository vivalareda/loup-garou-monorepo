import type { DeathInfo } from '@repo/types';
import { beforeEach, describe, expect, it } from 'vitest';
import { isNightWaitingFor, useGameStore } from '@/hooks/use-game-store';
import { useModalStore } from '@/hooks/use-modal-store';
import { usePlayerStore } from '@/hooks/use-player-store';
import { createFakeGameServer, type FakeGameServer } from './fake-game-server';

describe('useGameStore socket listeners', () => {
  let server: FakeGameServer;

  beforeEach(() => {
    server = createFakeGameServer();
    server.connect();
    usePlayerStore.getState().reset();
    useGameStore.setState({
      currentPhase: 'LOBBY',
      news: null,
    });
  });

  it('prunes a dead player from both the players and villagers lists', () => {
    useGameStore.setState({
      playersList: [
        { name: 'Alice', socketId: 'alice-sid' },
        { name: 'Bob', socketId: 'bob-sid' },
      ],
      villagersList: [
        { name: 'Alice', socketId: 'alice-sid' },
        { name: 'Bob', socketId: 'bob-sid' },
      ],
    });

    useGameStore.getState().initializeSocketListeners(server.socket);
    server.send('lobby:player-died', 'alice-sid');

    expect(useGameStore.getState().playersList).toEqual([
      { name: 'Bob', socketId: 'bob-sid' },
    ]);
    expect(useGameStore.getState().villagersList).toEqual([
      { name: 'Bob', socketId: 'bob-sid' },
    ]);
  });

  it('follows who the night waits for, until it falls', () => {
    useGameStore.getState().resetGame();
    useGameStore.getState().initializeSocketListeners(server.socket);
    expect(useGameStore.getState().nightWaitsFor).toBeNull();

    server.send('day:night-waits-for', ['Alice', 'Bob']);
    expect(isNightWaitingFor(useGameStore.getState(), 'Alice')).toBe(true);

    server.send('day:night-waits-for', ['Bob']);
    expect(isNightWaitingFor(useGameStore.getState(), 'Alice')).toBe(false);
    expect(useGameStore.getState().nightWaitsFor).toEqual(['Bob']);

    server.send('game:phase-changed', 'SEER');
    expect(useGameStore.getState().nightWaitsFor).toBeNull();
  });

  it('has a freshly dealt role to reveal, until its card is turned', () => {
    useGameStore.getState().resetGame();
    useGameStore.getState().initializeSocketListeners(server.socket);
    expect(useGameStore.getState().isRoleUnseen).toBe(false);

    server.send('player:role-assigned', 'SEER');
    expect(useGameStore.getState().isRoleUnseen).toBe(true);

    useGameStore.getState().markRoleSeen();
    expect(useGameStore.getState().isRoleUnseen).toBe(false);
    expect(useGameStore.getState().roleAssigned).toBe('SEER');
  });

  it('stores countdowns and timeout notices, clearing the countdown on phase change', () => {
    const before = Date.now();

    useGameStore.getState().initializeSocketListeners(server.socket);
    server.send('game:countdown', 'DAY-DISCUSSION', 5000);

    const countdown = useGameStore.getState().countdown;
    expect(countdown?.phase).toBe('DAY-DISCUSSION');
    expect(countdown?.endsAt).toBeGreaterThanOrEqual(before + 5000);

    // A debate without a limit is still one a player may end
    server.send('game:countdown', 'DAY-DISCUSSION', null);
    expect(useGameStore.getState().countdown).toEqual({
      phase: 'DAY-DISCUSSION',
      endsAt: null,
    });

    server.send('game:phase-timed-out', 'CUPID');
    expect(useGameStore.getState().phaseTimedOut).toBe('CUPID');

    server.send('game:phase-changed', 'WEREWOLF');
    expect(useGameStore.getState().countdown).toBeNull();
  });

  it('keeps the news of the day until nightfall', () => {
    const deaths: DeathInfo[] = [
      {
        playerId: 'player-1',
        playerName: 'Alice',
        cause: 'WEREWOLVES',
        timestamp: new Date(),
      },
    ];

    useGameStore.getState().initializeSocketListeners(server.socket);
    server.send('game:phase-changed', 'DAY');
    server.send('night:deaths-announced', deaths);
    server.send('day:vote-tie', ['Carl', 'Bob']);
    server.send('day:deaths-announced', deaths);

    // The timestamp crosses the wire as JSON: it arrives as an ISO string
    const received = JSON.parse(JSON.stringify(deaths));
    expect(useGameStore.getState().news).toEqual({
      nightDeaths: received,
      dayDeaths: received,
      dayVoteTie: ['Carl', 'Bob'],
    });

    server.send('game:phase-changed', 'WEREWOLF');
    expect(useGameStore.getState().currentPhase).toBe('WEREWOLF');
    expect(useGameStore.getState().news).toBeNull();

    server.send('night:deaths-announced', []);
    expect(useGameStore.getState().news).toEqual({
      nightDeaths: [],
      dayDeaths: [],
      dayVoteTie: [],
    });
  });

  it('shows whose the werewolves’ votes are, when the server says', () => {
    useGameStore.getState().initializeSocketListeners(server.socket);
    server.send(
      'werewolf:current-votes',
      { 'bob-sid': 1 },
      { 'bob-sid': ['Ann'] }
    );
    expect(useGameStore.getState().werewolfVotes).toEqual({ 'bob-sid': 1 });
    expect(useGameStore.getState().werewolfVoters).toEqual({
      'bob-sid': ['Ann'],
    });

    // One older than the app
    server.send('werewolf:current-votes', { 'bob-sid': 2 });
    expect(useGameStore.getState().werewolfVotes).toEqual({ 'bob-sid': 2 });
    expect(useGameStore.getState().werewolfVoters).toEqual({});
  });

  it('names the captain only while a tie is theirs to settle', () => {
    useGameStore.getState().initializeSocketListeners(server.socket);
    server.send('day:vote-tie', ['Carl', 'Bob'], 'Alice');
    expect(useGameStore.getState().news?.tieCaptainName).toBe('Alice');

    // The captain left the game before choosing
    server.send('day:vote-tie', ['Carl', 'Bob']);
    expect(useGameStore.getState().news).toEqual({
      nightDeaths: [],
      dayDeaths: [],
      dayVoteTie: ['Carl', 'Bob'],
    });
  });

  it('keeps who the scapegoat lets vote, until the day after', () => {
    useGameStore.getState().initializeSocketListeners(server.socket);
    server.send('day:scapegoat-pays', ['Carl', 'Bob'], 'Alice');
    server.send('day:vote-limited', { day: 'tomorrow', voterNames: ['Bob'] });

    expect(useGameStore.getState().news).toEqual({
      nightDeaths: [],
      dayDeaths: [],
      dayVoteTie: ['Carl', 'Bob'],
      tieScapegoatName: 'Alice',
      voteLimit: { day: 'tomorrow', voterNames: ['Bob'] },
    });

    // Sent again at dawn, after the night's deaths
    server.send('night:deaths-announced', []);
    expect(useGameStore.getState().news?.voteLimit).toBeUndefined();
    server.send('day:vote-limited', { day: 'today', voterNames: ['Bob'] });
    expect(useGameStore.getState().news?.voteLimit?.day).toBe('today');
  });

  it('knows the pardoned idiot until the end, but tells it that day only', () => {
    useGameStore.getState().initializeSocketListeners(server.socket);
    server.send('day:vote-tie', ['Carl', 'Bob'], 'Alice');
    server.send('day:idiot-pardoned', 'Bob');

    // The captain has decided: their name goes, the tie stays
    expect(useGameStore.getState().news).toEqual({
      nightDeaths: [],
      dayDeaths: [],
      dayVoteTie: ['Carl', 'Bob'],
      pardonedIdiotName: 'Bob',
    });

    server.send('night:deaths-announced', []);
    expect(useGameStore.getState().news?.pardonedIdiotName).toBeUndefined();
    expect(useGameStore.getState().pardonedIdiotName).toBe('Bob');
  });

  it('gives and takes back the captain’s star', () => {
    useGameStore.getState().initializeSocketListeners(server.socket);
    server.send('captain:badge-changed', true);
    expect(useGameStore.getState().isCaptain).toBe(true);

    server.send('captain:badge-changed', false);
    expect(useGameStore.getState().isCaptain).toBe(false);
  });

  it('says that the powers are lost, and no longer who the Ancien was at night', () => {
    useGameStore.getState().initializeSocketListeners(server.socket);
    server.send('night:deaths-announced', []);
    expect(useGameStore.getState().arePowersLost).toBe(false);

    server.send('elder:powers-lost', 'Carl');
    expect(useGameStore.getState().arePowersLost).toBe(true);
    expect(useGameStore.getState().news).toEqual({
      nightDeaths: [],
      dayDeaths: [],
      dayVoteTie: [],
      fallenElderName: 'Carl',
    });

    server.send('game:phase-changed', 'WEREWOLF');
    expect(useGameStore.getState().arePowersLost).toBe(true);
    expect(useGameStore.getState().news).toBeNull();

    useGameStore.getState().resetGame();
    expect(useGameStore.getState().arePowersLost).toBe(false);
  });

  it('remembers that the Ancien’s spare life is gone, until the next game', () => {
    useGameStore.getState().initializeSocketListeners(server.socket);
    server.send('night:deaths-announced', []);
    const { news } = useGameStore.getState();
    const { modalState } = useModalStore.getState();
    server.send('elder:spare-life-lost');
    expect(useGameStore.getState().isSpareLifeLost).toBe(true);
    // Nothing that shows while the card is face down
    expect(useGameStore.getState().news).toBe(news);
    expect(useModalStore.getState().modalState).toBe(modalState);

    server.send('game:phase-changed', 'WEREWOLF');
    expect(useGameStore.getState().isSpareLifeLost).toBe(true);

    useGameStore.getState().resetGame();
    expect(useGameStore.getState().isSpareLifeLost).toBe(false);
  });

  it('returns a placeholder instead of throwing for an unknown socketId', () => {
    useGameStore.setState({
      playersList: [{ name: 'Alice', socketId: 'alice-sid' }],
    });

    expect(useGameStore.getState().getPlayerNameFromSid('alice-sid')).toBe(
      'Alice'
    );
    expect(useGameStore.getState().getPlayerNameFromSid('gone-sid')).toBe(
      'Joueur inconnu'
    );
  });

  it('knows this player, whom the roster leaves out', () => {
    usePlayerStore.getState().setPlayer({
      type: 'game',
      name: 'Alice',
      socketId: 'alice-sid',
      role: 'GUARD',
      isAlive: true,
    });
    useGameStore.setState({ playersList: [] });

    expect(useGameStore.getState().getPlayerNameFromSid('alice-sid')).toBe(
      'Alice'
    );
  });

  it('closes the stale prompt modal when its phase times out', () => {
    useGameStore.getState().initializeSocketListeners(server.socket);
    useModalStore.getState().setModalState({ type: 'HUNTER', open: true });

    server.send('game:phase-timed-out', 'HUNTER');

    expect(useModalStore.getState().modalState.open).toBe(false);
  });

  it("closes a werewolf's modal once the pack agreed", () => {
    useGameStore.getState().initializeSocketListeners(server.socket);
    useModalStore.getState().setModalState({ type: 'WEREWOLVES', open: true });

    server.send('werewolf:voting-complete');

    expect(useModalStore.getState().modalState.open).toBe(false);
  });

  it('lists a player once, however often the server names them', () => {
    useGameStore.setState({ playersList: [] });
    useGameStore.getState().initializeSocketListeners(server.socket);
    const bob = { name: 'Bob', socketId: 'bob-sid' };

    server.send('lobby:players-list', [bob], 'bob-sid', {
      expectedPlayers: 8,
      werewolfCount: null,
    });
    server.send('lobby:update-players-list', bob);

    expect(useGameStore.getState().playersList).toEqual([bob]);
  });

  it('follows the narrator, and leaves it unknown on a server that never says', () => {
    useGameStore.getState().resetGame();
    useGameStore.getState().initializeSocketListeners(server.socket);
    const settings = { expectedPlayers: 8, werewolfCount: null };
    expect(useGameStore.getState().hasNarrator).toBeNull();

    server.send('lobby:players-list', [], null, settings, false);
    expect(useGameStore.getState().hasNarrator).toBe(false);

    server.send('lobby:players-list', [], null, settings, true);
    expect(useGameStore.getState().hasNarrator).toBe(true);

    server.send('lobby:players-list', [], null, settings);
    expect(useGameStore.getState().hasNarrator).toBeNull();
  });

  it('keeps an unrelated modal open when another phase times out', () => {
    useGameStore.getState().initializeSocketListeners(server.socket);
    useModalStore.getState().setModalState({ type: 'SEER-RESULT', open: true });

    server.send('game:phase-timed-out', 'WEREWOLF');

    expect(useModalStore.getState().modalState).toEqual({
      type: 'SEER-RESULT',
      open: true,
    });
  });
});
