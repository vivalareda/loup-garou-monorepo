import type { LobbySettings, Role } from '@repo/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Phone, seatTable, type Table } from './helpers/table';

/** Three werewolves: p0, p1 and p2. */
const ROLES: Role[] = [
  'WEREWOLF',
  'WEREWOLF',
  'WEREWOLF',
  'CUPID',
  'WITCH',
  'HUNTER',
  'SEER',
  'VILLAGER',
  'VILLAGER',
  'VILLAGER',
];

const SETTINGS: LobbySettings = {
  expectedPlayers: null,
  werewolfCount: 3,
};

const GRACE_MS = 300_000;

let table: Table;
let wolves: Phone[];

beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  table = seatTable(ROLES, undefined, { settings: SETTINGS });
  wolves = [table.phone(0), table.phone(1), table.phone(2)];
  // Cupid, the lovers and the seer let their time run out
  await table.untilPrompted(table.phone(0), 'werewolf:pick-required');
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Who votes for whom, as `phone` was last told, by name. */
const seenBy = (phone: Phone) => {
  const [tallies, voters = {}] = phone.last('werewolf:current-votes');

  const counts = Object.fromEntries(
    Object.entries(voters).map(([sid, names]) => [sid, names.length])
  );

  expect(counts).toEqual(tallies);

  return Object.fromEntries(
    Object.entries(voters).map(([sid, names]) => [
      table.phones.find((other) => other.sid === sid)?.name ?? sid,
      names,
    ])
  );
};

describe('the werewolves’ votes', () => {
  it('are shown by name to every werewolf, voter or not, and to nobody else', () => {
    table.phone(0).send('werewolf:player-voted', table.phone(7).sid);
    table.phone(1).send('werewolf:player-voted', table.phone(8).sid);

    for (const wolf of wolves) {
      expect(seenBy(wolf)).toEqual({ p7: ['p0'], p8: ['p1'] });
    }

    // Moving one's own vote takes nothing from the others'
    table.phone(0).send('werewolf:player-voted', table.phone(8).sid);

    for (const wolf of wolves) {
      expect(seenBy(wolf)).toEqual({ p8: ['p0', 'p1'] });
    }

    for (const phone of table.phones.slice(3)) {
      phone.drop();
      phone.rejoin();
      expect(phone.count('werewolf:current-votes')).toBe(0);
    }
  });

  it('come back to a werewolf who reconnects', () => {
    table.phone(0).send('werewolf:player-voted', table.phone(7).sid);
    table.phone(1).drop();
    const before = table.phone(1).count('werewolf:current-votes');
    expect(table.phone(1).rejoin().pendingPrompt?.kind).toBe('WEREWOLF');
    expect(table.phone(1).count('werewolf:current-votes')).toBe(before + 1);
    expect(seenBy(table.phone(1))).toEqual({ p7: ['p0'] });
  });

  it('follow a target whose phone reconnects', () => {
    table.phone(0).send('werewolf:player-voted', table.phone(7).sid);
    table.phone(7).drop();
    table.phone(7).rejoin();

    for (const wolf of wolves) {
      expect(seenBy(wolf)).toEqual({ p7: ['p0'] });
    }
  });

  it('leave out a werewolf who is away, whose vote does not count', () => {
    table.phone(0).send('werewolf:player-voted', table.phone(7).sid);
    table.phone(1).send('werewolf:player-voted', table.phone(8).sid);
    table.phone(0).drop();
    expect(seenBy(table.phone(2))).toEqual({ p8: ['p1'] });

    table.phone(0).rejoin();
    expect(seenBy(table.phone(2))).toEqual({ p7: ['p0'], p8: ['p1'] });
  });

  it('are shown again to a werewolf whose victim left for good', async () => {
    table.phone(0).send('werewolf:player-voted', table.phone(7).sid);
    table.phone(1).send('werewolf:player-voted', table.phone(8).sid);
    table.phone(7).drop();
    await vi.advanceTimersByTimeAsync(GRACE_MS);

    const order = table.phone(0).received.map(({ event }) => event);
    expect(order.lastIndexOf('werewolf:current-votes')).toBeGreaterThan(
      // Which clears the votes on the phone
      order.lastIndexOf('werewolf:pick-required')
    );

    for (const wolf of wolves) {
      expect(seenBy(wolf)).toEqual({ p8: ['p1'] });
    }
  });
});
