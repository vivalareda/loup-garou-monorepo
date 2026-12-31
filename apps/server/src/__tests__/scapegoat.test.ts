import type { LobbySettings, Role } from '@repo/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildRolesList } from '@/core/role-assignment';
import { CLIP_MS, type Phone, seatTable, type Table } from './helpers/table';

/** p6 is the scapegoat. */
const ROLES: Role[] = [
  'WEREWOLF',
  'CUPID',
  'WITCH',
  'HUNTER',
  'SEER',
  'VILLAGER',
  'SCAPEGOAT',
  'VILLAGER',
  'VILLAGER',
];

const SCAPEGOAT = 6;
const AFTER_GRACE_MS = 301_000;
const HOUR_MS = 60 * 60_000;

/** No time limits: the vote opens as soon as the dawn is told. */
const NO_DEBATE: LobbySettings = {
  expectedPlayers: null,
  werewolfCount: null,
  debateSeconds: null,
};

type Night = {
  lovers?: [number, number];
  victim: number;
  poisoned?: number;
};

/** What each phone was already seen to receive, by phone. */
const readFrames = new WeakMap<Phone, number>();

/** Everyone answers the night at once, until the vote opens or can't. */
async function sleepUntilVote(
  table: Table,
  { lovers = [2, 4], victim, poisoned }: Night
) {
  const sidOf = (seat: number) => table.phone(seat).sid;

  const answers = new Map<string, (phone: Phone) => void>(
    Object.entries({
      'cupid:pick-required': (phone) =>
        phone.send('cupid:lovers-pick', lovers.map(sidOf)),
      'alert:player-is-lover': (phone) =>
        phone.send('alert:lover-closed-alert'),
      'seer:pick-required': (phone) =>
        phone.send('seer:picked-player', sidOf(0)),
      'werewolf:pick-required': (phone) =>
        phone.send('werewolf:player-voted', sidOf(victim)),
      'witch:can-heal': (phone) => phone.send('witch:skipped-heal'),
      'witch:pick-poison-player': (phone) =>
        poisoned === undefined
          ? phone.send('witch:skipped-poison')
          : phone.send('witch:poisoned-player', sidOf(poisoned)),
    })
  );

  const gameActions = table.runtime.segmentsManager.getGameActions();
  const told = table.clips.length;

  for (let step = 0; step < 1000; step++) {
    if (
      gameActions.isDayVotingOpen() ||
      table.clips.slice(told).includes('day/nobody-is-executed')
    ) {
      return;
    }

    await vi.advanceTimersByTimeAsync(500);

    for (const phone of table.phones) {
      const seen = readFrames.get(phone) ?? 0;
      readFrames.set(phone, phone.received.length);

      for (const { event } of phone.received.slice(seen)) {
        answers.get(event)?.(phone);
      }
    }
  }

  throw new Error('The village never voted');
}

const livingPhones = (table: Table) =>
  table.phones.filter((phone) => table.livingNames().includes(phone.name));

/** The living share their votes equally between the accused. */
async function vote(table: Table, ...accused: number[]) {
  for (const [index, voter] of livingPhones(table).entries()) {
    voter.send(
      'day:player-voted',
      table.phone(accused[index % accused.length] ?? 0).sid
    );
  }

  await vi.advanceTimersByTimeAsync(0);
}

/** The first night, where p8 is devoured, then a tie between `accused`. */
async function playUntilTie(
  table: Table,
  accused: number[],
  night: Partial<Night> = {}
) {
  await sleepUntilVote(table, { victim: 8, ...night });
  await vote(table, ...accused);
}

const lastClip = (table: Table) => table.clips.at(-1);

const dayDeaths = (table: Table) =>
  table
    .phone(0)
    .last('day:deaths-announced')[0]
    .map(({ playerName, cause }) => [playerName, cause]);

const targetNames = (phone: Phone) =>
  phone.last('scapegoat:pick-required')[0].map((target) => target.name);

