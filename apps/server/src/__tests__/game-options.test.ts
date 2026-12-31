import {
  DEFAULT_LOBBY_SETTINGS,
  type LobbySettings,
  type Role,
} from '@repo/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { finishGame } from './helpers/segments';
import { CLIP_MS, type Phone, seatTable, type Table } from './helpers/table';

/** Two werewolves who have to agree; p5 is devoured the first night. */
const ROLES: Role[] = [
  'WEREWOLF',
  'WEREWOLF',
  'CUPID',
  'WITCH',
  'SEER',
  'HUNTER',
  'VILLAGER',
  'VILLAGER',
];

const AFTER_GRACE_MS = 301_000;
const HOUR_MS = 60 * 60_000;

const NO_LIMITS: LobbySettings = {
  expectedPlayers: null,
  werewolfCount: null,
  debateSeconds: null,
  werewolfSeconds: null,
};

const seat = (settings: LobbySettings = NO_LIMITS) =>
  seatTable(ROLES, CLIP_MS, { settings: { ...NO_LIMITS, ...settings } });

/** Plays the first night until the werewolves are asked for a victim. */
async function playUntilWolves(table: Table) {
  const cupid = table.phone(2);
  const seer = table.phone(4);
  const lovers = [table.phone(6), table.phone(7)];
  await table.untilPrompted(cupid, 'cupid:pick-required');
  cupid.send(
    'cupid:lovers-pick',
    lovers.map((lover) => lover.sid)
  );
  await table.untilPrompted(table.phone(7), 'alert:player-is-lover');

  for (const lover of lovers) {
    lover.send('alert:lover-closed-alert');
  }

  await table.untilPrompted(seer, 'seer:pick-required');
  seer.send('seer:picked-player', cupid.sid);
  await table.untilPrompted(table.phone(0), 'werewolf:pick-required');
}

/** Plays the whole first night, until the village may debate. */
async function playUntilDebate(table: Table, victim = table.phone(6)) {
  await playUntilWolves(table);
  table.phone(0).send('werewolf:player-voted', victim.sid);
  table.phone(1).send('werewolf:player-voted', victim.sid);
  const witch = table.phone(3);
  await table.untilPrompted(witch, 'witch:can-heal');
  witch.send('witch:skipped-heal');
  await table.untilPrompted(witch, 'witch:pick-poison-player');
  witch.send('witch:skipped-poison');
  await table.untilPrompted(table.phone(0), 'night:deaths-announced');
  // "The debate begins"
  await vi.advanceTimersByTimeAsync(CLIP_MS);
}

/** Everyone living but `except` votes for `target`. */
function voteFor(table: Table, target: Phone, except?: Phone) {
  const living = table.livingNames();

  for (const phone of table.phones) {
    if (phone !== except && living.includes(phone.name)) {
      phone.send('day:player-voted', target.sid);
    }
  }
}

