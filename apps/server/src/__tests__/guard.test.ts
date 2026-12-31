import type { LobbySettings, Role } from '@repo/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildRolesList } from '@/core/role-assignment';
import { CLIP_MS, type Phone, seatTable, type Table } from './helpers/table';

const ROLES: Role[] = [
  'WEREWOLF',
  'CUPID',
  'WITCH',
  'HUNTER',
  'SEER',
  'GUARD',
  'VILLAGER',
  'VILLAGER',
];

const [WOLF, CUPID, WITCH, HUNTER, SEER, GUARD, ANNA, BRUNO] = ROLES.keys();
const AFTER_GRACE_MS = 301_000;
const GUARD_TIMEOUT_MS = 60_000;

const SETTINGS: LobbySettings = {
  expectedPlayers: null,
  werewolfCount: null,
  debateSeconds: 120,
  hasCaptain: false,
  optionalRoles: ['GUARD'],
};

const seat = (roles: readonly Role[] = ROLES) =>
  seatTable(roles, CLIP_MS, { settings: SETTINGS });

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** Two players fall in love, then the seer looks, up to the guard's turn. */
async function playUntilGuard(table: Table, lovers = [WOLF, SEER]) {
  const cupid = table.phone(CUPID);
  await table.untilPrompted(cupid, 'cupid:pick-required');
  cupid.send(
    'cupid:lovers-pick',
    lovers.map((lover) => table.phone(lover).sid)
  );
  await table.untilPrompted(table.phone(lovers[0]), 'alert:player-is-lover');

  for (const lover of lovers) {
    table.phone(lover).send('alert:lover-closed-alert');
  }

  await seerLooks(table);
  await table.untilPrompted(table.phone(GUARD), 'guard:pick-required');
}

async function seerLooks(table: Table) {
  await table.untilPrompted(table.phone(SEER), 'seer:pick-required');
  table.phone(SEER).send('seer:picked-player', table.phone(CUPID).sid);
}

const protect = (table: Table, ward: number) =>
  table.phone(GUARD).send('guard:picked-player', table.phone(ward).sid);

async function devour(table: Table, victim: number) {
  const wolf = table.phone(WOLF);
  await table.untilPrompted(wolf, 'werewolf:pick-required');
  wolf.send('werewolf:player-voted', table.phone(victim).sid);
}

/**
 * The witch lets her victim die, if she is told of one, and may poison.
 * Whether she was told of one.
 */
async function witchPlays(table: Table, poisoned?: number) {
  const witch = table.phone(WITCH);
  const healsBefore = witch.count('witch:can-heal');
  await table.untilPrompted(witch, 'witch:pick-poison-player');
  const wasTold = witch.count('witch:can-heal') > healsBefore;

  if (poisoned === undefined) {
    witch.send('witch:skipped-poison');
  } else {
    witch.send('witch:poisoned-player', table.phone(poisoned).sid);
  }

  return wasTold;
}

/** Who the next dawn says died: the causes are only told at the end. */
async function dawnDeaths(table: Table) {
  await table.untilPrompted(table.phone(WOLF), 'night:deaths-announced');

  return table
    .phone(WOLF)
    .last('night:deaths-announced')[0]
    .map(({ playerName }) => playerName);
}

/** Everyone votes for another player: a tie, so nobody is executed. */
async function voteForNobody(table: Table) {
  await table.untilPrompted(table.phone(WOLF), 'day:voting-phase-start');
  const living = table.livingNames();

  const voters = table.phones.filter(({ name }) => living.includes(name));

  for (const [index, voter] of voters.entries()) {
    voter.send('day:player-voted', voters[(index + 1) % voters.length].sid);
  }
}

/** The day passes, night falls again and the guard is called. */
async function playUntilNextGuard(table: Table) {
  await voteForNobody(table);
  await seerLooks(table);
  await table.untilPrompted(table.phone(GUARD), 'guard:pick-required');
}

const targetNames = (phone: Phone) =>
  phone
    .last('guard:pick-required')[0]
    .map((target) => target.name)
    .toSorted();

const everyone = ROLES.map((_, index) => `p${index}`);

const allBut = (...seats: number[]) =>
  everyone.filter((_, index) => !seats.includes(index));

const allEvents = (table: Table) =>
  table.phones.flatMap((phone) => phone.received.map(({ event }) => event));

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