/** The scapegoat lets `voters` vote tomorrow, once asked. */
async function choose(table: Table, ...voters: number[]) {
  const scapegoat = table.phone(SCAPEGOAT);

  if (scapegoat.count('scapegoat:pick-required') === 0) {
    await table.untilPrompted(scapegoat, 'scapegoat:pick-required');
  }

  scapegoat.send(
    'scapegoat:picked-voters',
    voters.map((seat) => table.phone(seat).sid)
  );
  await vi.advanceTimersByTimeAsync(0);
}

/** Who was asked to vote since `before` was counted. */
const countAsked = (table: Table) =>
  table.phones.map((phone) => phone.count('day:voting-phase-start'));

const askedSince = (table: Table, before: number[]) =>
  table.phones
    .filter(
      (phone, seat) => phone.count('day:voting-phase-start') > before[seat]!
    )
    .map((phone) => phone.name);

const seat = (captains: number[] = [], roles = ROLES) =>
  seatTable(roles, CLIP_MS, { captains, settings: NO_DEBATE });

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('dealing the scapegoat', () => {
  it('is only dealt when the creator turned them on', () => {
    expect(buildRolesList(9)).not.toContain('SCAPEGOAT');
    expect(
      buildRolesList(9, null, ['SCAPEGOAT']).filter(
        (role) => role === 'SCAPEGOAT'
      )
    ).toHaveLength(1);
  });

  it('leaves ties to the captain in a game without them', async () => {
    const roles = ROLES.with(SCAPEGOAT, 'VILLAGER');
    const table = seat([5], roles);
    await playUntilTie(table, [0, 1]);

    expect(lastClip(table)).toBe('day/captain-breaks-the-tie');
    expect(table.phone(0).count('day:scapegoat-pays')).toBe(0);
  });
});

