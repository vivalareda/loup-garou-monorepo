import type { Role } from '@repo/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Phone, seatTable, type Table } from './helpers/table';

/**
 * Games played to the end: the werewolves win only once no villager is left,
 * so the last few players still sleep, vote and take their turns.
 */

type Night = {
  wolves: readonly Phone[];
  devoured: Phone;
  witch?: Phone;
  heals?: boolean;
};

/** The first night: Cupid unites `lovers`, who read their alert. */
async function unite(table: Table, lovers: readonly [Phone, Phone]) {
  const cupid = table.phone(1);
  await table.untilPrompted(cupid, 'cupid:pick-required');
  cupid.send(
    'cupid:lovers-pick',
    lovers.map((lover) => lover.sid)
  );
  await table.untilPrompted(lovers[1], 'alert:player-is-lover');

  for (const lover of lovers) {
    lover.send('alert:lover-closed-alert');
  }
}

/** A night without poison; `heals` is left out when the witch isn't asked. */
async function playNight(
  table: Table,
  { wolves, devoured, witch, heals }: Night
) {
  const [firstWolf = table.phone(0)] = wolves;
  await table.untilPrompted(firstWolf, 'werewolf:pick-required');

  for (const wolf of wolves) {
    wolf.send('werewolf:player-voted', devoured.sid);
  }

  if (witch && heals !== undefined) {
    await table.untilPrompted(witch, 'witch:can-heal');
    witch.send(heals ? 'witch:healed-player' : 'witch:skipped-heal');
  }

  if (witch) {
    await table.untilPrompted(witch, 'witch:pick-poison-player');
    witch.send('witch:skipped-poison');
  }
}

/** Everyone alive votes `target` out, who votes for the first of them. */
async function voteOut(table: Table, target: Phone) {
  await table.untilPrompted(target, 'day:voting-phase-start');
  const living = table.livingNames();

  const others = table.phones.filter(
    (phone) => phone !== target && living.includes(phone.name)
  );

  for (const phone of others) {
    phone.send('day:player-voted', target.sid);
  }

  target.send('day:player-voted', others[0]?.sid);
}

/** The last two each vote for the other. */
async function voteForEachOther(table: Table, left: Phone, right: Phone) {
  await table.untilPrompted(left, 'day:voting-phase-start');
  left.send('day:player-voted', right.sid);
  right.send('day:player-voted', left.sid);
}

const winnerFor = (phone: Phone) =>
  phone.last('alert:player-won')[0].winningFaction;

const errors = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  errors.mockReset();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(errors);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();

  if (errors.mock.calls.length > 0) {
    throw new Error(`Logged errors: ${JSON.stringify(errors.mock.calls)}`);
  }
});

/**
 * Plays until only the werewolves and `survivor` (WITCH or HUNTER) are left:
 * the couple die the first night, and Cupid is voted out the next day.
 */
async function leaveOneVillager(
  survivor: Role,
  {
    wolfCount = 1,
    captains = [],
  }: { wolfCount?: number; captains?: readonly number[] } = {}
) {
  const roles: Role[] = [
    'WEREWOLF',
    'CUPID',
    'WITCH',
    survivor === 'WITCH' ? 'VILLAGER' : survivor,
    'VILLAGER',
    ...Array.from<unknown, Role>({ length: wolfCount - 1 }, () => 'WEREWOLF'),
  ];

  const table = seatTable(roles, undefined, { captains });
  const [firstWolf, cupid, witch, third, fourth, ...otherWolves] = table.phones;

  if (!firstWolf || !cupid || !witch || !third || !fourth) {
    throw new Error('Five seats at least');
  }

  const wolves = [firstWolf, ...otherWolves];

  const [last, beloved] =
    survivor === 'WITCH' ? [witch, third] : [third, witch];

  await unite(table, [beloved, fourth]);
  await playNight(table, { wolves, devoured: fourth, witch, heals: false });
  await voteOut(table, cupid);

  return { table, wolves, wolf: firstWolf, last };
}