describe('dealing the guard', () => {
  it('needs the creator to turn it on, and a seat left for it', () => {
    expect(buildRolesList(12)).not.toContain('GUARD');
    expect(buildRolesList(6, null, ['GUARD'])).not.toContain('GUARD');
    expect(
      buildRolesList(7, null, ['GUARD']).filter((role) => role === 'GUARD')
    ).toHaveLength(1);
  });

  it('leaves the night as it was when nobody holds it', async () => {
    const table = seat(
      ROLES.map((role) => (role === 'GUARD' ? 'VILLAGER' : role))
    );

    const cupid = table.phone(CUPID);
    await table.untilPrompted(cupid, 'cupid:pick-required');
    cupid.send('cupid:lovers-pick', [
      table.phone(WOLF).sid,
      table.phone(SEER).sid,
    ]);
    await table.untilPrompted(table.phone(WOLF), 'alert:player-is-lover');
    table.phone(WOLF).send('alert:lover-closed-alert');
    table.phone(SEER).send('alert:lover-closed-alert');
    await seerLooks(table);
    await devour(table, ANNA);
    await witchPlays(table);
    expect(await dawnDeaths(table)).toEqual([`p${ANNA}`]);
    expect(allEvents(table)).not.toContain('guard:pick-required');
    expect(table.clips.filter((clip) => clip.startsWith('guard/'))).toEqual([]);

    const phases = table
      .phone(WOLF)
      .received.filter(({ event }) => event === 'game:phase-changed')
      .map(({ args }) => args[0]);

    expect(phases).not.toContain('GUARD');
  });
});

describe('the turn of the guard', () => {
  it('comes between the seer and the werewolves, for them alone', async () => {
    const table = seat();
    await playUntilGuard(table);
    expect(targetNames(table.phone(GUARD))).toEqual(everyone);
    protect(table, ANNA);
    await devour(table, BRUNO);
    expect(
      table.clips.slice(
        table.clips.indexOf('seer/falls-asleep'),
        table.clips.indexOf('werewolves/wake-up') + 1
      )
    ).toEqual([
      'seer/falls-asleep',
      'guard/wakes-up',
      'guard/falls-asleep',
      'werewolves/wake-up',
    ]);

    const asked = table.phones.filter(
      (phone) => phone.count('guard:pick-required') > 0
    );

    expect(asked.map((phone) => phone.name)).toEqual([`p${GUARD}`]);
  });

  it('refuses a pick from anybody else, or out of turn', async () => {
    const table = seat();
    const guard = table.phone(GUARD);
    guard.send('guard:picked-player', table.phone(ANNA).sid);
    expect(guard.last('alert:action-error')).toEqual([
      'Guard action is not allowed now',
    ]);
    await playUntilGuard(table);
    const wolf = table.phone(WOLF);
    wolf.send('guard:picked-player', wolf.sid);
    expect(wolf.last('alert:action-error')).toEqual([
      'Guard action is not allowed now',
    ]);
    expect(table.phase()).toBe('GUARD');

    // The first pick counts, a second tap does not
    protect(table, ANNA);
    protect(table, BRUNO);
    await devour(table, ANNA);
    await witchPlays(table);
    expect(await dawnDeaths(table)).toEqual([]);
  });

  it.each([['nobody-has-this-id'], [undefined], [null], [{}]])(
    'asks again after a pick of %s',
    async (pick) => {
      const table = seat();
      const guard = table.phone(GUARD);
      await playUntilGuard(table);
      guard.send('guard:picked-player', pick);
      expect(table.phase()).toBe('GUARD');
      expect(guard.count('guard:pick-required')).toBe(2);
      protect(table, ANNA);
      await table.untilPhase('WEREWOLF');
    }
  );

  it('ends by itself, protecting nobody, and lifts the restriction', async () => {
    const table = seat();
    await playUntilGuard(table);
    protect(table, ANNA);
    await devour(table, BRUNO);
    await witchPlays(table);
    await dawnDeaths(table);

    await playUntilNextGuard(table);
    expect(targetNames(table.phone(GUARD))).toEqual(allBut(ANNA, BRUNO));
    await wait(GUARD_TIMEOUT_MS);
    expect(table.phone(GUARD).last('game:phase-timed-out')).toEqual(['GUARD']);
    await devour(table, HUNTER);
    await witchPlays(table);
    await table.untilPrompted(table.phone(HUNTER), 'hunter:pick-required');
    table.phone(HUNTER).send('hunter:killed-player', table.phone(CUPID).sid);
    await voteForNobody(table);
    await seerLooks(table);
    await table.untilPrompted(table.phone(GUARD), 'guard:pick-required');
    expect(targetNames(table.phone(GUARD))).toContain(`p${ANNA}`);
  });

  it('is skipped once they are dead', async () => {
    const table = seat();
    await playUntilGuard(table);
    protect(table, ANNA);
    await devour(table, GUARD);
    await witchPlays(table);
    expect(await dawnDeaths(table)).toEqual([`p${GUARD}`]);
    await voteForNobody(table);
    // The narrator turned their card over before the vote
    expect(table.clips).toContain('reveal/guard');
    await seerLooks(table);
    await devour(table, ANNA);
    expect(table.clips).not.toContain('guard/wakes-up-short');
    expect(table.phone(GUARD).count('guard:pick-required')).toBe(1);

    // Whom they protected last is on their own from now on
    await witchPlays(table);
    expect(await dawnDeaths(table)).toEqual([`p${ANNA}`]);
  });
});

