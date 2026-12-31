import type { LobbySettings, Role } from '@repo/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLIP_MS, type Phone, seatTable, type Table } from './helpers/table';

const ROLES: Role[] = [
  'WEREWOLF',
  'CUPID',
  'WITCH',
  'HUNTER',
  'SEER',
  'VILLAGER',
  'VILLAGER',
  'VILLAGER',
];

const HUNTER = 3;
const LOVERS = [2, 4];

/** Devoured on the first night. */
const VICTIM = 7;
const AFTER_GRACE_MS = 301_000;
const HOUR_MS = 60 * 60_000;

const NO_DEBATE: LobbySettings = {
  expectedPlayers: null,
  werewolfCount: null,
  debateSeconds: null,
};

/** Everyone answers the first night, until the village votes. */
async function untilVote(table: Table, lovers: readonly number[]) {
  const { phone } = table;
  const sidOf = (seat: number) => phone(seat).sid;

  await table.untilPrompted(phone(1), 'cupid:pick-required');
  phone(1).send('cupid:lovers-pick', lovers.map(sidOf));
  await table.untilPhase('LOVERS');
  await table.untilPrompted(
    phone(lovers[0] ?? 0),
    'alert:lovers-can-close-alert'
  );

  for (const seat of lovers) {
    phone(seat).send('alert:lover-closed-alert');
  }

  await table.untilPrompted(phone(4), 'seer:pick-required');
  phone(4).send('seer:picked-player', sidOf(0));
  await table.untilPrompted(phone(0), 'werewolf:pick-required');
  phone(0).send('werewolf:player-voted', sidOf(VICTIM));
  await table.untilPrompted(phone(2), 'witch:can-heal');
  phone(2).send('witch:skipped-heal');
  await table.untilPrompted(phone(2), 'witch:pick-poison-player');
  phone(2).send('witch:skipped-poison');
  await table.untilPrompted(phone(1), 'day:voting-phase-start');
}

/** The village votes for the accused in turns, then its day is told. */
async function vote(table: Table, ...accused: number[]) {
  const living = table.phones.filter(({ name }) =>
    table.livingNames().includes(name)
  );

  for (const [index, voter] of living.entries()) {
    voter.send(
      'day:player-voted',
      table.phone(accused[index % accused.length] ?? 0).sid
    );
  }

  await vi.advanceTimersByTimeAsync(10 * CLIP_MS);
}

const waitedFor = (phone: Phone) => phone.last('day:night-waits-for')[0];

let table: Table;

const ready = async (...seats: number[]) => {
  for (const seat of seats) {
    table.phone(seat).send('day:ready-for-night');
  }

  await vi.advanceTimersByTimeAsync(0);
};

