import type { LobbySettings, Role } from '@repo/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLIP_MS, type Phone, seatTable, type Table } from './helpers/table';

/** How the optional roles act on each other, all of them in one game. */
const ROLES: Role[] = [
  'WEREWOLF',
  'CUPID',
  'WITCH',
  'SEER',
  'ELDER',
  'GUARD',
  'SCAPEGOAT',
  'VILLAGE_IDIOT',
  'VILLAGER',
  'VILLAGER',
  'VILLAGER',
  'VILLAGER',
];

const WOLF = 0;
const CUPID = 1;
const SEER = 3;
const ELDER = 4;
const GUARD = 5;
const SCAPEGOAT = 6;
const IDIOT = 7;

/** Villagers without a power; the first two are in love. */
const [ANN, BOB, CARL, DAN] = [8, 9, 10, 11];

/** The vote opens as soon as the deaths are told. */
const NO_DEBATE: LobbySettings = {
  expectedPlayers: null,
  werewolfCount: null,
  debateSeconds: null,
};

const seat = (captains: number[] = [], roles = ROLES) =>
  seatTable(roles, CLIP_MS, { captains, settings: NO_DEBATE });

type Night = {
  victim: number;
  /** Whom the Salvateur protects. */
  ward?: number;
  lovers?: readonly [number, number];
};

/** Plays a night, everyone answering at once, until the village votes. */
async function sleepUntilVote(
  table: Table,
  { victim, ward = GUARD, lovers = [ANN, BOB] }: Night
) {
  const sid = (index: number) => table.phone(index).sid;
  const read = new Map(table.phones.map((p) => [p, p.received.length]));
  const actions = table.runtime.segmentsManager.getGameActions();
  const dawns = table.phone(WOLF).count('night:deaths-announced');

  const answers = new Map<string, (phone: Phone) => void>(
    Object.entries({
      'cupid:pick-required': (phone) =>
        phone.send('cupid:lovers-pick', lovers.map(sid)),
      'alert:player-is-lover': (phone) =>
        phone.send('alert:lover-closed-alert'),
      'seer:pick-required': (phone) =>
        phone.send('seer:picked-player', sid(WOLF)),
      'guard:pick-required': (phone) =>
        phone.send('guard:picked-player', sid(ward)),
      'werewolf:pick-required': (phone) =>
        phone.send('werewolf:player-voted', sid(victim)),
      'witch:can-heal': (phone) => phone.send('witch:skipped-heal'),
      'witch:pick-poison-player': (phone) => phone.send('witch:skipped-poison'),
    })
  );

  for (let waited = 0; waited < 10 * 60_000; waited += 500) {
    await vi.advanceTimersByTimeAsync(500);

    if (
      table.phone(WOLF).count('night:deaths-announced') > dawns &&
      actions.isDayVotingOpen()
    ) {
      return;
    }

    for (const phone of table.phones) {
      const fresh = phone.received.slice(read.get(phone));
      read.set(phone, phone.received.length);

      for (const { event } of fresh) {
        answers.get(event)?.(phone);
      }
    }
  }

  throw new Error('The village never voted');
}

/** `voters` share their votes equally between `accused`. */
async function vote(table: Table, accused: number[], voters?: number[]) {
  const living = table.phones.filter((phone) =>
    table.livingNames().includes(phone.name)
  );

  const voting = voters?.map((index) => table.phone(index)) ?? living;

  for (const [index, voter] of voting.entries()) {
    voter.send(
      'day:player-voted',
      table.phone(accused[index % accused.length] ?? 0).sid
    );
  }

  await vi.advanceTimersByTimeAsync(0);
}

const nightDeaths = (table: Table) =>
  table
    .phone(WOLF)
    .last('night:deaths-announced')[0]
    .map(({ playerName }) => playerName);

const dayDeaths = (table: Table) =>
  table
    .phone(WOLF)
    .last('day:deaths-announced')[0]
    .map(({ playerName, cause }) => [playerName, cause]);

const but = (...absent: number[]) =>
  [...ROLES.keys()].filter((index) => !absent.includes(index));

/** The village votes the Ancien out, then sleeps: p10 dies in the night. */
async function losePowers(table: Table) {
  await sleepUntilVote(table, { victim: CUPID });
  await vote(table, [ELDER]);
  await sleepUntilVote(table, { victim: CARL });
  expect(table.runtime.game.arePowersLost()).toBe(true);
}

/** The village pardons its idiot, then sleeps: p10 dies in the night. */
async function pardonIdiot(table: Table) {
  await sleepUntilVote(table, { victim: CUPID });
  await vote(table, [IDIOT]);
  await sleepUntilVote(table, { victim: CARL, ward: DAN });
  expect(table.runtime.game.getPardonedIdiot()?.getName()).toBe('p7');
}

