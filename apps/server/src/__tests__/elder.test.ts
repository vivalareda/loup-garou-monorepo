import type { Role } from '@repo/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game } from '@/core/game';
import { finishGame } from './helpers/segments';
import { CLIP_MS, type Phone, seatTable, type Table } from './helpers/table';

/** Who sits where; p7 and p8 are in love unless a test says otherwise. */
const [WOLF, CUPID, WITCH, HUNTER, SEER, ELDER, ANN, BOB, CARL] = [
  0, 1, 2, 3, 4, 5, 6, 7, 8,
];

const ROLES: Role[] = [
  'WEREWOLF',
  'CUPID',
  'WITCH',
  'HUNTER',
  'SEER',
  'ELDER',
  'VILLAGER',
  'VILLAGER',
  'VILLAGER',
];

/** Once p4 and p5 are gone, the witch and p3 are nearly alone. */
const fewWith = (role: Role): Role[] => [
  'WEREWOLF',
  'CUPID',
  'WITCH',
  role,
  'VILLAGER',
  'VILLAGER',
];

const AFTER_GRACE_MS = 301_000;
const LOSS = 'elder/powers-are-lost';
const CARD = 'reveal/elder';

type Night = {
  /** Whom the werewolf devours. */
  victim: number;
  isHealed?: boolean;
  poisoned?: number;
  lovers?: readonly [number, number];
};

/**
 * Plays a night, everyone answering their prompt at once, until the dawn has
 * told the deaths or waits for the hunter's shot.
 */
async function playNight(
  table: Table,
  { victim, isHealed = false, poisoned, lovers = [BOB, CARL] }: Night
) {
  const sid = (seat: number) => table.phone(seat).sid;
  const read = new Map(table.phones.map((p) => [p, p.received.length]));
  const dawn = { hasCome: false };

  const answer = (phone: Phone, event: string) => {
    switch (event) {
      case 'cupid:pick-required':
        phone.send('cupid:lovers-pick', lovers.map(sid));
        break;
      case 'alert:player-is-lover':
        phone.send('alert:lover-closed-alert');
        break;
      case 'seer:pick-required':
        phone.send('seer:picked-player', sid(WOLF));
        break;
      case 'werewolf:pick-required':
        phone.send('werewolf:player-voted', sid(victim));
        break;
      case 'witch:can-heal':
        phone.send(isHealed ? 'witch:healed-player' : 'witch:skipped-heal');
        break;
      case 'witch:pick-poison-player':
        if (poisoned === undefined) {
          phone.send('witch:skipped-poison');
        } else {
          phone.send('witch:poisoned-player', sid(poisoned));
        }

        break;
      case 'night:deaths-announced':
      case 'hunter:pick-required':
        dawn.hasCome = true;
        break;
      default:
        break;
    }
  };

  for (let waited = 0; waited < 10 * 60_000 && !dawn.hasCome; waited += 500) {
    await vi.advanceTimersByTimeAsync(500);

    for (const phone of table.phones) {
      const fresh = phone.received.slice(read.get(phone));
      read.set(phone, phone.received.length);

      for (const { event } of fresh) {
        answer(phone, event);
      }
    }
  }

  expect(dawn.hasCome).toBe(true);
}

const livingPhones = (table: Table) =>
  table.phones.filter((phone) => table.livingNames().includes(phone.name));

/** The village debates, then everyone votes for one of `accused` in turn. */
async function vote(table: Table, ...accused: number[]) {
  const [voter] = livingPhones(table);

  if (!table.runtime.segmentsManager.getGameActions().isDayVotingOpen()) {
    await table.untilPrompted(voter, 'day:voting-phase-start');
  }

  for (const [index, phone] of livingPhones(table).entries()) {
    phone.send(
      'day:player-voted',
      table.phone(accused[index % accused.length]).sid
    );
  }

  await vi.advanceTimersByTimeAsync(0);
}

/** The village's vote is resolved, up to the first role of the next night. */
const untilNextNight = (table: Table) =>
  table.untilPrompted(table.phone(CARL), 'game:phase-changed');