describe('a player under protection', () => {
  it('survives the werewolves, and nobody is told', async () => {
    const table = seat();
    await playUntilGuard(table);
    protect(table, ANNA);
    await devour(table, ANNA);
    const before = table.phones.map((phone) => phone.received.length);

    // The witch hears of no victim, so she keeps her potion
    expect(await witchPlays(table)).toBe(false);
    expect(table.clips).toContain('witch/wakes-up-with-a-potion-left');
    expect(table.runtime.game.canWitchHeal()).toBe(true);
    expect(await dawnDeaths(table)).toEqual([]);
    await wait(CLIP_MS);
    expect(table.clips).toContain('dawn/nobody-died');
    expect(table.livingNames()).toEqual(everyone);

    // What the phones heard since names neither the guard nor the player
    const told = table.phones.flatMap((phone, index) =>
      phone.received.slice(before[index])
    );

    expect(
      told.filter(({ event }) => event !== 'witch:pick-poison-player')
    ).not.toEqual([]);
    expect(JSON.stringify(told.map(({ args }) => args))).not.toContain('GUARD');
    expect(
      table.phone(GUARD).received.filter(({ event }) => event.includes('guard'))
    ).toHaveLength(1);

    // Her potion still heals the next night's victim
    await playUntilNextGuard(table);
    protect(table, BRUNO);
    await devour(table, ANNA);
    await table.untilPrompted(table.phone(WITCH), 'witch:can-heal');
    table.phone(WITCH).send('witch:healed-player');
    await witchPlays(table);
    expect(await dawnDeaths(table)).toEqual([]);
  });

  it('survives them just the same without a witch', async () => {
    const table = seat();
    await playUntilGuard(table);
    protect(table, ANNA);
    await devour(table, WITCH);
    await witchPlays(table);
    expect(await dawnDeaths(table)).toEqual([`p${WITCH}`]);

    await playUntilNextGuard(table);
    protect(table, BRUNO);
    await devour(table, BRUNO);
    expect(await dawnDeaths(table)).toEqual([]);
    await wait(CLIP_MS);
    expect(table.clips.at(-2)).toMatch(/^dawn\/nobody-died/);
    expect(table.livingNames()).toEqual(allBut(WITCH));
  });

  it('may be the guard', async () => {
    const table = seat();
    await playUntilGuard(table);
    protect(table, GUARD);
    await devour(table, GUARD);
    await witchPlays(table);
    expect(await dawnDeaths(table)).toEqual([]);
    await playUntilNextGuard(table);
    expect(targetNames(table.phone(GUARD))).toEqual(allBut(GUARD));
  });

  it('is never the same two nights running, but may be again later', async () => {
    const table = seat();
    const guard = table.phone(GUARD);
    await playUntilGuard(table);
    protect(table, ANNA);
    await devour(table, ANNA);
    await witchPlays(table);
    await dawnDeaths(table);

    await playUntilNextGuard(table);
    expect(targetNames(guard)).toEqual(allBut(ANNA));
    protect(table, ANNA);
    expect(guard.last('alert:action-error')).toEqual(['Invalid Guard target']);
    expect(table.phase()).toBe('GUARD');
    protect(table, BRUNO);
    await devour(table, ANNA);
    await witchPlays(table);
    expect(await dawnDeaths(table)).toEqual([`p${ANNA}`]);

    await playUntilNextGuard(table);
    expect(targetNames(guard)).toEqual(allBut(ANNA, BRUNO));
    protect(table, GUARD);
    await devour(table, GUARD);
    await witchPlays(table);
    expect(await dawnDeaths(table)).toEqual([]);

    await playUntilNextGuard(table);
    expect(targetNames(guard)).toEqual(allBut(ANNA, GUARD));
  });

  it('still dies of poison', async () => {
    const table = seat();
    await playUntilGuard(table);
    protect(table, ANNA);
    await devour(table, ANNA);
    await witchPlays(table, ANNA);
    expect(await dawnDeaths(table)).toEqual([`p${ANNA}`]);
  });

  it('still dies of grief', async () => {
    const table = seat();
    await playUntilGuard(table, [ANNA, BRUNO]);
    protect(table, ANNA);
    await devour(table, BRUNO);
    await witchPlays(table);
    await dawnDeaths(table);
    await wait(5 * CLIP_MS);
    expect(table.livingNames()).toEqual(allBut(ANNA, BRUNO));
  });

  it('keeps their lover alive too', async () => {
    const table = seat();
    await playUntilGuard(table, [ANNA, BRUNO]);
    protect(table, ANNA);
    await devour(table, ANNA);
    await witchPlays(table);
    await dawnDeaths(table);
    await wait(5 * CLIP_MS);
    expect(table.livingNames()).toEqual(everyone);
  });

  it('still dies of the hunter’s last shot', async () => {
    const table = seat();
    await playUntilGuard(table);
    protect(table, ANNA);
    await devour(table, HUNTER);
    await witchPlays(table);
    const hunter = table.phone(HUNTER);
    await table.untilPrompted(hunter, 'hunter:pick-required');
    hunter.send('hunter:killed-player', table.phone(ANNA).sid);
    await wait(5 * CLIP_MS);
    expect(table.livingNames()).toEqual(allBut(HUNTER, ANNA));
  });
});