/** CARL is the hunter here. */
const WITH_HUNTER = ROLES.with(CARL, 'HUNTER');

/** What the narrator says from `clip` on, once night has fallen. */
const toldFrom = async (table: Table, clip: string) => {
  await table.untilPhase('SEER');

  return table.clips.slice(table.clips.lastIndexOf(clip));
};

/** A tie: the Bouc émissaire pays, and lets the werewolf vote tomorrow. */
async function sacrifice(table: Table) {
  const scapegoat = table.phone(SCAPEGOAT);
  await vote(table, [WOLF, DAN, SEER]);
  await table.untilPrompted(scapegoat, 'scapegoat:pick-required');
  scapegoat.send('scapegoat:picked-voters', [table.phone(WOLF).sid]);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the Salvateur and the Ancien', () => {
  it('keeps the Ancien’s spare life when the attack was blocked', async () => {
    const table = seat();

    await sleepUntilVote(table, { victim: ELDER, ward: ELDER });
    expect(nightDeaths(table)).toEqual([]);
    await vote(table, [IDIOT]);

    // Unprotected: this is the attack they survive
    await sleepUntilVote(table, { victim: ELDER });
    expect(nightDeaths(table)).toEqual([]);
    await vote(table, [CARL], but(IDIOT));

    await sleepUntilVote(table, { victim: ELDER, ward: DAN });
    expect(nightDeaths(table)).toEqual(['p4']);
    expect(table.runtime.game.arePowersLost()).toBe(false);
  });

  it('takes the Salvateur’s turns away with the powers', async () => {
    const table = seat();
    await losePowers(table);

    expect(table.phone(GUARD).count('guard:pick-required')).toBe(1);
    expect(table.phone(SEER).count('seer:pick-required')).toBe(1);
    expect(nightDeaths(table)).toEqual(['p10']);
    expect(table.clips).not.toContain('guard/wakes-up-short');
  });
});

describe('the Bouc émissaire once the powers are lost', () => {
  it('leaves the tie to the captain', async () => {
    const table = seat([DAN]);
    await losePowers(table);
    await vote(table, [ANN, DAN, SEER]);
    const captain = table.phone(DAN);
    await table.untilPrompted(captain, 'captain:pick-required');
    captain.send('captain:picked-player', table.phone(SEER).sid);
    await vi.advanceTimersByTimeAsync(CLIP_MS);

    expect(dayDeaths(table)).toEqual([['p3', 'DAY_VOTE']]);
    expect(table.livingNames()).toContain('p6');
    expect(table.phone(WOLF).count('day:scapegoat-pays')).toBe(0);
  });

  it('does not die without a captain either', async () => {
    const table = seat();
    await losePowers(table);
    await vote(table, [ANN, DAN, SEER]);
    await vi.advanceTimersByTimeAsync(CLIP_MS);

    expect(table.clips).toContain('day/nobody-is-executed');
    expect(table.clips).not.toContain('day/scapegoat-pays');
    expect(table.livingNames()).toContain('p6');
  });
});

describe('the Idiot and the powers', () => {
  it('dies of the vote like anyone once they are lost', async () => {
    const table = seat();
    await losePowers(table);
    await vote(table, [IDIOT]);
    await vi.advanceTimersByTimeAsync(2 * CLIP_MS);

    expect(dayDeaths(table)).toEqual([['p7', 'DAY_VOTE']]);
    expect(table.phone(WOLF).count('day:idiot-pardoned')).toBe(0);
    expect(table.clips).not.toContain('day/idiot-is-pardoned');
  });

  it('stays pardoned, without a vote, when they are lost later', async () => {
    const table = seat();
    await pardonIdiot(table);
    await vote(table, [ELDER], but(IDIOT, CUPID, CARL));
    await sleepUntilVote(table, { victim: DAN });

    expect(table.runtime.game.arePowersLost()).toBe(true);
    expect(table.livingNames()).toContain('p7');

    const { pardonedIdiotName, arePowersLost } = table.phone(IDIOT).rejoin();
    expect({ pardonedIdiotName, arePowersLost }).toEqual({
      pardonedIdiotName: 'p7',
      arePowersLost: true,
    });
    await vote(table, [ANN], but(IDIOT, CUPID, CARL, ELDER, DAN));
    await vi.advanceTimersByTimeAsync(2 * CLIP_MS);
    expect(dayDeaths(table)[0]).toEqual(['p8', 'DAY_VOTE']);
  });
});