const nightDeaths = (table: Table) =>
  table
    .phone(WOLF)
    .last('night:deaths-announced')[0]
    .map((death) => death.playerName)
    .toSorted();

const dayDeaths = (table: Table) =>
  table
    .phone(WOLF)
    .last('day:deaths-announced')[0]
    .map(({ playerName, cause }) => [playerName, cause]);

/** The phases that ran since `from` of the wolf's frames. */
const phasesSince = (table: Table, from: number) =>
  table
    .phone(WOLF)
    .received.slice(from)
    .filter(({ event }) => event === 'game:phase-changed')
    .map(({ args }) => String(args[0]));

/** The kinds of messages a phone got, in order. */
const eventsOf = (phone: Phone) =>
  phone.received
    .map(({ event }) => event)
    .filter((event) => event !== 'lobby:update-players-list');

/** How many times each phone was told that the powers are lost. */
const lossesTold = (table: Table) =>
  table.phones.map((phone) => phone.count('elder:powers-lost'));

/** How many times each phone was told that the Ancien's spare life is gone. */
const spareLivesTold = (table: Table) =>
  table.phones.map((phone) => phone.count('elder:spare-life-lost'));

const nobodyIn = (table: Table) => table.phones.map(() => 0);

const onlyElderIn = (table: Table) =>
  table.phones.map((_, seat) => (seat === ELDER ? 1 : 0));

function expectNoLoss(table: Table) {
  expect(table.runtime.game.arePowersLost()).toBe(false);
  expect(table.clips).not.toContain(LOSS);
  expect(lossesTold(table)).toEqual(table.phones.map(() => 0));
}

