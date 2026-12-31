import type { DayVote, Role } from '@repo/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLIP_MS, type Phone, seatTable, type Table } from './helpers/table';

/** p2 and p4 are in love, and p5 is devoured the first night. */
const ROLES: Role[] = [
  'WEREWOLF',
  'CUPID',
  'WITCH',
  'HUNTER',
  'SEER',
  'VILLAGER',
  'VILLAGER',
];

type Night = { poisoned?: Phone; healed?: boolean };

/** Plays the first night, up to the dawn. */
async function playUntilDawn(
  table: Table,
  { poisoned, healed = false }: Night = {}
) {
  const wolf = table.phone(0);
  const cupid = table.phone(1);
  const witch = table.phone(2);
  const seer = table.phone(4);
  await table.untilPrompted(cupid, 'cupid:pick-required');
  cupid.send('cupid:lovers-pick', [witch.sid, seer.sid]);
  await table.untilPrompted(seer, 'alert:player-is-lover');
  witch.send('alert:lover-closed-alert');
  seer.send('alert:lover-closed-alert');
  await table.untilPrompted(seer, 'seer:pick-required');
  seer.send('seer:picked-player', cupid.sid);
  await table.untilPrompted(wolf, 'werewolf:pick-required');
  wolf.send('werewolf:player-voted', table.phone(5).sid);
  await table.untilPrompted(witch, 'witch:can-heal');
  witch.send(healed ? 'witch:healed-player' : 'witch:skipped-heal');
  await table.untilPrompted(witch, 'witch:pick-poison-player');

  if (poisoned) {
    witch.send('witch:poisoned-player', poisoned.sid);
  } else {
    witch.send('witch:skipped-poison');
  }

  await table.untilPhase('DAY');
}

async function openVote(table: Table) {
  await table.untilPrompted(table.phone(0), 'day:voting-phase-start');
}

const names = (deaths: { playerName: string }[] | undefined) =>
  deaths?.map((death) => death.playerName);

const pairs = (votes: DayVote[] | undefined) =>
  votes?.map(({ voterName, targetName }) => `${voterName}>${targetName}`);

/** What the server sent this phone since `from`, as text. */
const sentSince = (phone: Phone, from: number) =>
  JSON.stringify(phone.received.slice(from));

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The phone of `name`. */
const byName = (table: Table, name: string) => {
  const phone = table.phones.find((other) => other.name === name);

  if (!phone) {
    throw new Error(`No ${name}`);
  }

  return phone;
};

const cast = (table: Table, votes: readonly string[]) => {
  for (const vote of votes) {
    const [voter = '', target = ''] = vote.split('>');
    byName(table, voter).send('day:player-voted', byName(table, target).sid);
  }
};

/** What a phone was told killed each of the night's dead. */
const causes = (phone: Phone) =>
  phone
    .last('night:deaths-announced')[0]
    .map(({ playerName, cause }) => [playerName, cause]);

describe('the night’s deaths', () => {
  it('reach every phone once the narrator has told them, never before', async () => {
    const table = seatTable(ROLES, CLIP_MS, { captains: [6] });
    const reader = table.phone(6);
    const from = reader.received.length;
    await playUntilDawn(table);
    expect(table.clips.at(-1)).toBe('dawn/village-wakes-up');
    await vi.advanceTimersByTimeAsync(CLIP_MS);
    expect(table.clips.at(-1)).toBe('dawn/someone-died');
    // Still talking: not a word on any phone
    await vi.advanceTimersByTimeAsync(CLIP_MS - 100);
    expect(sentSince(reader, from)).not.toContain('"p5"');
    reader.drop();
    expect(reader.rejoin().news).toBeUndefined();

    await vi.advanceTimersByTimeAsync(100);

    for (const phone of table.phones) {
      expect(names(phone.last('night:deaths-announced')[0])).toEqual(['p5']);
    }
  });

  it('do not say how anyone died, except to themself', async () => {
    const table = seatTable(ROLES);
    const devoured = table.phone(5);
    const poisoned = table.phone(6);
    await playUntilDawn(table, { poisoned });
    await openVote(table);

    expect(causes(devoured)).toEqual([
      ['p5', 'WEREWOLVES'],
      ['p6', undefined],
    ]);
    expect(causes(poisoned)).toEqual([
      ['p5', undefined],
      ['p6', 'WITCH_POISON'],
    ]);

    const SECRETS = /WEREWOLVES|WITCH_POISON/;

    for (const seat of [0, 1, 2, 3, 4]) {
      const phone = table.phone(seat);
      phone.drop();
      phone.rejoin();
      expect(names(phone.last('game:snapshot')[0].news?.nightDeaths)).toEqual([
        'p5',
        'p6',
      ]);
      expect(JSON.stringify(phone.received)).not.toMatch(SECRETS);
    }

    // The dead still know after their app restarts
    devoured.drop();
    expect(devoured.rejoin().news?.nightDeaths[0]?.cause).toBe('WEREWOLVES');
  });

  it('are none after a quiet night', async () => {
    const table = seatTable(ROLES);
    await playUntilDawn(table, { healed: true });
    await openVote(table);
    const phone = table.phone(3);
    expect(phone.last('night:deaths-announced')).toEqual([[]]);
    phone.drop();
    expect(phone.rejoin().news?.nightDeaths).toEqual([]);
  });
});