describe('the Idiot and the Bouc émissaire', () => {
  it('does not take a pardoned idiot for a choice of voters', async () => {
    const table = seat();
    await pardonIdiot(table);

    // Everyone else is asked on both days
    expect(table.phone(SEER).count('day:voting-phase-start')).toBe(2);
    expect(table.clips).not.toContain('day/only-the-chosen-vote');
    expect(table.runtime.game.isVoteLimited()).toBe(false);
  });

  it('never offers the pardoned idiot as a voter', async () => {
    const table = seat();
    const scapegoat = table.phone(SCAPEGOAT);
    await pardonIdiot(table);
    await vote(table, [WOLF, DAN, SEER], but(IDIOT, CUPID, CARL));
    await table.untilPrompted(scapegoat, 'scapegoat:pick-required');

    const [targets] = scapegoat.last('scapegoat:pick-required');
    expect(targets.map(({ name }) => name)).toEqual(
      but(IDIOT, CUPID, CARL, SCAPEGOAT).map((index) => `p${index}`)
    );

    // They can't be slipped in either
    scapegoat.send('scapegoat:picked-voters', [table.phone(IDIOT).sid]);
    expect(scapegoat.last('alert:action-error')).toEqual([
      'Invalid Scapegoat pick',
    ]);

    // The vote of the one they choose is enough
    scapegoat.send('scapegoat:picked-voters', [table.phone(DAN).sid]);
    await sleepUntilVote(table, { victim: ELDER });
    expect(table.clips).toContain('day/only-the-chosen-vote');
    await vote(table, [SEER], [DAN]);
    await vi.advanceTimersByTimeAsync(2 * CLIP_MS);
    expect(dayDeaths(table)).toEqual([['p3', 'DAY_VOTE']]);
  });
});

describe('the cards of the dead', () => {
  it('turn over for the Ancien who dies of grief for the Bouc émissaire', async () => {
    const table = seat();
    await sleepUntilVote(table, { victim: CUPID, lovers: [SCAPEGOAT, ELDER] });
    await sacrifice(table);

    expect(await toldFrom(table, 'day/scapegoat-pays')).toEqual([
      'day/scapegoat-pays',
      'day/victim-had-a-lover',
      'reveal/elder',
      'night/village-falls-asleep-short',
    ]);
    // Grief costs the villagers nothing
    expect(table.runtime.game.arePowersLost()).toBe(false);
  });

  it('come before the loss when the hunter, grieving, shoots the Ancien', async () => {
    const table = seat([DAN], WITH_HUNTER);
    const hunter = table.phone(CARL);
    await sleepUntilVote(table, { victim: CUPID, lovers: [SCAPEGOAT, CARL] });
    await sacrifice(table);
    await table.untilPrompted(hunter, 'hunter:pick-required');
    hunter.send('hunter:killed-player', table.phone(ELDER).sid);
    await table.untilPhase('WEREWOLF');

    expect(table.phone(DAN).count('captain:pick-required')).toBe(0);
    expect(
      table.clips.slice(table.clips.indexOf('day/scapegoat-pays'))
    ).toEqual([
      'day/scapegoat-pays',
      'day/victim-had-a-lover',
      'day/grieving-lover-is-hunter',
      'hunter/fires',
      'reveal/hunter-and-target',
      'elder/powers-are-lost',
      'night/village-falls-asleep-short',
    ]);

    // The choice made before the loss stands
    await sleepUntilVote(table, { victim: DAN });
    expect(table.clips.slice(-2)).toEqual([
      'day/vote-begins',
      'day/only-the-chosen-vote',
    ]);
  });

  it('include that of the pardoned idiot, with the one they loved', async () => {
    const table = seat();
    await sleepUntilVote(table, { victim: CUPID, lovers: [IDIOT, ANN] });
    await vote(table, [IDIOT]);
    await sleepUntilVote(table, { victim: CARL, ward: DAN });
    await vote(table, [ANN], but(IDIOT, CUPID, CARL));

    expect(await toldFrom(table, 'day/someone-is-condemned')).toEqual([
      'day/someone-is-condemned',
      'day/victim-had-a-lover',
      'reveal/lovers',
      'night/village-falls-asleep-short',
    ]);
    expect(table.livingNames()).not.toContain('p7');
  });

  it('know the idiot pardoned before the powers were lost', async () => {
    const table = seat();
    await pardonIdiot(table);
    await vote(table, [ELDER], but(IDIOT, CUPID, CARL));
    await sleepUntilVote(table, { victim: IDIOT });

    expect(nightDeaths(table)).toEqual(['p7']);
    expect(table.clips.slice(-2)).toEqual([
      'reveal/pardoned-idiot',
      'day/vote-begins',
    ]);
  });
});
