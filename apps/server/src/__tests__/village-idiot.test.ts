import type { Role } from '@repo/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildRolesList } from '@/core/role-assignment';
import { finishGame } from './helpers/segments';
import { CLIP_MS, type Phone, seatTable, type Table } from './helpers/table';

/** p2 and p4 are in love, and p5 is devoured the first night. */
const ROLES: Role[] = [
  'WEREWOLF',
  'CUPID',
  'WITCH',
  'HUNTER',
  'SEER',
  'VILLAGER',
  'VILLAGE_IDIOT',
];

const IDIOT = 6;

/** How long a phone that dropped keeps its seat. */
const GRACE_MS = 5 * 60_000;

type Night = {
  victim?: Phone | undefined;
  poisoned?: Phone | undefined;
  lovers?: [Phone, Phone];
};

/** Plays the first night and its dawn, up to the village's vote. */
async function playUntilVote(
  table: Table,
  {
    victim = table.phone(5),
    poisoned,
    lovers = [table.phone(2), table.phone(4)],
  }: Night = {}
) {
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

  await playNight(table, { victim, poisoned });
}

/** From the Seer's turn to the vote; `victim` is devoured. */
async function playNight(table: Table, night: Night) {
  await playNightTurns(table, night);
  await table.untilPrompted(table.phone(0), 'day:voting-phase-start');
}

async function playNightTurns(table: Table, { victim, poisoned }: Night) {
  const [wolf, witch, seer] = [table.phone(0), table.phone(2), table.phone(4)];

  if (table.livingNames().includes(seer.name)) {
    await table.untilPrompted(seer, 'seer:pick-required');
    seer.send('seer:picked-player', wolf.sid);
  }

  await table.untilPrompted(wolf, 'werewolf:pick-required');
  devour(table, victim);

  if (table.livingNames().includes(witch.name)) {
    await table.untilPrompted(witch, 'witch:can-heal');
    witch.send('witch:skipped-heal');
    await table.untilPrompted(witch, 'witch:pick-poison-player');

    if (poisoned) {
      witch.send('witch:poisoned-player', poisoned.sid);
    } else {
      witch.send('witch:skipped-poison');
    }
  }
}

/** The living werewolves all choose `victim`. */
function devour(table: Table, victim: Phone | undefined) {
  for (const phone of living(table)) {
    const player = table.runtime.game.getPlayerBySocketId(phone.sid);

    if (player?.role === 'WEREWOLF') {
      phone.send('werewolf:player-voted', victim?.sid);
    }
  }
}

const living = (table: Table) =>
  table.phones.filter((phone) => table.livingNames().includes(phone.name));

/** `voters` share their votes equally between `accused`. */
async function vote(
  table: Table,
  accused: readonly Phone[],
  voters = living(table)
) {
  for (const [index, voter] of voters.entries()) {
    voter.send('day:player-voted', accused[index % accused.length]?.sid);
  }

  await vi.advanceTimersByTimeAsync(0);
}

/** The village condemns its idiot, and the narrator starts to say so. */
async function condemnIdiot(table: Table) {
  await vote(table, [table.phone(IDIOT)]);
  await vi.advanceTimersByTimeAsync(CLIP_MS);
  expect(lastClip(table)).toBe('day/idiot-is-pardoned');
}

/** The village condemns its idiot, and is told who they are. */
async function pardon(table: Table) {
  await condemnIdiot(table);
  await vi.advanceTimersByTimeAsync(CLIP_MS);
}

const lastClip = (table: Table) => table.clips.at(-1);

const dayClips = (table: Table) =>
  table.clips.filter((clip) => clip.startsWith('day/'));

const isToldCaptain = (phone: Phone) =>
  phone.count('captain:badge-changed') > 0 &&
  phone.last('captain:badge-changed')[0];