describe('phones that lock or leave during the guard’s turn', () => {
  it('gives the guard their choice back, without last night’s player', async () => {
    const table = seat();
    const guard = table.phone(GUARD);
    await playUntilGuard(table);
    protect(table, ANNA);
    await devour(table, ANNA);
    await witchPlays(table);
    await dawnDeaths(table);
    await playUntilNextGuard(table);

    guard.drop();
    await wait(10_000);
    const { pendingPrompt } = guard.rejoin();
    expect(pendingPrompt?.kind).toBe('GUARD');
    expect(
      pendingPrompt?.kind === 'GUARD' &&
        pendingPrompt.targets.map(({ name }) => name).toSorted()
    ).toEqual(allBut(ANNA));

    // By the new socket ID, which is also their own as a target
    protect(table, GUARD);
    await devour(table, GUARD);
    await witchPlays(table);
    expect(await dawnDeaths(table)).toEqual([]);
  });

  it('follows whom they may protect to their new socket', async () => {
    const table = seat();
    const anna = table.phone(ANNA);
    await playUntilGuard(table);
    const oldSid = anna.sid;
    anna.drop();
    anna.rejoin();
    expect(anna.sid).not.toBe(oldSid);

    const offered = table
      .phone(GUARD)
      .last('guard:pick-required')[0]
      .map(({ socketId }) => socketId);

    expect(offered).toContain(anna.sid);
    expect(offered).not.toContain(oldSid);
    protect(table, ANNA);

    // Protected, they stay so when they come back once more
    await table.untilPrompted(table.phone(WOLF), 'werewolf:pick-required');
    anna.drop();
    anna.rejoin();
    table.phone(WOLF).send('werewolf:player-voted', anna.sid);
    await witchPlays(table);
    expect(await dawnDeaths(table)).toEqual([]);
  });

  it('goes on when they leave for good before choosing', async () => {
    vi.stubEnv('GUARD_TIMEOUT_MS', '0');
    const table = seat();
    await playUntilGuard(table);
    table.phone(GUARD).drop();
    await wait(AFTER_GRACE_MS);
    await table.untilPhase('WEREWOLF');
    await devour(table, ANNA);
    await witchPlays(table);
    expect(await dawnDeaths(table)).toContain(`p${ANNA}`);
  });

  it('no longer offers someone who left for good', async () => {
    vi.stubEnv('GUARD_TIMEOUT_MS', '0');
    const table = seat();
    await playUntilGuard(table);
    table.phone(ANNA).drop();
    await wait(AFTER_GRACE_MS);
    expect(targetNames(table.phone(GUARD))).toEqual(allBut(ANNA));
    expect(table.phase()).toBe('GUARD');
  });

  it('still protects when they leave after choosing', async () => {
    const table = seat();
    await playUntilGuard(table);
    protect(table, ANNA);
    await table.untilPrompted(table.phone(WOLF), 'werewolf:pick-required');
    table.phone(GUARD).drop();
    await wait(AFTER_GRACE_MS);
    table.phone(WOLF).send('werewolf:player-voted', table.phone(ANNA).sid);
    await witchPlays(table);
    await dawnDeaths(table);
    expect(table.livingNames()).toEqual(allBut(GUARD));
  });
});

it('forgets whom they protected when the game restarts', async () => {
  const table = seat();
  await playUntilGuard(table);
  protect(table, ANNA);
  await devour(table, BRUNO);
  await witchPlays(table);
  await dawnDeaths(table);
  // The only werewolf leaves, so the village wins
  table.phone(WOLF).drop();
  await table.untilPhase('FINISHED');
  await wait(CLIP_MS);
  table.phone(ANNA).send('game:restart');
  expect(table.phase()).toBe('LOBBY');

  table.phone(WOLF).connect();

  for (const phone of table.phones) {
    phone.send('player:join', phone.name, SETTINGS);
  }

  table.phone(0).send('lobby:start-game');
  await playUntilGuard(table);
  expect(targetNames(table.phone(GUARD))).toEqual(everyone);
});