describe('who voted for whom', () => {
  /** p5 is dead. Three for p1, two for p0 and one for p3. */
  const VOTES = ['p0>p1', 'p1>p0', 'p2>p1', 'p3>p1', 'p4>p0', 'p6>p3'];

  it('stays secret until the last vote, then reaches the living and the dead', async () => {
    const table = seatTable(ROLES);
    await playUntilDawn(table);
    await openVote(table);
    const reader = table.phone(6);
    const dead = table.phone(5);
    const from = reader.received.length;
    const deadFrom = dead.received.length;

    cast(table, VOTES.slice(0, -1));
    await vi.advanceTimersByTimeAsync(60_000);
    // The vote's own silence: nothing at all is sent while it runs
    expect(reader.received.slice(from)).toEqual([]);
    expect(dead.received.slice(deadFrom)).toEqual([]);
    dead.drop();
    expect(dead.rejoin().news).toEqual({
      nightDeaths: [expect.objectContaining({ playerName: 'p5' })],
      dayDeaths: [],
      dayVoteTie: [],
    });

    cast(table, VOTES.slice(-1));
    await vi.advanceTimersByTimeAsync(0);

    for (const phone of table.phones) {
      expect(pairs(phone.last('day:votes-revealed')[0])).toEqual(VOTES);
      expect(phone.count('day:votes-revealed')).toBe(1);
    }

    // Known as the narrator starts talking of it
    expect(table.clips.at(-1)).toBe('day/village-has-voted');
  });

  it('shows a tie too, before the captain is asked, and all along', async () => {
    const table = seatTable(ROLES, CLIP_MS, { captains: [6] });
    await playUntilDawn(table);
    await openVote(table);
    const tied = ['p0>p1', 'p1>p0', 'p2>p1', 'p3>p1', 'p4>p0', 'p6>p0'];
    cast(table, tied);
    await vi.advanceTimersByTimeAsync(0);

    const captain = table.phone(6);
    const order = captain.received.map(({ event }) => event);
    expect(order.indexOf('day:votes-revealed')).toBeLessThan(
      order.indexOf('day:vote-tie')
    );

    // It does not hold the captain's prompt back, nor get lost behind it
    await vi.advanceTimersByTimeAsync(CLIP_MS);
    expect(captain.count('captain:pick-required')).toBe(1);
    captain.drop();
    const { news, pendingPrompt } = captain.rejoin();
    expect(pairs(news?.dayVotes)).toEqual(tied);
    expect(news?.dayVoteTie).toHaveLength(2);
    expect(pendingPrompt?.kind).toBe('CAPTAIN');

    captain.send('captain:picked-player', table.phone(1).sid);
    await vi.advanceTimersByTimeAsync(0);
    table.phone(0).drop();
    const after = table.phone(0).rejoin().news;
    expect(pairs(after?.dayVotes)).toEqual(tied);
    expect(names(after?.dayDeaths)).toEqual(['p1']);
  });

  it('is there while the hunter who was voted out aims', async () => {
    const table = seatTable(ROLES);
    await playUntilDawn(table);
    await openVote(table);
    const hunter = table.phone(3);
    cast(table, ['p0>p3', 'p1>p3', 'p2>p3', 'p3>p0', 'p4>p3', 'p6>p3']);
    await table.untilPrompted(hunter, 'hunter:pick-required');
    hunter.drop();
    const { news, pendingPrompt } = hunter.rejoin();
    expect(pendingPrompt?.kind).toBe('HUNTER');
    expect(news?.dayVotes).toHaveLength(6);
    hunter.send('hunter:killed-player', table.phone(6).sid);
    await vi.advanceTimersByTimeAsync(0);
    expect(names(table.phone(0).last('day:deaths-announced')[0])).toEqual([
      'p3',
      'p6',
    ]);
  });

  it('counts the vote of someone who left right after it, by name', async () => {
    const table = seatTable(ROLES);
    await playUntilDawn(table);
    await openVote(table);
    cast(table, VOTES.slice(0, -1));
    table.phone(4).drop();
    table.phone(1).drop();
    table.phone(1).rejoin();
    cast(table, VOTES.slice(-1));
    await vi.advanceTimersByTimeAsync(0);
    expect(
      pairs(table.phone(0).last('day:votes-revealed')[0])?.toSorted()
    ).toEqual(VOTES);
  });

  it('is gone with the rest of the news when night falls', async () => {
    const table = seatTable(ROLES);
    await playUntilDawn(table);
    await openVote(table);
    cast(table, VOTES);
    await table.untilPhase('SEER');
    const phone = table.phone(6);
    phone.drop();
    expect(phone.rejoin().news).toBeUndefined();
  });
});