describe('a tie while the scapegoat lives', () => {
  it.each([
    { accused: [0, 1], captains: [], what: 'not tied, no captain' },
    { accused: [0, 1], captains: [5], what: 'not tied, with a captain' },
    { accused: [0, 5], captains: [5], what: 'with a tied captain' },
    { accused: [1, 6], captains: [], what: 'tied, no captain' },
    { accused: [1, 6], captains: [5], what: 'tied, with a captain' },
    { accused: [1, 6], captains: [6], what: 'tied, and captain' },
  ])('kills them alone ($what)', async ({ accused, captains }) => {
    const table = seat(captains);
    const watcher = table.watch();
    await playUntilTie(table, accused);

    // Everyone reads who was tied, and who the scapegoat is
    expect(watcher.last('day:scapegoat-pays')).toEqual([
      accused.map((index) => `p${index}`),
      'p6',
    ]);
    expect(lastClip(table)).toBe('day/scapegoat-pays');
    expect(table.livingNames()).toContain('p6');

    await choose(table, 1);
    expect(dayDeaths(table)).toEqual([['p6', 'SCAPEGOAT']]);
    await table.untilPhase('SEER');

    expect(dayDeaths(table)).toEqual([['p6', 'SCAPEGOAT']]);
    expect(table.livingNames()).toHaveLength(7);

    for (const phone of table.phones) {
      expect(phone.count('captain:pick-required')).toBe(0);
      expect(phone.count('day:vote-tie')).toBe(0);
    }

    // Whose clip turned their card over: nobody else's is left
    expect(table.clips.slice(table.clips.indexOf('day/vote-begins'))).toEqual([
      'day/vote-begins',
      'day/scapegoat-pays',
      'night/village-falls-asleep-short',
    ]);
  });

  it.each([
    { how: 'at night', night: { victim: SCAPEGOAT } },
    { how: 'voted out', night: { victim: 8 } },
  ])('turns their card over like any other ($how)', async ({ how, night }) => {
    const table = seat();
    await sleepUntilVote(table, night);

    if (how === 'voted out') {
      await vote(table, SCAPEGOAT);
      await table.untilPhase('SEER');
    }

    expect(table.clips).toContain('reveal/scapegoat');
    expect(table.phone(0).count('day:scapegoat-pays')).toBe(0);
  });

  it('changes nothing for a vote that condemns someone', async () => {
    const table = seat([5]);
    await sleepUntilVote(table, { victim: 8 });
    await vote(table, 1);
    await table.untilPhase('SEER');

    expect(dayDeaths(table)).toEqual([['p1', 'DAY_VOTE']]);
    expect(table.phone(SCAPEGOAT).count('scapegoat:pick-required')).toBe(0);
  });

  it('names another captain when they were the captain', async () => {
    const table = seat([SCAPEGOAT, 7]);
    await playUntilTie(table, [0, 1]);
    expect(table.phone(7).count('captain:badge-changed')).toBe(0);
    await choose(table, 1);
    await table.untilPhase('SEER');

    expect(table.phone(7).last('captain:badge-changed')).toEqual([true]);
    expect(table.phone(SCAPEGOAT).last('captain:badge-changed')).toEqual([
      false,
    ]);
  });

  it('takes their lover along', async () => {
    const table = seat();
    await playUntilTie(table, [0, 1], { lovers: [SCAPEGOAT, 5] });
    await choose(table, 1, 5);
    // The night of a village without its scapegoat, nor p5
    await table.untilPhase('SEER');

    expect(dayDeaths(table)).toEqual([
      ['p6', 'SCAPEGOAT'],
      ['p5', 'PARTNER_SUICIDE'],
    ]);
    expect(table.clips.slice(-4)).toEqual([
      'day/scapegoat-pays',
      'day/victim-had-a-lover',
      // Theirs alone: the scapegoat's card is already turned
      'reveal/villager',
      'night/village-falls-asleep-short',
    ]);
    // Nobody can expect a vote from them any more
    expect(table.phone(0).last('day:vote-limited')).toEqual([
      { day: 'tomorrow', voterNames: ['p1'] },
    ]);
  });

  it('lets a hunter in love with them shoot, even a chosen voter', async () => {
    const table = seat();
    const hunter = table.phone(3);
    await playUntilTie(table, [0, 1], { lovers: [SCAPEGOAT, 3] });
    await choose(table, 1, 5);
    await table.untilPrompted(hunter, 'hunter:pick-required');
    expect(lastClip(table)).toBe('day/grieving-lover-is-hunter');
    hunter.send('hunter:killed-player', table.phone(5).sid);
    await table.untilPhase('SEER');

    expect(dayDeaths(table)).toEqual([
      ['p6', 'SCAPEGOAT'],
      ['p3', 'PARTNER_SUICIDE'],
      ['p5', 'HUNTER_REVENGE'],
    ]);
    expect(table.clips.slice(-3)).toEqual([
      'hunter/fires',
      'reveal/hunter-and-target',
      'night/village-falls-asleep-short',
    ]);
    expect(table.phone(0).last('day:vote-limited')).toEqual([
      { day: 'tomorrow', voterNames: ['p1'] },
    ]);
  });
});