function expectLossTold(table: Table) {
  expect(table.runtime.game.arePowersLost()).toBe(true);
  expect(table.clips.filter((clip) => clip === LOSS)).toHaveLength(1);
  expect(lossesTold(table)).toEqual(table.phones.map(() => 1));
  expect(table.phone(WOLF).last('elder:powers-lost')).toEqual(['p5']);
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

describe('the werewolves attack the Ancien', () => {
  it('spares them the first time, and tells nobody else', async () => {
    const table = seatTable(ROLES);
    const elder = table.phone(ELDER);
    await playNight(table, { victim: ELDER });
    await vi.advanceTimersByTimeAsync(2 * CLIP_MS);

    expect(table.phone(WITCH).last('witch:can-heal')).toEqual([elder.sid]);
    expect(nightDeaths(table)).toEqual([]);
    expect(table.clips).toContain('dawn/nobody-died');
    expect(table.livingNames()).toContain('p5');
    expectNoLoss(table);

    expect(spareLivesTold(table)).toEqual(onlyElderIn(table));
    // Their phone got nothing else that another villager's did not
    expect(
      eventsOf(elder).filter((event) => event !== 'elder:spare-life-lost')
    ).toEqual(eventsOf(table.phone(ANN)));
  });

  it('tells them once the dawn is told, and never again', async () => {
    const table = seatTable(ROLES);
    const elder = table.phone(ELDER);
    await playNight(table, { victim: ELDER });
    const events = eventsOf(elder);
    expect(events.indexOf('elder:spare-life-lost')).toBeGreaterThan(
      events.indexOf('night:deaths-announced')
    );

    await vote(table, CUPID);
    await playNight(table, { victim: SEER });
    await vote(table, ANN);
    await playNight(table, { victim: ELDER });
    expect(nightDeaths(table)).toEqual(['p5']);
    expect(spareLivesTold(table)).toEqual(onlyElderIn(table));
  });

  it('kills them the second time, and the powers stay', async () => {
    const table = seatTable(ROLES);
    await playNight(table, { victim: ELDER });
    await vote(table, CUPID);
    await playNight(table, { victim: ELDER });
    expect(nightDeaths(table)).toEqual(['p5']);
    expect(table.phone(ELDER).last('night:deaths-announced')[0]).toMatchObject([
      { playerName: 'p5', cause: 'WEREWOLVES' },
    ]);
    expect(table.clips).toContain(CARD);

    await vote(table, ANN);
    const from = table.phone(WOLF).received.length;
    await playNight(table, { victim: SEER });
    expect(phasesSince(table, from)).toContain('SEER');
    expect(phasesSince(table, from)).toContain('WITCH-HEAL');
    expectNoLoss(table);
  });

  it('does not count when the witch heals it the first time', async () => {
    const table = seatTable(ROLES);
    await playNight(table, { victim: ELDER, isHealed: true });
    expect(nightDeaths(table)).toEqual([]);
    await vote(table, CUPID);
    expect(spareLivesTold(table)).toEqual(nobodyIn(table));
    table.phone(ELDER).drop();
    expect(table.phone(ELDER).rejoin().isSpareLifeLost).toBeUndefined();
    await playNight(table, { victim: ELDER });
    expect(nightDeaths(table)).toEqual([]);
    expect(spareLivesTold(table)).toEqual(onlyElderIn(table));
    await vote(table, ANN);
    await playNight(table, { victim: ELDER });
    expect(nightDeaths(table)).toEqual(['p5']);
    expectNoLoss(table);
  });

  it('does not count when the witch heals it the second time', async () => {
    const table = seatTable(ROLES);
    await playNight(table, { victim: ELDER });
    await vote(table, CUPID);
    await playNight(table, { victim: ELDER, isHealed: true });
    expect(nightDeaths(table)).toEqual([]);
    await vote(table, ANN);
    // Her potion is used
    const heals = table.phone(WITCH).count('witch:can-heal');
    await playNight(table, { victim: ELDER });
    expect(table.phone(WITCH).count('witch:can-heal')).toBe(heals);
    expect(nightDeaths(table)).toEqual(['p5']);
    expectNoLoss(table);
  });

  it('still lets grief kill them the same night', async () => {
    const table = seatTable(ROLES);
    await playNight(table, {
      victim: ELDER,
      poisoned: ANN,
      lovers: [ELDER, ANN],
    });
    expect(nightDeaths(table)).toEqual(['p5', 'p6']);
    expect(spareLivesTold(table)).toEqual(nobodyIn(table));
    await vi.advanceTimersByTimeAsync(3 * CLIP_MS);
    expectNoLoss(table);
  });

  it('still lets grief kill them when their lover leaves that night', async () => {
    const table = seatTable(ROLES);
    const { game } = table.runtime;
    await playNight(table, { victim: SEER, lovers: [ELDER, ANN] });
    await vote(table, CUPID);
    await table.untilPrompted(table.phone(WOLF), 'werewolf:pick-required');
    table.phone(WOLF).send('werewolf:player-voted', table.phone(ELDER).sid);
    // Gone for good while the witch decides
    await table.untilPrompted(table.phone(WITCH), 'witch:can-heal');
    game.handleDisconnect(table.phone(ANN).sid);
    table.phone(WITCH).send('witch:skipped-heal');
    await table.untilPrompted(table.phone(WITCH), 'witch:pick-poison-player');
    table.phone(WITCH).send('witch:skipped-poison');
    await table.untilPrompted(table.phone(WOLF), 'night:deaths-announced');
    expect(table.livingNames()).not.toContain('p5');
    expect(table.phone(ELDER).last('night:deaths-announced')[0]).toMatchObject([
      { playerName: 'p5', cause: 'PARTNER_SUICIDE' },
    ]);
    expectNoLoss(table);
  });

  it('leaves the hunter free to shoot them after a first attack', async () => {
    const table = seatTable(ROLES);
    await playNight(table, { victim: ELDER, poisoned: HUNTER });
    expect(
      table
        .phone(HUNTER)
        .last('hunter:pick-required')[0]
        .map((target) => target.name)
    ).toContain('p5');
  });
});

describe('the villagers lose their powers', () => {
  it('when the village votes the Ancien out, for the rest of the game', async () => {
    const table = seatTable(ROLES);
    await playNight(table, { victim: CUPID });
    await vote(table, ELDER);
    const from = table.phone(WOLF).received.length;
    const clipsBefore = table.clips.length;
    await untilNextNight(table);
    expectLossTold(table);
    // Once their card turned over, and before the night
    expect(table.clips.slice(clipsBefore - 1)).toEqual([
      'day/village-has-voted',
      'day/someone-is-condemned',
      CARD,
      LOSS,
      'night/village-falls-asleep-short',
    ]);

    await playNight(table, { victim: HUNTER });
    expect(phasesSince(table, from)).toEqual(['WEREWOLF', 'DAY']);
    // No last shot either
    expect(nightDeaths(table)).toEqual(['p3']);
    expect(table.phone(HUNTER).count('hunter:pick-required')).toBe(0);
    expect(table.clips.slice(-3)).toEqual([
      'dawn/someone-died',
      'reveal/hunter',
      'day/debate-begins-short',
    ]);

    await vote(table, SEER);
    const later = table.phone(WOLF).received.length;
    await untilNextNight(table);
    await playNight(table, { victim: ANN });
    expect(phasesSince(table, later)).toEqual(['WEREWOLF', 'DAY']);
    expectLossTold(table);
  });

  it('when the captain settles a tie against them', async () => {
    const table = seatTable(ROLES, CLIP_MS, { captains: [WOLF] });
    await playNight(table, { victim: CUPID });
    await vote(table, ELDER, ANN);
    await table.untilPrompted(table.phone(WOLF), 'captain:pick-required');
    table.phone(WOLF).send('captain:picked-player', table.phone(ELDER).sid);
    await untilNextNight(table);
    expect(dayDeaths(table)).toEqual([['p5', 'DAY_VOTE']]);
    expectLossTold(table);
  });

  it('keeps the captain, who has a title and not a power', async () => {
    const table = seatTable(ROLES, CLIP_MS, { captains: [ANN] });
    await playNight(table, { victim: CUPID });
    await vote(table, ELDER);
    await untilNextNight(table);
    await playNight(table, { victim: SEER });
    expect(table.phone(ANN).last('captain:badge-changed')).toEqual([true]);
    await vote(table, WITCH, HUNTER);
    await table.untilPrompted(table.phone(ANN), 'captain:pick-required');
    expect(table.phone(ANN).count('captain:pick-required')).toBe(1);
  });

  it('when the witch poisons them, told at dawn after the deaths', async () => {
    const table = seatTable(ROLES);
    await playNight(table, { victim: CUPID, poisoned: ELDER });
    expect(nightDeaths(table)).toEqual(['p1', 'p5']);
    await vi.advanceTimersByTimeAsync(2 * CLIP_MS);
    expectLossTold(table);
    expect(table.clips.slice(-5)).toEqual([
      'dawn/village-wakes-up',
      'dawn/two-died',
      'reveal/several',
      LOSS,
      'day/debate-begins',
    ]);

    const events = table.phone(ANN).received.map(({ event }) => event);
    expect(events.indexOf('elder:powers-lost')).toBeGreaterThan(
      events.indexOf('night:deaths-announced')
    );
    // Nobody but the dead learns how
    expect(
      JSON.stringify(table.phone(ANN).last('night:deaths-announced'))
    ).not.toContain('POISON');
  });

  it.each([
    ['their first attack', false],
    ['their second attack', true],
  ])('when poisoned on the night of %s', async (_, isSecond) => {
    const table = seatTable(ROLES);

    if (isSecond) {
      await playNight(table, { victim: ELDER });
      await vote(table, CUPID);
    }

    await playNight(table, { victim: ELDER, poisoned: ELDER });
    expect(nightDeaths(table)).toEqual(['p5']);
    await vi.advanceTimersByTimeAsync(2 * CLIP_MS);
    expectLossTold(table);
  });

  it('when healed, then poisoned, the same night', async () => {
    const table = seatTable(ROLES);
    await playNight(table, { victim: ELDER, isHealed: true, poisoned: ELDER });
    expect(nightDeaths(table)).toEqual(['p5']);
    await vi.advanceTimersByTimeAsync(2 * CLIP_MS);
    expectLossTold(table);
  });

  it('before the hunter, devoured the same night, may shoot', async () => {
    const table = seatTable(ROLES);
    await playNight(table, { victim: HUNTER, poisoned: ELDER });
    expect(nightDeaths(table)).toEqual(['p3', 'p5']);
    await table.untilPrompted(table.phone(ANN), 'day:voting-phase-start');
    expect(table.phone(HUNTER).count('hunter:pick-required')).toBe(0);
    expect(table.clips).not.toContain('dawn/hunter-takes-last-shot');
    expectLossTold(table);
  });

  it('when the hunter shoots them by day', async () => {
    const table = seatTable(ROLES);
    await playNight(table, { victim: CUPID });
    await vote(table, HUNTER);
    await table.untilPrompted(table.phone(HUNTER), 'hunter:pick-required');
    table.phone(HUNTER).send('hunter:killed-player', table.phone(ELDER).sid);
    await untilNextNight(table);
    expect(dayDeaths(table)).toEqual([
      ['p3', 'DAY_VOTE'],
      ['p5', 'HUNTER_REVENGE'],
    ]);
    expectLossTold(table);
  });

  it('when the hunter shoots them at dawn', async () => {
    const table = seatTable(ROLES);
    await playNight(table, { victim: HUNTER });
    table.phone(HUNTER).send('hunter:killed-player', table.phone(ELDER).sid);
    await table.untilPrompted(table.phone(ANN), 'day:voting-phase-start');
    expect(nightDeaths(table)).toEqual(['p3', 'p5']);
    expectLossTold(table);
    expect(table.clips.slice(-5)).toEqual([
      'hunter/fires',
      'reveal/hunter-and-target',
      LOSS,
      'day/debate-begins-after-hunter',
      'day/vote-begins',
    ]);
  });
});

describe('the villagers keep their powers', () => {
  it('when the Ancien dies of grief', async () => {
    const table = seatTable(ROLES);
    await playNight(table, { victim: CUPID, lovers: [ELDER, ANN] });
    await vote(table, ANN);
    await untilNextNight(table);
    expect(dayDeaths(table)).toEqual([
      ['p6', 'DAY_VOTE'],
      ['p5', 'PARTNER_SUICIDE'],
    ]);
    await playNight(table, { victim: HUNTER });
    expect(table.phone(HUNTER).count('hunter:pick-required')).toBe(1);
    expectNoLoss(table);
  });

  it.each(['night', 'day'])('when the Ancien leaves by %s', async (when) => {
    const table = seatTable(ROLES);
    await playNight(table, { victim: CUPID });

    if (when === 'night') {
      await vote(table, ANN);
      await untilNextNight(table);
    }

    table.phone(ELDER).drop();
    // The night waits for the seer meanwhile, for a minute at most
    await vi.advanceTimersByTimeAsync(AFTER_GRACE_MS);
    expect(table.livingNames()).not.toContain('p5');
    expectNoLoss(table);
  });
});

describe('the Ancien and the hunter in love', () => {
  const lovers = [ELDER, HUNTER] as const;

  it('takes the shot away when the village kills the Ancien', async () => {
    const table = seatTable(ROLES);
    await playNight(table, { victim: CUPID, lovers });
    await vote(table, ELDER);
    await untilNextNight(table);
    expect(dayDeaths(table)).toEqual([
      ['p5', 'DAY_VOTE'],
      ['p3', 'PARTNER_SUICIDE'],
    ]);
    expect(table.phone(HUNTER).count('hunter:pick-required')).toBe(0);
    expectLossTold(table);
    // Everyone has fallen before a card turns, and the loss tells why the
    // hunter kept his bullet
    expect(table.clips.slice(-5, -1)).toEqual([
      'day/someone-is-condemned',
      'day/victim-had-a-lover',
      'reveal/lovers',
      LOSS,
    ]);
  });

  it('takes the shot away when the witch poisons the Ancien', async () => {
    const table = seatTable(ROLES);
    await playNight(table, { victim: CUPID, poisoned: ELDER, lovers });
    expect(nightDeaths(table)).toEqual(['p1', 'p3', 'p5']);
    await vi.advanceTimersByTimeAsync(2 * CLIP_MS);
    expect(table.clips.slice(-6)).toEqual([
      'dawn/village-wakes-up',
      'dawn/victim-had-a-lover',
      'dawn/someone-else-died',
      'reveal/several',
      LOSS,
      'day/debate-begins',
    ]);
    expect(table.phone(HUNTER).count('hunter:pick-required')).toBe(0);
    expectLossTold(table);
  });

  it('leaves him his shot when he is the one voted out', async () => {
    const table = seatTable(ROLES);
    await playNight(table, { victim: CUPID, lovers });
    await vote(table, HUNTER);
    await table.untilPrompted(table.phone(HUNTER), 'hunter:pick-required');
    table.phone(HUNTER).send('hunter:killed-player', table.phone(ANN).sid);
    await untilNextNight(table);
    expect(dayDeaths(table).map(([name]) => name)).toEqual(['p3', 'p5', 'p6']);
    expectNoLoss(table);
  });
});

describe('coming back after the powers are lost', () => {
  it('tells every phone again, also once the news of the day is over', async () => {
    const table = seatTable(ROLES);
    await playNight(table, { victim: CUPID });
    const [seer, elder] = [table.phone(SEER), table.phone(ELDER)];
    seer.drop();
    const before = seer.rejoin();
    expect(before.arePowersLost).toBeUndefined();
    expect(before.news?.fallenElderName).toBeUndefined();

    await vote(table, ELDER);
    await table.untilPrompted(table.phone(WOLF), 'elder:powers-lost');

    for (const phone of [seer, elder]) {
      phone.drop();
      const snapshot = phone.rejoin();
      expect(snapshot.arePowersLost).toBe(true);
      expect(snapshot.news?.fallenElderName).toBe('p5');
    }

    await untilNextNight(table);
    seer.drop();
    const atNight = seer.rejoin();
    expect(atNight.arePowersLost).toBe(true);
    expect(atNight.news).toBeUndefined();
    expect(atNight.pendingPrompt).toBeUndefined();
  });

  it('says nothing of a poisoning before the dawn tells it', async () => {
    const table = seatTable(ROLES);
    await playNight(table, { victim: CUPID });
    await vote(table, ANN);
    const [wolf, witch, seer] = [WOLF, WITCH, SEER].map((s) => table.phone(s));
    await table.untilPrompted(seer, 'seer:pick-required');
    seer.send('seer:picked-player', wolf.sid);
    await table.untilPrompted(wolf, 'werewolf:pick-required');
    wolf.send('werewolf:player-voted', table.phone(BOB).sid);
    await table.untilPrompted(witch, 'witch:can-heal');
    witch.send('witch:healed-player');
    await table.untilPrompted(witch, 'witch:pick-poison-player');
    witch.send('witch:poisoned-player', table.phone(ELDER).sid);
    await table.untilPhase('DAY');
    // "The village wakes up"
    await vi.advanceTimersByTimeAsync(1000);
    expect(table.runtime.game.arePowersLost()).toBe(true);
    seer.drop();
    expect(seer.rejoin().arePowersLost).toBeUndefined();
  });
});

describe('coming back after the first attack', () => {
  it('tells the Ancien again, for the rest of the game, and nobody else', async () => {
    const table = seatTable(ROLES);
    const [elder, wolf] = [table.phone(ELDER), table.phone(WOLF)];
    await playNight(table, { victim: ELDER });

    for (const phone of [elder, wolf]) {
      phone.drop();
      expect(phone.rejoin().isSpareLifeLost).toBe(
        phone === elder ? true : undefined
      );
    }

    await vote(table, CUPID);
    await untilNextNight(table);
    elder.drop();
    expect(elder.rejoin().isSpareLifeLost).toBe(true);
  });

  it('says nothing to an Ancien who died while they were away', async () => {
    const table = seatTable(ROLES);
    const elder = table.phone(ELDER);
    await playNight(table, { victim: ELDER });
    elder.drop();
    await vote(table, ELDER);
    await untilNextNight(table);
    expect(table.livingNames()).not.toContain(elder.name);
    expect(elder.rejoin().isSpareLifeLost).toBeUndefined();
  });

  it('says nothing before the dawn is told', async () => {
    const table = seatTable(ROLES);
    await playNight(table, { victim: CUPID });
    await vote(table, ANN);
    const [wolf, witch, seer] = [WOLF, WITCH, SEER].map((s) => table.phone(s));
    const elder = table.phone(ELDER);
    await table.untilPrompted(seer, 'seer:pick-required');
    seer.send('seer:picked-player', wolf.sid);
    await table.untilPrompted(wolf, 'werewolf:pick-required');
    wolf.send('werewolf:player-voted', elder.sid);
    await table.untilPrompted(witch, 'witch:can-heal');
    witch.send('witch:skipped-heal');
    await table.untilPrompted(witch, 'witch:pick-poison-player');
    witch.send('witch:skipped-poison');
    await table.untilPhase('DAY');
    // "The village wakes up"
    await vi.advanceTimersByTimeAsync(1000);
    elder.drop();
    expect(elder.rejoin().isSpareLifeLost).toBeUndefined();
    expect(elder.count('elder:spare-life-lost')).toBe(0);
    await table.untilPrompted(elder, 'elder:spare-life-lost');
  });
});

describe('the end of the game', () => {
  it('comes no sooner for the villagers having lost their powers', async () => {
    const table = seatTable(fewWith('ELDER'));
    await playNight(table, { victim: 4, poisoned: CUPID, lovers: [4, 5] });
    await vote(table, 3);
    // The werewolf still has the witch to devour
    await table.untilPrompted(table.phone(0), 'werewolf:pick-required');
    expect(table.livingNames()).toEqual(['p0', 'p2']);
    expect(table.runtime.game.arePowersLost()).toBe(true);
    table.phone(0).send('werewolf:player-voted', table.phone(2).sid);
    await table.untilPhase('FINISHED');
    expect(table.runtime.game.getLastGameResult()?.winningFaction).toBe(
      'werewolves'
    );
  });

  it('forgets the lost powers and the spare life for the next game', async () => {
    const table = seatTable(ROLES);
    await playNight(table, { victim: ELDER });
    await vote(table, ELDER);
    await untilNextNight(table);
    const { segmentsManager, game } = table.runtime;
    expect(game.arePowersLost()).toBe(true);
    finishGame(segmentsManager, game, 'villagers');
    table.phone(ANN).send('game:restart');
    expect(game.arePowersLost()).toBe(false);
    const told = table.phone(ELDER).count('elder:spare-life-lost');

    for (const phone of table.phones) {
      phone.send('player:join', phone.name, null);
    }

    table.phone(WOLF).send('lobby:start-game');
    table.phone(ELDER).drop();
    expect(table.phone(ELDER).rejoin().isSpareLifeLost).toBeUndefined();
    await playNight(table, { victim: ELDER });
    expect(nightDeaths(table)).toEqual([]);
    expect(table.phone(ELDER).count('elder:spare-life-lost')).toBe(told + 1);
    table.phone(SEER).drop();
    expect(table.phone(SEER).rejoin().arePowersLost).toBeUndefined();
  });
});

describe('the option', () => {
  it.each([
    [['ELDER'], 1],
    [[], 0],
  ])('%s deals %i Ancien', (optionalRoles, count) => {
    const table = seatTable([]);
    vi.mocked(Game.prototype.shuffleArray).mockImplementation((items) => [
      ...items,
    ]);
    const phones = Array.from({ length: 7 }, () => table.watch());

    for (const [index, phone] of phones.entries()) {
      phone.send('player:join', `p${index}`, {
        expectedPlayers: null,
        werewolfCount: null,
        optionalRoles,
      });
    }

    phones[0]?.send('lobby:start-game');
    const dealt = phones.map((phone) => phone.last('player:role-assigned')[0]);
    expect(dealt.filter((role) => role === 'ELDER')).toHaveLength(count);
    expect(dealt.filter((role) => role === 'VILLAGER')).toHaveLength(1 - count);
  });
});