describe('the last players', () => {
  it('are one villager against two werewolves, until the night', async () => {
    const { table, wolves, last } = await leaveOneVillager('HUNTER', {
      wolfCount: 2,
    });

    await playNight(table, { wolves, devoured: last });
    await table.untilPrompted(last, 'hunter:pick-required');
    expect(last.last('hunter:pick-required')[0]).toHaveLength(2);
    last.send('hunter:killed-player', table.phone(0).sid);
    await table.untilPhase('FINISHED');

    expect(table.livingNames()).toEqual(['p5']);
    expect(winnerFor(table.phone(5))).toBe('werewolves');
  });

  it('are the hunter, whose last shot decides for the village', async () => {
    const { table, wolves, wolf, last } = await leaveOneVillager('HUNTER');
    await playNight(table, { wolves, devoured: last });
    await table.untilPrompted(last, 'hunter:pick-required');
    last.send('hunter:killed-player', wolf.sid);
    await table.untilPhase('FINISHED');

    expect(table.livingNames()).toEqual([]);
    expect(winnerFor(last)).toBe('villagers');
  });

  it('may all leave before the hunter has shot', async () => {
    vi.stubEnv('DISCONNECT_GRACE_MS', '20000');
    const { table, wolves, wolf, last } = await leaveOneVillager('HUNTER');
    await playNight(table, { wolves, devoured: last });
    await table.untilPrompted(last, 'hunter:pick-required');
    wolf.drop();
    await table.untilPhase('FINISHED');

    expect(table.livingNames()).toEqual([]);
    expect(winnerFor(last)).toBe('villagers');
  });

  it('are the witch, who heals herself, ties the vote and dies', async () => {
    const { table, wolves, wolf, last } = await leaveOneVillager('WITCH');
    // She kept her potion the first night
    const attack = { wolves, devoured: last, witch: last };
    await playNight(table, { ...attack, heals: true });
    await voteForEachOther(table, wolf, last);
    expect(last.last('witch:can-heal')).toEqual([last.sid]);
    expect(table.clips).toContain('dawn/nobody-died');
    await playNight(table, attack);
    await table.untilPhase('FINISHED');

    expect(table.clips).toContain('day/nobody-is-executed');
    expect(table.livingNames()).toEqual(['p0']);
    expect(winnerFor(wolf)).toBe('werewolves');
  });

  it.each([
    { captain: 0, name: 'werewolf', winner: 'werewolves' },
    { captain: 2, name: 'witch', winner: 'villagers' },
  ])(
    'are decided by the $name when they are the captain',
    async ({ captain, winner }) => {
      const { table, wolves, wolf, last } = await leaveOneVillager('WITCH', {
        captains: [captain],
      });

      await playNight(table, {
        wolves,
        devoured: last,
        witch: last,
        heals: true,
      });
      await voteForEachOther(table, wolf, last);
      await table.untilPhase('FINISHED');

      expect(table.clips).toContain('day/captain-is-spared');
      expect(winnerFor(table.phone(captain))).toBe(winner);
    }
  );

  it('are a couple of both camps and a werewolf, who devours them', async () => {
    const table = seatTable([
      'WEREWOLF',
      'CUPID',
      'WITCH',
      'VILLAGER',
      'WEREWOLF',
    ]);

    const cupid = table.phone(1);
    const witch = table.phone(2);
    const beloved = table.phone(3);
    const wolves = [table.phone(0), table.phone(4)];
    await unite(table, [table.phone(0), beloved]);
    await playNight(table, { wolves, devoured: cupid, witch, heals: false });
    await voteOut(table, witch);
    // The beloved is the only one left to devour, even for their lover
    await playNight(table, { wolves, devoured: beloved });
    await table.untilPhase('FINISHED');

    expect(table.livingNames()).toEqual(['p4']);
    expect(winnerFor(table.phone(4))).toBe('werewolves');
    expect(table.phone(0).count('alert:player-lost')).toBe(1);
  });

  it('may leave right after the vote: nobody is asked to vote again', async () => {
    vi.stubEnv('DISCONNECT_GRACE_MS', '20000');
    const { table, wolf, last } = await leaveOneVillager('WITCH');
    await table.untilPrompted(wolf, 'werewolf:pick-required');
    const asked = wolf.count('werewolf:pick-required');
    wolf.send('werewolf:player-voted', last.sid);
    await table.untilPrompted(last, 'witch:can-heal');
    last.drop();
    await table.untilPhase('FINISHED');

    expect(wolf.count('werewolf:pick-required')).toBe(asked);
    expect(winnerFor(wolf)).toBe('werewolves');
  });

  it('may be a couple who both leave while the werewolf hunts', async () => {
    vi.stubEnv('DISCONNECT_GRACE_MS', '20000');
    const table = seatTable(['WEREWOLF', 'CUPID', 'WITCH', 'HUNTER']);
    const wolf = table.phone(0);
    const cupid = table.phone(1);
    const witch = table.phone(2);
    const hunter = table.phone(3);
    await unite(table, [witch, hunter]);
    await playNight(table, {
      wolves: [wolf],
      devoured: cupid,
      witch,
      heals: false,
    });
    await table.untilPrompted(wolf, 'day:voting-phase-start');
    wolf.send('day:player-voted', witch.sid);
    witch.send('day:player-voted', hunter.sid);
    hunter.send('day:player-voted', wolf.sid);
    await table.untilPrompted(wolf, 'werewolf:pick-required');

    // The one who grieves is still to be told dead when nobody is left to hunt
    witch.drop();
    await vi.advanceTimersByTimeAsync(1000);
    hunter.drop();
    await table.untilPhase('FINISHED');

    expect(winnerFor(wolf)).toBe('werewolves');
  });
});