describe('choosing tomorrow’s voters', () => {
  let table: Table;
  let scapegoat: Phone;

  beforeEach(async () => {
    table = seat([5]);
    scapegoat = table.phone(SCAPEGOAT);
    await playUntilTie(table, [0, 1]);
  });

  const untilAsked = () =>
    table.untilPrompted(scapegoat, 'scapegoat:pick-required');

  it('waits for them as long as they take, asking them alone', async () => {
    // Not while the narrator still talks
    scapegoat.send('scapegoat:picked-voters', [table.phone(1).sid]);
    expect(scapegoat.last('alert:action-error')).toEqual([
      'Scapegoat pick is not allowed now',
    ]);
    await untilAsked();
    await vi.advanceTimersByTimeAsync(3 * HOUR_MS);

    expect(table.phase()).toBe('DAY');
    expect(targetNames(scapegoat)).toEqual([
      'p0',
      'p1',
      'p2',
      'p3',
      'p4',
      'p5',
      'p7',
    ]);

    for (const phone of table.phones.filter((other) => other !== scapegoat)) {
      expect(phone.count('scapegoat:pick-required')).toBe(0);
    }

    await choose(table, 1, 5);
    expect(dayDeaths(table)).toEqual([['p6', 'SCAPEGOAT']]);
  });

  it('refuses an impossible choice, and anybody else’s', async () => {
    await untilAsked();
    const chosen = table.phone(1);
    chosen.send('scapegoat:picked-voters', [chosen.sid]);
    expect(chosen.last('alert:action-error')).toEqual([
      'Scapegoat pick is not allowed now',
    ]);

    const impossible = [
      [],
      [scapegoat.sid],
      [chosen.sid, scapegoat.sid],
      [chosen.sid, table.phone(8).sid],
      ['nobody'],
      chosen.sid,
      [1],
      null,
    ];

    for (const voters of impossible) {
      scapegoat.send('scapegoat:picked-voters', voters);
      expect(scapegoat.last('alert:action-error')).toEqual([
        'Invalid Scapegoat pick',
      ]);
    }

    // Asked again each time
    expect(scapegoat.count('scapegoat:pick-required')).toBe(
      1 + impossible.length
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(table.livingNames()).toContain('p6');
  });

  it('asks them again when they reconnect', async () => {
    await untilAsked();
    scapegoat.drop();
    await vi.advanceTimersByTimeAsync(60_000);
    const { pendingPrompt, news } = scapegoat.rejoin();

    expect(pendingPrompt?.kind).toBe('SCAPEGOAT');
    expect(news).toMatchObject({
      dayVoteTie: ['p0', 'p1'],
      tieScapegoatName: 'p6',
    });
    expect(news?.voteLimit).toBeUndefined();

    await choose(table, 1);
    expect(dayDeaths(table)).toEqual([['p6', 'SCAPEGOAT']]);
  });

  it('follows players who reconnect or leave meanwhile', async () => {
    await untilAsked();
    table.phone(1).drop();
    table.phone(1).rejoin();
    expect(scapegoat.last('scapegoat:pick-required')[0]).toContainEqual({
      name: 'p1',
      socketId: table.phone(1).sid,
    });

    table.phone(7).drop();
    await vi.advanceTimersByTimeAsync(AFTER_GRACE_MS);
    expect(targetNames(scapegoat)).not.toContain('p7');
    await choose(table, 1);
    expect(table.phone(0).last('day:vote-limited')).toEqual([
      { day: 'tomorrow', voterNames: ['p1'] },
    ]);
  });

  it.each([
    { when: 'while the narrator talks', wait: 0 },
    { when: 'once asked', wait: CLIP_MS + 1000 },
  ])('lets everybody vote tomorrow if they leave $when', async ({ wait }) => {
    await vi.advanceTimersByTimeAsync(wait);
    scapegoat.drop();
    await vi.advanceTimersByTimeAsync(AFTER_GRACE_MS);
    await table.untilPhase('SEER');
    expect(dayDeaths(table)).toEqual([['p6', 'LEFT_GAME']]);
    expect(table.livingNames()).toHaveLength(7);

    const before = countAsked(table);
    await sleepUntilVote(table, { victim: 7 });
    expect(askedSince(table, before)).toEqual(
      expect.arrayContaining(['p0', 'p1', 'p2', 'p3', 'p4', 'p5'])
    );
    expect(table.clips).not.toContain('day/only-the-chosen-vote');
    expect(table.phone(0).count('day:vote-limited')).toBe(0);
  });

  it('ends the game at once when a departure decides it', async () => {
    await untilAsked();
    // The only werewolf
    table.phone(0).drop();
    await vi.advanceTimersByTimeAsync(AFTER_GRACE_MS);

    expect(table.phase()).toBe('FINISHED');
    expect(scapegoat.count('alert:player-won')).toBe(1);
  });

  it('forgets everything when the game restarts', async () => {
    await untilAsked();
    table.runtime.reset();
    await vi.advanceTimersByTimeAsync(AFTER_GRACE_MS);
    expect(table.phase()).toBe('LOBBY');

    scapegoat.send('scapegoat:picked-voters', [table.phone(1).sid]);
    expect(scapegoat.last('alert:action-error')).toEqual([
      'Scapegoat pick is not allowed now',
    ]);
  });
});

describe('the day after', () => {
  let table: Table;

  const chosenOnce = async (voters: number[], captains: number[] = [5]) => {
    table = seat(captains);
    await playUntilTie(table, [0, 1]);
    await choose(table, ...voters);
    await table.untilPhase('SEER');
  };

  it('only lets the chosen vote, for anybody, without waiting for others', async () => {
    await chosenOnce([1, 2, 5]);
    const before = countAsked(table);
    await sleepUntilVote(table, { victim: 7 });

    expect(table.clips.slice(-2)).toEqual([
      'day/vote-begins',
      'day/only-the-chosen-vote',
    ]);
    const others = table.phone(0);
    expect(others.last('day:vote-limited')).toEqual([
      { day: 'today', voterNames: ['p1', 'p2', 'p5'] },
    ]);
    expect(askedSince(table, before)).toEqual(['p1', 'p2', 'p5']);
    expect(others.last('game:countdown')).toEqual(['DAY', null]);

    others.send('day:player-voted', table.phone(1).sid);
    expect(others.last('alert:action-error')).toEqual([
      'Not one of the chosen voters',
    ]);
    expect(askedSince(table, before)).not.toContain('p0');

    const deathsTold = others.count('day:deaths-announced');

    for (const voter of [1, 2, 5]) {
      expect(others.count('day:deaths-announced')).toBe(deathsTold);
      table.phone(voter).send('day:player-voted', others.sid);
      await vi.advanceTimersByTimeAsync(0);
    }

    await vi.advanceTimersByTimeAsync(CLIP_MS);
    expect(dayDeaths(table)).toEqual([['p0', 'DAY_VOTE']]);
  });

  it('tells a phone that comes back, at night and in the vote', async () => {
    await chosenOnce([1, 5]);
    const [chosen, other] = [table.phone(1), table.phone(2)];
    // Nothing is told at night, and nothing is forgotten
    chosen.drop();
    expect(chosen.rejoin().news).toBeUndefined();

    await sleepUntilVote(table, { victim: 7 });

    for (const phone of [chosen, other]) {
      phone.drop();
      expect(phone.rejoin().news?.voteLimit).toEqual({
        day: 'today',
        voterNames: ['p1', 'p5'],
      });
    }

    chosen.drop();
    other.drop();
    expect(other.rejoin().pendingPrompt).toBeUndefined();
    expect(chosen.rejoin().pendingPrompt).toEqual({ kind: 'DAY-VOTE' });
  });

  it('goes back to normal the next day', async () => {
    await chosenOnce([1]);
    await sleepUntilVote(table, { victim: 7 });
    table.phone(1).send('day:player-voted', table.phone(5).sid);
    await table.untilPhase('SEER');
    expect(dayDeaths(table)).toEqual([['p5', 'DAY_VOTE']]);

    const before = countAsked(table);
    await sleepUntilVote(table, { victim: 1 });
    expect(lastClip(table)).toBe('day/vote-begins');
    expect(askedSince(table, before)).toEqual(
      expect.arrayContaining(['p0', 'p2', 'p3', 'p4'])
    );
    table.phone(0).drop();
    expect(table.phone(0).rejoin().news?.voteLimit).toBeUndefined();
  });

  it('leaves a tie between two chosen voters to a captain who may not vote', async () => {
    await chosenOnce([1, 2], [5]);
    await sleepUntilVote(table, { victim: 7 });
    table.phone(1).send('day:player-voted', table.phone(2).sid);
    table.phone(2).send('day:player-voted', table.phone(1).sid);
    const captain = table.phone(5);
    await table.untilPrompted(captain, 'captain:pick-required');
    expect(table.phone(0).last('day:vote-tie')).toEqual([['p2', 'p1'], 'p5']);
    captain.send('captain:picked-player', table.phone(1).sid);
    await vi.advanceTimersByTimeAsync(0);
    expect(dayDeaths(table)).toEqual([['p1', 'DAY_VOTE']]);
  });

  it('tells who may vote before the debate, when it has a limit', async () => {
    table = seatTable(ROLES, CLIP_MS, {
      captains: [5],
      settings: { ...NO_DEBATE, debateSeconds: 60 },
    });
    await playUntilTie(table, [0, 1]);
    await choose(table, 1);
    await table.untilPhase('SEER');
    const start = table.clips.length;
    await sleepUntilVote(table, { victim: 7 });

    const clips = table.clips.slice(start);
    expect(clips.slice(clips.indexOf('reveal/villager') + 1)).toEqual([
      'day/debate-begins-short',
      'day/only-the-chosen-vote',
      'day/vote-begins',
    ]);
  });

  it('counts on the chosen who survived the night', async () => {
    await chosenOnce([1, 7]);
    await sleepUntilVote(table, { victim: 7 });
    expect(table.phone(0).last('day:vote-limited')).toEqual([
      { day: 'today', voterNames: ['p1'] },
    ]);
    table.phone(1).send('day:player-voted', table.phone(5).sid);
    await vi.advanceTimersByTimeAsync(CLIP_MS);
    expect(dayDeaths(table)).toEqual([['p5', 'DAY_VOTE']]);
  });

  it('executes nobody when the night took every chosen voter', async () => {
    await chosenOnce([1, 7]);
    const before = countAsked(table);
    await sleepUntilVote(table, { victim: 7, poisoned: 1 });
    expect(table.clips).not.toContain('day/only-the-chosen-vote');
    expect(table.phone(0).last('day:vote-limited')).toEqual([
      { day: 'today', voterNames: [] },
    ]);

    expect(askedSince(table, before)).toEqual([]);
    // Nobody is called to a vote that can't take place
    expect(table.clips.slice(-2)).toEqual([
      'reveal/several',
      'day/nobody-is-executed',
    ]);
    expect(table.phone(0).last('game:countdown')).toEqual(['DAY', null]);
    await table.untilPhase('SEER');
    expect(table.livingNames()).toHaveLength(5);
  });

  it('executes nobody when the last chosen voters leave during the vote', async () => {
    await chosenOnce([1, 5]);
    await sleepUntilVote(table, { victim: 7 });
    table.phone(5).send('day:player-voted', table.phone(0).sid);
    table.phone(5).drop();
    table.phone(1).drop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(table.phase()).toBe('DAY');
    await vi.advanceTimersByTimeAsync(AFTER_GRACE_MS);

    expect(table.clips).toContain('day/nobody-is-executed');
    await table.untilPhase('SEER');
    expect(table.livingNames()).toEqual(['p0', 'p2', 'p3', 'p4']);
  });

  it('executes nobody when the last chosen voter dies of grief during the vote', async () => {
    await chosenOnce([4]);
    await sleepUntilVote(table, { victim: 7 });
    // p2 and p4 are in love
    table.phone(2).drop();
    await vi.advanceTimersByTimeAsync(AFTER_GRACE_MS);
    await table.untilPhase('WEREWOLF');

    expect(dayDeaths(table)).toEqual([
      ['p2', 'LEFT_GAME'],
      ['p4', 'PARTNER_SUICIDE'],
    ]);
    expect(table.clips).toContain('day/nobody-is-executed');
  });
});