/** A new table, where nobody goes to sleep by themself, about to vote. */
async function sitDown(
  settings: LobbySettings = NO_DEBATE,
  lovers: readonly number[] = LOVERS
) {
  table = seatTable(ROLES, CLIP_MS, { settings });

  for (const phone of table.phones) {
    phone.sleepsAtOnce = false;
  }

  await untilVote(table, lovers);
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await sitDown();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('after the vote', () => {
  it('waits for every living player, as long as they talk', async () => {
    expect(table.phone(0).count('day:night-waits-for')).toBe(0);
    await vote(table, 5);
    // Neither the night's victim nor the vote's
    expect(waitedFor(table.phone(0))).toEqual([
      'p0',
      'p1',
      'p2',
      'p3',
      'p4',
      'p6',
    ]);
    const told = table.clips.length;

    await vi.advanceTimersByTimeAsync(3 * HOUR_MS);
    expect(table.phase()).toBe('DAY');

    await ready(0, 1, 2, 3, 4);
    // Twice, and from the dead: neither replaces the one who is missing
    await ready(4, 5, VICTIM);
    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(waitedFor(table.phone(5))).toEqual(['p6']);
    expect(table.phase()).toBe('DAY');
    expect(table.clips).toHaveLength(told);

    await ready(6);
    expect(table.phase()).toBe('SEER');
    expect(table.clips.at(-1)).toBe('night/village-falls-asleep-short');
  });

  it('waits too when a tie killed nobody', async () => {
    // Three votes each, and one for the werewolf
    await vote(table, 5, 6, 5, 6, 5, 6, 0);
    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(table.clips.at(-1)).toBe('day/nobody-is-executed');
    expect(table.phase()).toBe('DAY');

    await ready(0, 1, 2, 3, 4, 5, 6);
    expect(table.phase()).toBe('SEER');
  });

  it('waits for nobody once the vote ended the game', async () => {
    await vote(table, 0);
    expect(table.phase()).toBe('FINISHED');
    expect(table.phone(1).count('day:night-waits-for')).toBe(0);
  });

  it('only waits once the hunter shot, for those he left alive', async () => {
    await vote(table, HUNTER);
    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(table.phone(0).count('day:night-waits-for')).toBe(0);

    table.phone(HUNTER).send('hunter:killed-player', table.phone(5).sid);
    await vi.advanceTimersByTimeAsync(10 * CLIP_MS);
    expect(waitedFor(table.phone(0))).toEqual(['p0', 'p1', 'p2', 'p4', 'p6']);
  });

  it('asks everyone again the next day', async () => {
    await vote(table, 5);
    await ready(0, 1, 2, 3, 4, 6);
    const before = table.phone(0).count('day:night-waits-for');

    table.phone(4).send('seer:picked-player', table.phone(0).sid);
    await table.untilPrompted(table.phone(0), 'werewolf:pick-required');
    table.phone(0).send('werewolf:player-voted', table.phone(6).sid);
    await table.untilPrompted(table.phone(2), 'witch:can-heal');
    table.phone(2).send('witch:skipped-heal');
    await table.untilPrompted(table.phone(2), 'witch:pick-poison-player');
    table.phone(2).send('witch:skipped-poison');
    await table.untilPrompted(table.phone(1), 'day:voting-phase-start');
    expect(table.phone(0).count('day:night-waits-for')).toBe(before);

    await vote(table, 1);
    expect(waitedFor(table.phone(0))).toEqual(['p0', 'p2', 'p3', 'p4']);
    expect(table.phase()).toBe('DAY');
  });

  it('waits for nobody in a room that turned it off', async () => {
    await sitDown({ ...NO_DEBATE, waitBeforeNight: false });
    await vote(table, 5);
    expect(table.phase()).toBe('SEER');
    expect(table.phone(0).count('day:night-waits-for')).toBe(0);
  });

  it('takes no answer in advance, nor for the day after', async () => {
    await ready(0, 1, 2, 3, 4, 5, 6);
    await vote(table, 5);
    expect(waitedFor(table.phone(0))).toHaveLength(6);

    await ready(0, 1, 2, 3, 4, 6);
    await ready(0);
    expect(table.phase()).toBe('SEER');
    expect(table.phone(0).count('alert:action-error')).toBe(0);
  });

  it('forgets everything when the game restarts', async () => {
    await vote(table, 5);
    table.runtime.reset();
    await ready(0, 1, 2, 3, 4, 6);
    expect(table.phase()).toBe('LOBBY');
  });
});

describe('phones that go away meanwhile', () => {
  beforeEach(() => vote(table, 5));

  it('goes on without one, unless it is back in time', async () => {
    table.phone(6).drop();
    expect(waitedFor(table.phone(0))).not.toContain('p6');
    expect(table.phone(6).rejoin().nightWaitsFor).toContain('p6');
    expect(waitedFor(table.phone(0))).toContain('p6');

    await ready(0, 1, 2, 3, 4);
    expect(table.phase()).toBe('DAY');
    table.phone(6).drop();
    await vi.advanceTimersByTimeAsync(0);
    expect(table.phase()).toBe('SEER');
    expect(table.phone(6).rejoin().nightWaitsFor).toBeUndefined();
  });

  it('remembers who was ready', async () => {
    await ready(6);
    table.phone(6).drop();
    expect(table.phone(6).rejoin().nightWaitsFor).toEqual([
      'p0',
      'p1',
      'p2',
      'p3',
      'p4',
    ]);
  });

  it('does not begin the night with every phone away', async () => {
    await ready(0, 1, 2);

    for (const seat of [0, 1, 2, 3, 4, 6]) {
      table.phone(seat).drop();
    }

    await vi.advanceTimersByTimeAsync(60_000);
    expect(table.phase()).toBe('DAY');

    table.phone(0).rejoin();
    await vi.advanceTimersByTimeAsync(0);
    expect(table.phase()).toBe('SEER');
  });

  it('tells the grief of a lover left behind at once', async () => {
    await ready(0, 1);
    table.phone(2).drop();
    await vi.advanceTimersByTimeAsync(AFTER_GRACE_MS + 10 * CLIP_MS);

    expect(table.clips).toContain('day/victim-had-a-lover');
    expect(table.livingNames()).toEqual(['p0', 'p1', 'p3', 'p6']);
    // Those who were ready still are
    expect(waitedFor(table.phone(0))).toEqual(['p3', 'p6']);
    expect(table.phase()).toBe('DAY');

    await ready(3, 6);
    expect(table.phase()).toBe('WEREWOLF');
  });

  it('begins the night after the grief of the last one awaited', async () => {
    await ready(0, 1, 3, 6);
    table.phone(2).drop();
    await vi.advanceTimersByTimeAsync(AFTER_GRACE_MS + 10 * CLIP_MS);

    expect(table.livingNames()).toEqual(['p0', 'p1', 'p3', 'p6']);
    expect(table.phase()).toBe('WEREWOLF');
  });

  it('asks nobody while a hunter in grief takes his shot', async () => {
    await sitDown(NO_DEBATE, [2, HUNTER]);
    await vote(table, 5);
    await ready(0);
    table.phone(2).drop();
    await table.untilPrompted(table.phone(HUNTER), 'hunter:pick-required');
    // The buttons are gone, as nobody could answer them now
    expect(waitedFor(table.phone(0))).toEqual([]);

    table.phone(HUNTER).send('hunter:killed-player', table.phone(6).sid);
    await vi.advanceTimersByTimeAsync(10 * CLIP_MS);
    expect(waitedFor(table.phone(0))).toEqual(['p1', 'p4']);
  });

  it('keeps asking the others when someone without a lover leaves', async () => {
    const { phone } = table;
    phone(6).drop();
    const before = phone(0).received.length;
    await vi.advanceTimersByTimeAsync(AFTER_GRACE_MS);

    expect(table.livingNames()).not.toContain('p6');
    // Never told that nobody is awaited: their phones would buzz again
    expect(
      phone(0)
        .received.slice(before)
        .filter(({ event }) => event === 'day:night-waits-for')
        .map(({ args }) => args)
    ).toEqual([[['p0', 'p1', 'p2', 'p3', 'p4']]]);
  });

  it('ends the game when the last werewolf leaves', async () => {
    table.phone(0).drop();
    await vi.advanceTimersByTimeAsync(AFTER_GRACE_MS);
    expect(table.phase()).toBe('FINISHED');
    expect(table.phone(1).count('alert:player-won')).toBe(1);
  });
});