beforeEach(() => {
  vi.useFakeTimers();
  // The village has a moment to read the news before night falls
  vi.stubEnv('VERDICT_PAUSE_MS', '4000');
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('the village idiot, voted out', () => {
  it('is revealed to everyone and lives on, and night falls', async () => {
    const table = seatTable(ROLES);
    await playUntilVote(table);
    await condemnIdiot(table);

    // Not a word before the narrator has said it
    await vi.advanceTimersByTimeAsync(CLIP_MS - 100);
    expect(table.phone(0).count('day:idiot-pardoned')).toBe(0);

    await vi.advanceTimersByTimeAsync(100);

    // The dead are told too
    for (const phone of table.phones) {
      expect(phone.last('day:idiot-pardoned')).toEqual(['p6']);
      expect(phone.count('day:deaths-announced')).toBe(0);
    }

    expect(table.phone(IDIOT).count('alert:player-is-dead')).toBe(0);
    await table.untilPhase('SEER');
    expect(table.livingNames()).toContain('p6');
    expect(dayClips(table)).toEqual([
      'day/debate-begins',
      'day/vote-begins',
      'day/village-has-voted',
      'day/idiot-is-pardoned',
    ]);
  });

  it('says nothing of it before the vote, not even in their snapshot', async () => {
    const table = seatTable(ROLES);
    await playUntilVote(table);

    for (const phone of [table.phone(0), table.phone(IDIOT)]) {
      phone.drop();
      expect(phone.rejoin().pardonedIdiotName).toBeUndefined();
    }

    expect(JSON.stringify(table.phone(0).received)).not.toContain(
      'VILLAGE_IDIOT'
    );
  });

  it('dies of nothing, and neither does their lover', async () => {
    const table = seatTable(ROLES);
    const idiot = table.phone(IDIOT);
    await playUntilVote(table, { lovers: [idiot, table.phone(4)] });
    await pardon(table);
    await table.untilPhase('SEER');
    expect(table.livingNames()).toEqual(['p0', 'p1', 'p2', 'p3', 'p4', 'p6']);
    expect(table.clips).not.toContain('day/victim-had-a-lover');
  });

  it('loses the captaincy at once to another player, and for good', async () => {
    const table = seatTable(ROLES, CLIP_MS, { captains: [IDIOT, 4, 1] });

    const [cupid, seer, idiot] = [
      table.phone(1),
      table.phone(4),
      table.phone(IDIOT),
    ];

    expect(isToldCaptain(idiot)).toBe(true);
    await playUntilVote(table);
    await pardon(table);
    expect(isToldCaptain(idiot)).toBe(false);
    expect(isToldCaptain(seer)).toBe(true);

    // The next captain dies: the idiot was first in line, but is passed over
    await table.untilPhase('SEER');
    await playNight(table, { victim: seer });
    expect(isToldCaptain(cupid)).toBe(true);
    expect(idiot.count('captain:badge-changed')).toBe(2);
  });

  it('keeps nobody as captain when only they could be', async () => {
    const table = seatTable(ROLES, CLIP_MS, { captains: [IDIOT] });
    await playUntilVote(table);
    await pardon(table);
    expect(table.runtime.game.getCaptain()).toBeNull();
    // Their app coming back on another phone changes nothing
    const idiot = table.phone(IDIOT);
    idiot.drop();
    idiot.connect();
    idiot.send('player:join', 'p6', null, { canBeCaptain: true });
    const snapshot = idiot.last('game:snapshot')[0];
    expect(snapshot.isCaptain).toBeUndefined();
    expect(snapshot.pardonedIdiotName).toBe('p6');
  });

  it('is known to a phone that reconnects, that day and later', async () => {
    const table = seatTable(ROLES);
    await playUntilVote(table);
    await pardon(table);
    const phone = table.phone(3);
    phone.drop();
    const { news, pardonedIdiotName } = phone.rejoin();
    expect(news).toMatchObject({ pardonedIdiotName: 'p6', dayDeaths: [] });
    expect(pardonedIdiotName).toBe('p6');

    await table.untilPhase('SEER');
    phone.drop();
    const atNight = phone.rejoin();
    expect(atNight.news).toBeUndefined();
    expect(atNight.pardonedIdiotName).toBe('p6');
  });

  it('is dead when they leave for good while the narrator pardons them', async () => {
    const table = seatTable(ROLES);
    await playUntilVote(table);
    const idiot = table.phone(IDIOT);
    vi.stubEnv('DISCONNECT_GRACE_MS', '2000');
    await condemnIdiot(table);
    idiot.drop();
    await table.untilPhase('SEER');
    vi.unstubAllEnvs();
    expect(table.livingNames()).not.toContain('p6');
    expect(table.phone(0).count('day:idiot-pardoned')).toBe(0);
    expect(
      table
        .phone(0)
        .last('day:deaths-announced')[0]
        .map((death) => death.cause)
    ).toEqual(['LEFT_GAME']);
  });
});

describe('the village idiot, condemned by the captain', () => {
  it('is pardoned after a tie, which is then settled', async () => {
    const table = seatTable(ROLES, CLIP_MS, { captains: [3] });
    const captain = table.phone(3);
    await playUntilVote(table);
    await vote(table, [table.phone(1), table.phone(IDIOT)]);
    await table.untilPrompted(captain, 'captain:pick-required');
    captain.send('captain:picked-player', table.phone(IDIOT).sid);
    await vi.advanceTimersByTimeAsync(0);
    expect(lastClip(table)).toBe('day/idiot-is-pardoned');
    await vi.advanceTimersByTimeAsync(CLIP_MS);
    expect(table.phone(0).last('day:idiot-pardoned')).toEqual(['p6']);

    // The captain's name is not shown any more
    const reader = table.phone(4);
    reader.drop();
    const { news } = reader.rejoin();
    expect(news?.tieCaptainName).toBeUndefined();
    expect(news?.dayVoteTie.toSorted()).toEqual(['p1', 'p6']);

    // The captain is still the captain
    expect(captain.count('captain:badge-changed')).toBe(1);
    await table.untilPhase('SEER');
    expect(table.livingNames()).toHaveLength(6);
  });

  it('is pardoned when a tie with the captain condemns them', async () => {
    const table = seatTable(ROLES, CLIP_MS, { captains: [3] });
    await playUntilVote(table);
    await vote(table, [table.phone(3), table.phone(IDIOT)]);
    await table.untilPhase('SEER');
    expect(table.clips.slice(-3)).toEqual([
      'day/captain-is-spared',
      'day/idiot-is-pardoned',
      'night/village-falls-asleep-short',
    ]);
    expect(table.livingNames()).toHaveLength(6);
  });

  it('is spared as the captain, still unknown', async () => {
    const table = seatTable(ROLES, CLIP_MS, { captains: [IDIOT] });
    await playUntilVote(table);
    await vote(table, [table.phone(1), table.phone(IDIOT)]);
    await table.untilPhase('SEER');
    expect(table.phone(0).count('day:idiot-pardoned')).toBe(0);
    expect(table.livingNames()).not.toContain('p1');
    expect(table.runtime.game.getCaptain()?.getName()).toBe('p6');
  });
});

/** Until the second day's vote; p1 is devoured in between. */
async function playUntilSecondVote(table: Table) {
  await playUntilVote(table);
  await pardon(table);
  await table.untilPhase('SEER');
  await playNight(table, { victim: table.phone(1) });
}

const voters = (table: Table) => [0, 2, 3, 4].map(table.phone);

describe('the days after the pardon', () => {
  it('neither wait for their vote nor take it', async () => {
    const table = seatTable(ROLES);
    const idiot = table.phone(IDIOT);
    await playUntilSecondVote(table);
    idiot.drop();
    const { pendingPrompt, news } = idiot.rejoin();
    expect(pendingPrompt).toBeUndefined();
    // Yesterday's pardon is no news any more
    expect(news?.pardonedIdiotName).toBeUndefined();

    idiot.send('day:player-voted', table.phone(3).sid);
    await vi.advanceTimersByTimeAsync(0);
    // Not asked for another vote, as a voter whose target died is
    expect(idiot.count('alert:action-error')).toBe(0);

    await vote(table, [table.phone(4)], voters(table));
    expect(lastClip(table)).toBe('day/village-has-voted');
  });

  it('refuse a vote against them, and ask that voter again', async () => {
    const table = seatTable(ROLES);
    const hunter = table.phone(3);
    await playUntilSecondVote(table);
    const asked = hunter.count('day:voting-phase-start');
    hunter.send('day:player-voted', table.phone(IDIOT).sid);
    await vi.advanceTimersByTimeAsync(0);
    expect(hunter.last('alert:action-error')).toEqual(['Invalid vote target']);
    expect(hunter.count('day:voting-phase-start')).toBe(asked + 1);
  });

  it('close once a voter is back, when whoever had not voted is gone', async () => {
    const table = seatTable(ROLES);
    await playUntilSecondVote(table);

    const [wolf, witch, hunter, seer] = [
      table.phone(0),
      table.phone(2),
      table.phone(3),
      table.phone(4),
    ];

    await vote(table, [wolf], [witch, seer]);
    await vote(table, [witch], [wolf]);

    // Everyone else is away when the hunter's grace period runs out
    vi.stubEnv('DISCONNECT_GRACE_MS', '300000');

    for (const phone of [wolf, witch, seer]) {
      phone.drop();
    }

    vi.stubEnv('DISCONNECT_GRACE_MS', '1000');
    hunter.drop();
    await vi.advanceTimersByTimeAsync(10_000);
    vi.unstubAllEnvs();
    expect(table.livingNames()).not.toContain('p3');
    expect(lastClip(table)).not.toBe('day/village-has-voted');

    wolf.rejoin();
    await vi.advanceTimersByTimeAsync(0);
    expect(lastClip(table)).toBe('day/village-has-voted');
  });
});

describe('the village idiot dies like anyone else', () => {
  it.each([
    ['the werewolves', 'WEREWOLVES', 'reveal/village-idiot'],
    ['the witch', 'WITCH_POISON', 'reveal/several'],
  ])('of %s, before their reveal', async (_, cause, reveal) => {
    const table = seatTable(ROLES);
    const idiot = table.phone(IDIOT);
    await playUntilVote(
      table,
      cause === 'WEREWOLVES' ? { victim: idiot } : { poisoned: idiot }
    );
    expect(table.livingNames()).not.toContain('p6');
    expect(
      idiot
        .last('night:deaths-announced')[0]
        .find((death) => death.playerName === 'p6')?.cause
    ).toBe(cause);
    // The narrator turns their card over, as anyone's
    expect(table.clips).toContain(reveal);
    expect(table.phone(0).count('day:idiot-pardoned')).toBe(0);
  });

  it('of the werewolves after it, as the wolves may still pick them', async () => {
    const table = seatTable(ROLES);
    const idiot = table.phone(IDIOT);
    await playUntilVote(table);
    await pardon(table);
    await table.untilPhase('SEER');
    await playNight(table, { victim: idiot });
    expect(table.livingNames()).not.toContain('p6');
    // Everyone knows that card already
    expect(table.clips).toContain('reveal/pardoned-idiot');
    expect(table.clips).not.toContain('reveal/village-idiot');
  });

  it('of the hunter’s shot, on the day after', async () => {
    const table = seatTable(ROLES);
    const [hunter, idiot] = [table.phone(3), table.phone(IDIOT)];
    await playUntilVote(table);
    await pardon(table);
    await table.untilPhase('SEER');
    await playNight(table, { victim: table.phone(1) });
    await vote(table, [hunter], [0, 2, 3, 4].map(table.phone));
    await table.untilPrompted(hunter, 'hunter:pick-required');
    hunter.send('hunter:killed-player', idiot.sid);
    await vi.advanceTimersByTimeAsync(0);
    expect(table.livingNames()).not.toContain('p6');
  });

  it('of grief, when their lover is voted out', async () => {
    const table = seatTable(ROLES);
    const seer = table.phone(4);
    await playUntilVote(table, { lovers: [table.phone(IDIOT), seer] });
    await vote(table, [seer]);
    await table.untilPhase('WEREWOLF');
    expect(table.livingNames()).not.toContain('p6');
    expect(table.phone(0).count('day:idiot-pardoned')).toBe(0);
  });
});

/** Plays the first night and its dawn, up to a debate with a time limit. */
async function playUntilDebate(table: Table) {
  const gameActions = table.runtime.segmentsManager.getGameActions();
  const cupid = table.phone(1);
  await table.untilPrompted(cupid, 'cupid:pick-required');
  const lovers = [table.phone(2), table.phone(4)];
  cupid.send(
    'cupid:lovers-pick',
    lovers.map((lover) => lover.sid)
  );
  await table.untilPrompted(table.phone(4), 'alert:player-is-lover');

  for (const lover of lovers) {
    lover.send('alert:lover-closed-alert');
  }

  await playNightTurns(table, { victim: table.phone(5) });

  while (!gameActions.isDiscussionActive()) {
    await vi.advanceTimersByTimeAsync(500);
  }
}

/** Waits until the grace of a dropped phone ran out. */
async function playUntilGone(table: Table, phone: Phone) {
  while (table.livingNames().includes(phone.name)) {
    await vi.advanceTimersByTimeAsync(500);
  }
}

/** The village pardons its idiot, and loses these players the same day. */
async function pardonAndLose(
  table: Table,
  seats: readonly number[],
  night?: Night
) {
  const { game } = table.runtime;
  await playUntilVote(table, night);
  await pardon(table);

  for (const seat of seats) {
    const player = game.getPlayerBySocketId(table.phone(seat).sid);

    if (player) {
      game.handlePlayerDeath(player);
    }
  }
}

describe('a game around the village idiot', () => {
  it('skips the vote of a werewolf alone with them, who has nobody to vote for', async () => {
    const table = seatTable(ROLES);
    const wolf = table.phone(0);
    await pardonAndLose(table, [2, 3, 4]);
    await table.untilPrompted(wolf, 'werewolf:pick-required');
    wolf.send('werewolf:player-voted', table.phone(1).sid);
    const asked = wolf.count('day:voting-phase-start');
    await table.untilPrompted(wolf, 'werewolf:pick-required');
    expect(table.livingNames()).toEqual(['p0', 'p6']);
    expect(wolf.count('day:voting-phase-start')).toBe(asked);
    // No debate, and no call to vote
    expect(table.clips.slice(table.clips.lastIndexOf('reveal/cupid'))).toEqual([
      'reveal/cupid',
      'day/nobody-is-executed',
      'night/village-falls-asleep-short',
      expect.stringContaining('werewolves/'),
    ]);

    wolf.send('werewolf:player-voted', table.phone(IDIOT).sid);
    await table.untilPhase('FINISHED');
    expect(table.runtime.game.getLastGameResult()?.winningFaction).toBe(
      'werewolves'
    );
  });

  it('skips the vote of two werewolves left with them, up to their win', async () => {
    const table = seatTable([...ROLES, 'WEREWOLF']);
    const [wolf, idiot, other] = [0, IDIOT, 7].map(table.phone);
    await pardonAndLose(table, [2, 3, 4]);
    await table.untilPrompted(wolf, 'werewolf:pick-required');
    devour(table, table.phone(1));
    const asked = other.count('day:voting-phase-start');
    await table.untilPrompted(other, 'werewolf:pick-required');
    expect(table.livingNames()).toEqual(['p0', 'p6', 'p7']);
    expect(other.count('day:voting-phase-start')).toBe(asked);

    devour(table, idiot);
    await table.untilPhase('FINISHED');
    expect(table.livingNames()).toEqual(['p0', 'p7']);
    expect(table.runtime.game.getLastGameResult()?.winningFaction).toBe(
      'werewolves'
    );
  });

  it('keeps the vote when one of the two werewolves is in love with them', async () => {
    const table = seatTable([...ROLES, 'WEREWOLF']);
    const [wolf, idiot, other] = [0, IDIOT, 7].map(table.phone);
    await pardonAndLose(table, [2, 3, 4], { lovers: [idiot, other] });
    await table.untilPrompted(wolf, 'werewolf:pick-required');
    devour(table, table.phone(1));
    await table.untilPrompted(other, 'day:voting-phase-start');
    expect(table.livingNames()).toEqual(['p0', 'p6', 'p7']);
  });

  it('ends the vote when a departure leaves two werewolves with them', async () => {
    const table = seatTable([...ROLES, 'WEREWOLF']);
    const [wolf, last, other] = [0, 1, 7].map(table.phone);
    await pardonAndLose(table, [2, 3]);
    await table.untilPrompted(wolf, 'werewolf:pick-required');
    devour(table, table.phone(4));
    await table.untilPrompted(wolf, 'day:voting-phase-start');
    const asked = wolf.count('day:voting-phase-start');
    wolf.send('day:player-voted', last.sid);
    // The other werewolf has not voted yet
    last.drop();
    await table.untilPhase('WEREWOLF');
    expect(table.livingNames()).toEqual(['p0', 'p6', 'p7']);
    expect(wolf.count('day:voting-phase-start')).toBe(asked);
    expect(other.count('day:voting-phase-start')).toBe(asked);
  });

  it('ends the vote when a departure leaves a werewolf alone with them', async () => {
    const table = seatTable(ROLES);
    const [wolf, last] = [table.phone(0), table.phone(1)];
    await pardonAndLose(table, [2, 3]);
    await table.untilPrompted(wolf, 'werewolf:pick-required');
    wolf.send('werewolf:player-voted', table.phone(4).sid);
    const asked = wolf.count('day:voting-phase-start');
    await table.untilPrompted(wolf, 'day:voting-phase-start');
    wolf.send('day:player-voted', last.sid);
    last.drop();
    await table.untilPhase('WEREWOLF');
    expect(table.livingNames()).toEqual(['p0', 'p6']);
    // Not asked again when the one they voted for left: nobody else is there
    expect(wolf.count('day:voting-phase-start')).toBe(asked + 1);
  });

  it('takes the choice back from a werewolf captain when a departure leaves only werewolves with them', async () => {
    const table = seatTable([...ROLES, 'WEREWOLF'], CLIP_MS, { captains: [7] });
    const [wolf, last, captain] = [0, 1, 7].map(table.phone);
    await pardonAndLose(table, [2, 3]);
    await table.untilPrompted(wolf, 'werewolf:pick-required');
    devour(table, table.phone(4));
    await table.untilPrompted(wolf, 'day:voting-phase-start');
    wolf.send('day:player-voted', last.sid);
    last.send('day:player-voted', captain.sid);
    captain.send('day:player-voted', wolf.sid);
    await table.untilPrompted(captain, 'captain:pick-required');
    const asked = captain.count('captain:pick-required');
    last.drop();
    await table.untilPhase('WEREWOLF');
    expect(table.livingNames()).toEqual(['p0', 'p6', 'p7']);
    expect(captain.count('captain:pick-required')).toBe(asked);
  });

  it('spares the werewolf tied with a werewolf captain when only they are left with them', async () => {
    const table = seatTable([...ROLES, 'WEREWOLF', 'VILLAGER'], CLIP_MS, {
      captains: [7],
    });

    const [wolf, first, second, captain] = [0, 1, 4, 7].map(table.phone);
    await pardonAndLose(table, [2, 3]);
    await table.untilPrompted(wolf, 'werewolf:pick-required');
    devour(table, table.phone(8));
    await table.untilPrompted(wolf, 'day:voting-phase-start');
    wolf.send('day:player-voted', captain.sid);
    first.send('day:player-voted', captain.sid);
    second.send('day:player-voted', wolf.sid);
    first.drop();
    second.drop();
    // They leave for good while the narrator says that the captain is spared
    await vi.advanceTimersByTimeAsync(GRACE_MS - CLIP_MS / 2);
    captain.send('day:player-voted', wolf.sid);
    await vi.advanceTimersByTimeAsync(0);
    expect(lastClip(table)).toBe('day/captain-is-spared');
    await table.untilPhase('WEREWOLF');
    expect(table.livingNames()).toEqual(['p0', 'p6', 'p7']);
  });

  it('asks nobody to vote again while the last villager is about to die of grief', async () => {
    const table = seatTable([...ROLES, 'WEREWOLF']);
    // The witch and the seer are in love
    const [wolf, witch, seer, other] = [0, 2, 4, 7].map(table.phone);
    await pardonAndLose(table, [3]);
    await playNight(table, { victim: table.phone(1) });
    wolf.send('day:player-voted', witch.sid);
    seer.send('day:player-voted', wolf.sid);
    const asked = wolf.count('day:voting-phase-start');
    witch.drop();
    await playUntilGone(table, witch);
    expect(table.livingNames()).toEqual(['p0', 'p4', 'p6', 'p7']);
    wolf.send('day:player-voted', other.sid);
    other.send('day:player-voted', wolf.sid);
    await table.untilPhase('WEREWOLF');
    expect(table.livingNames()).toEqual(['p0', 'p6', 'p7']);
    expect(wolf.count('day:voting-phase-start')).toBe(asked);
  });

  it('cuts the debate short when a departure leaves only werewolves with them', async () => {
    const table = seatTable([...ROLES, 'WEREWOLF'], CLIP_MS, {
      settings: {
        expectedPlayers: null,
        werewolfCount: null,
        debateSeconds: 1800,
      },
    });

    const [wolf, last] = [0, 1].map(table.phone);
    const { game, segmentsManager } = table.runtime;
    const gameActions = segmentsManager.getGameActions();
    await playUntilDebate(table);
    const idiot = game.getPlayerBySocketId(table.phone(IDIOT).sid);

    if (idiot) {
      game.pardonIdiot(idiot);
    }

    for (const seat of [2, 3, 4]) {
      const player = game.getPlayerBySocketId(table.phone(seat).sid);

      if (player) {
        game.handlePlayerDeath(player);
      }
    }

    expect(gameActions.isDiscussionActive()).toBe(true);
    const asked = wolf.count('day:voting-phase-start');
    last.drop();
    await table.untilPhase('WEREWOLF');
    expect(table.livingNames()).toEqual(['p0', 'p6', 'p7']);
    expect(wolf.count('day:voting-phase-start')).toBe(asked);
    expect(
      table.clips.filter((clip) => clip === 'day/nobody-is-executed')
    ).toHaveLength(1);
  });

  it('keeps the vote when a departure leaves one of the werewolves in love with them', async () => {
    const table = seatTable([...ROLES, 'WEREWOLF']);
    const [wolf, last, idiot, other] = [0, 1, IDIOT, 7].map(table.phone);
    await pardonAndLose(table, [2, 3], { lovers: [idiot, other] });
    await table.untilPrompted(wolf, 'werewolf:pick-required');
    devour(table, table.phone(4));
    await table.untilPrompted(wolf, 'day:voting-phase-start');
    wolf.send('day:player-voted', last.sid);
    last.drop();
    await table.untilPrompted(wolf, 'day:voting-phase-start');
    expect(table.phase()).toBe('DAY');
    expect(table.livingNames()).toEqual(['p0', 'p6', 'p7']);
  });

  it('keeps the vote of two werewolves left with an idiot nobody has pardoned', async () => {
    const table = seatTable([...ROLES, 'WEREWOLF']);
    const { game } = table.runtime;
    const wolf = table.phone(0);
    await playUntilVote(table);

    for (const seat of [2, 3, 4]) {
      const player = game.getPlayerBySocketId(table.phone(seat).sid);

      if (player) {
        game.handlePlayerDeath(player);
      }
    }

    table.phone(1).drop();
    await playUntilGone(table, table.phone(1));
    expect(table.livingNames()).toEqual(['p0', 'p6', 'p7']);
    wolf.send('day:player-voted', table.phone(IDIOT).sid);
    await vi.advanceTimersByTimeAsync(CLIP_MS * 3);
    expect(table.phase()).toBe('DAY');
    expect(game.isVotePointless()).toBe(false);
  });

  it('forgets the pardon when it restarts', async () => {
    const table = seatTable(ROLES);
    await playUntilVote(table);
    await pardon(table);
    const { game, segmentsManager } = table.runtime;
    finishGame(segmentsManager, game, 'villagers');
    table.phone(0).send('game:restart');

    for (const phone of table.phones) {
      phone.send('player:join', phone.name);
    }

    expect(game.getPardonedIdiot()).toBeNull();
    table.phone(0).send('lobby:start-game');
    const [reader] = table.phones;
    reader?.drop();
    expect(reader?.rejoin().pardonedIdiotName).toBeUndefined();
    expect(
      [...game.getPlayerList().values()].every((player) => player.canVoteByDay)
    ).toBe(true);
  });

  it('deals them only when the creator asks for it, as a villager', () => {
    expect(buildRolesList(9)).not.toContain('VILLAGE_IDIOT');
    const roles = buildRolesList(9, null, ['VILLAGE_IDIOT']);
    expect(roles.filter((role) => role === 'VILLAGE_IDIOT')).toHaveLength(1);
    expect(roles.filter((role) => role === 'VILLAGER')).toHaveLength(1);
    expect(roles.filter((role) => role === 'WEREWOLF')).toHaveLength(3);
  });
});