const roomSettings = (table: Table) => {
  table.phone(0).send('lobby:get-players-list');

  return table.phone(0).last('lobby:players-list')[2];
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('what the creator chose', () => {
  it('is passed on to every phone, and to one that comes back', () => {
    const chosen: LobbySettings = {
      expectedPlayers: null,
      werewolfCount: 2,
      hasCaptain: false,
      debateSeconds: 300,
      werewolfSeconds: 120,
      buzzOnTurn: false,
      optionalRoles: [],
    };

    const table = seat(chosen);
    expect(roomSettings(table)).toEqual(chosen);
    table.phone(7).drop();
    expect(table.phone(7).rejoin().settings).toEqual(chosen);
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['an older app’s settings', { expectedPlayers: null, werewolfCount: null }],
    ['no object', 'fast'],
    [
      'the wrong types',
      { expectedPlayers: null, werewolfCount: null, debateSeconds: '5' },
    ],
  ])('is the defaults when their app sends %s', (_, settings) => {
    const table = seatTable([]);
    const phone = table.watch();
    phone.send('player:join', 'Ann', settings);
    phone.send('lobby:get-players-list');
    expect(phone.last('lobby:players-list')[2]).toEqual(DEFAULT_LOBBY_SETTINGS);
  });

  it.each([
    [1, 30],
    [90.4, 90],
    [86_400, 3600],
    [0, null],
    [-60, null],
  ])('turns a limit of %s seconds into %s', (sent, kept) => {
    const table = seat({
      ...NO_LIMITS,
      debateSeconds: sent,
      werewolfSeconds: sent,
    });

    expect(roomSettings(table)).toMatchObject({
      debateSeconds: kept,
      werewolfSeconds: kept,
    });
  });

  it('cannot turn on a role that is not an optional one', () => {
    const table = seat({ ...NO_LIMITS, optionalRoles: ['WEREWOLF', 'SEER'] });
    expect(roomSettings(table).optionalRoles).toEqual([]);
  });

  it('counts from the first player only', () => {
    const table = seatTable([]);
    const host = table.watch();
    host.send('player:join', 'Ann', { ...NO_LIMITS, debateSeconds: 300 });
    table
      .watch()
      .send('player:join', 'Bob', { ...NO_LIMITS, debateSeconds: 60 });
    host.send('lobby:get-players-list');
    expect(host.last('lobby:players-list')[2].debateSeconds).toBe(300);
  });

  it('still holds for the next game after a restart, except the number of players', () => {
    const table = seat({
      expectedPlayers: 8,
      werewolfCount: 2,
      debateSeconds: 300,
      werewolfSeconds: 120,
      buzzOnTurn: false,
    });

    const { segmentsManager, game } = table.runtime;
    finishGame(segmentsManager, game, 'villagers');
    table.phone(1).send('game:restart');
    expect(table.phone(0).count('game:restarted')).toBe(1);

    // Phones that join again after a restart send no settings
    for (const phone of table.phones) {
      phone.send('player:join', phone.name, null);
    }

    expect(roomSettings(table)).toMatchObject({
      expectedPlayers: null,
      debateSeconds: 300,
      werewolfSeconds: 120,
      buzzOnTurn: false,
    });
    table.phone(0).send('lobby:start-game');
    expect(segmentsManager.getTimeLimits()).toEqual({
      debateMs: 300_000,
      werewolfMs: 120_000,
    });
  });

  it('is replaced by the next creator’s when a finished game was left', () => {
    const table = seat({ ...NO_LIMITS, debateSeconds: 300 });
    const { segmentsManager, game } = table.runtime;
    finishGame(segmentsManager, game, 'villagers');

    for (const phone of table.phones) {
      phone.drop();
    }

    const next = table.watch();
    next.send('player:join', 'Ann', NO_LIMITS);
    next.send('lobby:get-players-list');
    expect(next.last('lobby:players-list')[2].debateSeconds).toBeNull();
  });
});

describe('a debate without a limit', () => {
  it('goes on until any living player opens the vote', async () => {
    const table = seat();
    await playUntilDebate(table);
    const dead = table.phone(6);
    const player = table.phone(3);

    expect(player.last('game:countdown')).toEqual(['DAY-DISCUSSION', null]);
    await vi.advanceTimersByTimeAsync(3 * HOUR_MS);
    expect(table.phase()).toBe('DAY');
    expect(player.count('day:voting-phase-start')).toBe(0);

    // A phone that comes back still offers the vote
    player.drop();
    expect(player.rejoin().countdown).toEqual({
      phase: 'DAY-DISCUSSION',
      remainingMs: null,
    });

    dead.send('day:start-vote');
    expect(player.count('day:voting-phase-start')).toBe(0);
    player.send('day:start-vote');
    expect(player.count('day:voting-phase-start')).toBe(1);
    // Not a debate any more: phones drop the button
    expect(player.last('game:countdown')).toEqual(['DAY', null]);
  });

  it('is followed by a vote without a limit either', async () => {
    const table = seat();
    await playUntilDebate(table);
    table.phone(0).send('day:start-vote');
    const [accused, late] = [table.phone(4), table.phone(3)];
    table.phone(0).send('day:player-voted', accused.sid);
    await vi.advanceTimersByTimeAsync(3 * HOUR_MS);
    expect(table.phase()).toBe('DAY');
    expect(table.phone(0).count('game:phase-timed-out')).toBe(0);
    expect(table.livingNames()).toContain('p4');

    late.drop();
    expect(late.rejoin().pendingPrompt).toEqual({ kind: 'DAY-VOTE' });
    voteFor(table, accused);
    await table.untilPhase('WEREWOLF');
    expect(table.livingNames()).not.toContain('p4');
  });

  it('does not wait for a voter who leaves for good', async () => {
    const table = seat();
    await playUntilDebate(table);
    table.phone(0).send('day:start-vote');
    const leaver = table.phone(3);
    voteFor(table, table.phone(4), leaver);
    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(table.livingNames()).toContain('p4');

    leaver.drop();
    await table.untilPhase('WEREWOLF');
    await vi.advanceTimersByTimeAsync(AFTER_GRACE_MS);
    expect(table.livingNames()).not.toContain('p4');
    expect(table.livingNames()).not.toContain('p3');
  });

  it('asks again whoever voted for a player who leaves for good', async () => {
    const table = seat();
    await playUntilDebate(table);
    table.phone(0).send('day:start-vote');
    const leaver = table.phone(4);
    const late = table.phone(3);
    voteFor(table, leaver, late);
    leaver.drop();
    await vi.advanceTimersByTimeAsync(AFTER_GRACE_MS);
    expect(table.livingNames()).not.toContain('p4');
    expect(table.phone(0).count('day:voting-phase-start')).toBe(2);

    voteFor(table, table.phone(2));
    await table.untilPhase('WEREWOLF');
    expect(table.livingNames()).not.toContain('p2');
  });

  it('ends the game when everyone has left', async () => {
    const table = seat();
    await playUntilDebate(table);

    for (const phone of table.phones) {
      phone.drop();
    }

    await vi.advanceTimersByTimeAsync(AFTER_GRACE_MS);
    expect(table.phase()).toBe('FINISHED');
  });
});

describe('a debate with a limit', () => {
  it('opens the vote on time, which itself has no limit', async () => {
    const table = seat({ ...NO_LIMITS, debateSeconds: 300 });
    await playUntilDebate(table);
    const player = table.phone(0);
    expect(player.last('game:countdown')).toEqual(['DAY-DISCUSSION', 300_000]);
    await vi.advanceTimersByTimeAsync(299_000);
    expect(player.count('day:voting-phase-start')).toBe(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(player.count('day:voting-phase-start')).toBe(1);
    await vi.advanceTimersByTimeAsync(3 * HOUR_MS);
    expect(table.phase()).toBe('DAY');
  });

  it('can still be ended early', async () => {
    const table = seat({ ...NO_LIMITS, debateSeconds: 300 });
    await playUntilDebate(table);
    table.phone(0).send('day:start-vote');
    await vi.advanceTimersByTimeAsync(300_000);
    expect(table.phone(0).count('day:voting-phase-start')).toBe(1);
  });

  it.each(['DAY_DISCUSSION_MS', 'SEGMENT_TIMEOUT_MS'])(
    'can be shortened by a test with %s',
    async (name) => {
      const table = seat({ ...NO_LIMITS, debateSeconds: 300 });
      await playUntilWolves(table);
      vi.stubEnv(name, '1000');
      table.phone(0).send('werewolf:player-voted', table.phone(5).sid);
      table.phone(1).send('werewolf:player-voted', table.phone(5).sid);
      const witch = table.phone(3);
      await table.untilPrompted(witch, 'witch:can-heal');
      witch.send('witch:skipped-heal');
      await table.untilPhase('DAY');
      await table.untilPrompted(table.phone(5), 'hunter:pick-required');
      table.phone(5).send('hunter:killed-player', table.phone(4).sid);
      await table.untilPrompted(table.phone(0), 'game:countdown');
      expect(table.phone(0).last('game:countdown')).toEqual([
        'DAY-DISCUSSION',
        1000,
      ]);
    }
  );
});

describe('the werewolves’ vote', () => {
  it('waits for them to agree when it has no limit', async () => {
    const table = seat();
    await playUntilWolves(table);
    table.phone(0).send('werewolf:player-voted', table.phone(4).sid);
    table.phone(1).send('werewolf:player-voted', table.phone(5).sid);
    await vi.advanceTimersByTimeAsync(3 * HOUR_MS);
    expect(table.phase()).toBe('WEREWOLF');
    expect(table.phone(0).last('game:countdown')[0]).not.toBe('WEREWOLF');

    table.phone(1).send('werewolf:player-voted', table.phone(4).sid);
    await table.untilPhase('WITCH-HEAL');
  });

  it('ends without a victim once the room’s limit is over', async () => {
    const table = seat({ ...NO_LIMITS, werewolfSeconds: 120 });
    await playUntilWolves(table);
    expect(table.phone(0).last('game:countdown')).toEqual([
      'WEREWOLF',
      120_000,
    ]);
    await vi.advanceTimersByTimeAsync(119_000);
    expect(table.phone(0).count('game:phase-timed-out')).toBe(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(table.phone(0).last('game:phase-timed-out')).toEqual(['WEREWOLF']);
    // Nobody to heal
    await table.untilPhase('WITCH-POISON');
  });

  it('goes on when a werewolf leaves for good before voting', async () => {
    const table = seat();
    await playUntilWolves(table);
    table.phone(1).drop();
    await vi.advanceTimersByTimeAsync(AFTER_GRACE_MS);
    expect(table.phase()).toBe('WEREWOLF');
    expect(table.livingNames()).not.toContain('p1');

    table.phone(0).send('werewolf:player-voted', table.phone(4).sid);
    await table.untilPhase('WITCH-HEAL');
  });

  it('goes on with the others’ choice when the one who disagreed leaves', async () => {
    const table = seat();
    await playUntilWolves(table);
    table.phone(0).send('werewolf:player-voted', table.phone(4).sid);
    table.phone(1).send('werewolf:player-voted', table.phone(5).sid);
    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(table.phase()).toBe('WEREWOLF');

    table.phone(1).drop();
    await table.untilPrompted(table.phone(3), 'witch:can-heal');
    expect(table.phone(3).last('witch:can-heal')).toEqual([table.phone(4).sid]);
  });

  it('asks again when their victim leaves for good', async () => {
    const table = seat();
    await playUntilWolves(table);
    const [wolf, other] = [table.phone(0), table.phone(1)];
    wolf.send('werewolf:player-voted', table.phone(4).sid);
    table.phone(4).drop();
    await vi.advanceTimersByTimeAsync(AFTER_GRACE_MS);
    expect(wolf.count('werewolf:pick-required')).toBe(2);

    wolf.send('werewolf:player-voted', table.phone(5).sid);
    other.send('werewolf:player-voted', table.phone(5).sid);
    await table.untilPhase('WITCH-HEAL');
  });

  it('ends the game when every werewolf has left', async () => {
    const table = seat();
    await playUntilWolves(table);
    table.phone(0).drop();
    table.phone(1).drop();
    await vi.advanceTimersByTimeAsync(AFTER_GRACE_MS);
    expect(table.phase()).toBe('FINISHED');
    expect(table.phone(3).last('alert:player-won')[0].winningFaction).toBe(
      'villagers'
    );
  });
});
