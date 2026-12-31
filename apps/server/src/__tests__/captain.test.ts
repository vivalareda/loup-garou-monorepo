import type { Role } from '@repo/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DeathManager } from '@/core/death-manager';
import { Game } from '@/core/game';
import { newHost } from './helpers/fake-socket';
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

const AFTER_GRACE_MS = 301_000;
const HOUR_MS = 60 * 60_000;

/** Plays the first night and its dawn, up to the village's vote. */
async function playUntilVote(table: Table, victim = table.phone(5)) {
  const [wolf, cupid, witch, , seer] = table.phones.map((_, seat) =>
    table.phone(seat)
  );

  await table.untilPrompted(cupid, 'cupid:pick-required');
  cupid.send('cupid:lovers-pick', [witch.sid, seer.sid]);
  await table.untilPrompted(seer, 'alert:player-is-lover');
  witch.send('alert:lover-closed-alert');
  seer.send('alert:lover-closed-alert');
  await table.untilPrompted(seer, 'seer:pick-required');
  seer.send('seer:picked-player', cupid.sid);
  await table.untilPrompted(wolf, 'werewolf:pick-required');
  wolf.send('werewolf:player-voted', victim.sid);
  await table.untilPrompted(witch, 'witch:can-heal');
  witch.send('witch:skipped-heal');
  await table.untilPrompted(witch, 'witch:pick-poison-player');
  witch.send('witch:skipped-poison');
  await table.untilPrompted(wolf, 'day:voting-phase-start');
}

/** The six living players share their votes equally between `accused`. */
async function tie(table: Table, accused: readonly Phone[]) {
  const living = table.livingNames();

  const voters = table.phones.filter((phone) => living.includes(phone.name));

  for (const [index, voter] of voters.entries()) {
    voter.send('day:player-voted', accused[index % accused.length].sid);
  }

  await vi.advanceTimersByTimeAsync(0);
}

const lastClip = (table: Table) => table.clips.at(-1);

const targetNames = (phone: Phone) =>
  phone.last('captain:pick-required')[0].map((target) => target.name);

/** The phones that were told they are the captain, and not since otherwise. */
const badgeHolders = (table: Table) =>
  table.phones
    .filter(
      (phone) =>
        phone.count('captain:badge-changed') > 0 &&
        phone.last('captain:badge-changed')[0]
    )
    .map((phone) => phone.name);

const dayDeaths = (table: Table) =>
  table
    .phone(0)
    .last('day:deaths-announced')[0]
    .map(({ playerName, cause }) => [playerName, cause]);

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('drawing the captain', () => {
  it('draws any of the players, whatever their role', () => {
    const drawn = new Set<string>();

    for (let index = 0; index < 7; index++) {
      const game = new Game(newHost(), new DeathManager());

      for (let seat = 0; seat < 7; seat++) {
        game.addPlayer(`p${seat}`, `sid-${seat}`).canBeCaptain = true;
      }

      vi.spyOn(Math, 'random').mockReturnValue((index + 0.5) / 7);
      game.startCaptaincy();
      drawn.add(game.getCaptain()?.getName() ?? 'nobody');
    }

    expect([...drawn]).toEqual(['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6']);
  });

  it('tells only the captain, before the first night, and no clip says it', () => {
    const table = seatTable(ROLES, CLIP_MS, { captains: [6, 0] });

    expect(badgeHolders(table)).toEqual(['p6']);
    expect(table.phone(0).count('captain:badge-changed')).toBe(0);
    expect(table.clips).toEqual(['night/village-falls-asleep']);
  });

  it('only draws players whose app can show it, also as a replacement', async () => {
    // Everyone else's app is older
    const table = seatTable(ROLES, CLIP_MS, { captains: [5] });
    expect(badgeHolders(table)).toEqual(['p5']);
    await playUntilVote(table);
    expect(table.livingNames()).not.toContain('p5');

    // Nobody can replace them: a tie works as without a captain
    await tie(table, [table.phone(0), table.phone(1)]);
    expect(table.runtime.game.getCaptain()).toBeNull();
    expect(lastClip(table)).toBe('day/nobody-is-executed');
  });

  it('has none when the creator turned it off', async () => {
    const table = seatTable(ROLES, CLIP_MS, {
      captains: [6],
      settings: {
        expectedPlayers: null,
        werewolfCount: null,
        hasCaptain: false,
      },
    });

    await playUntilVote(table);
    await tie(table, [table.phone(0), table.phone(1)]);

    expect(badgeHolders(table)).toEqual([]);
    expect(lastClip(table)).toBe('day/nobody-is-executed');
    expect(table.phone(0).last('day:vote-tie')).toEqual([['p0', 'p1']]);
    await table.untilPhase('SEER');
    expect(table.livingNames()).toHaveLength(6);
  });

  it('has one when the creator’s app does not send the setting', () => {
    const table = seatTable(ROLES, CLIP_MS, {
      captains: [6],
      settings: { expectedPlayers: null, werewolfCount: 1 },
    });

    expect(badgeHolders(table)).toEqual(['p6']);
  });
});

describe('a tied vote', () => {
  let table: Table;

  const seat = async (captains: readonly number[]) => {
    table = seatTable(ROLES, CLIP_MS, { captains });
    await playUntilVote(table);
  };

  const accuse = async (...seats: number[]) => {
    await tie(
      table,
      seats.map((accused) => table.phone(accused))
    );
  };

  it('is settled by the captain, whose victim takes others along', async () => {
    await seat([6, 0, 1]);
    const captain = table.phone(6);
    const hunter = table.phone(3);
    const watcher = table.watch();
    await accuse(1, 3);

    // Everyone learns who the captain is, and only now
    expect(watcher.last('day:vote-tie')).toEqual([['p1', 'p3'], 'p6']);
    expect(lastClip(table)).toBe('day/captain-breaks-the-tie');
    expect(captain.count('captain:pick-required')).toBe(0);
    await table.untilPrompted(captain, 'captain:pick-required');
    expect(targetNames(captain)).toEqual(['p1', 'p3']);
    expect(table.phone(0).count('captain:pick-required')).toBe(0);

    captain.send('captain:picked-player', hunter.sid);
    await vi.advanceTimersByTimeAsync(0);
    expect(lastClip(table)).toBe('day/someone-is-condemned');
    expect(dayDeaths(table)).toEqual([['p3', 'DAY_VOTE']]);

    // The hunter shoots a lover, who takes the other one along
    await table.untilPrompted(hunter, 'hunter:pick-required');
    hunter.send('hunter:killed-player', table.phone(2).sid);
    await table.untilPhase('WEREWOLF');
    expect(dayDeaths(table)).toEqual([
      ['p3', 'DAY_VOTE'],
      ['p2', 'HUNTER_REVENGE'],
      ['p4', 'PARTNER_SUICIDE'],
    ]);
    expect(table.clips).not.toContain('day/nobody-is-executed');
    expect(table.clips).not.toContain('day/village-has-voted');
  });

  it('names the captain to the others only while they decide', async () => {
    await seat([6]);
    const other = table.phone(0);
    const before = JSON.stringify(other.received);
    expect(before).not.toContain('aptain:');
    expect(before).not.toContain('isCaptain');
    other.drop();
    expect(other.rejoin().news?.tieCaptainName).toBeUndefined();

    await accuse(1, 3);
    other.drop();
    expect(other.rejoin().news).toMatchObject({
      dayVoteTie: ['p1', 'p3'],
      tieCaptainName: 'p6',
    });

    await vi.advanceTimersByTimeAsync(CLIP_MS);
    table.phone(6).send('captain:picked-player', table.phone(1).sid);
    await vi.advanceTimersByTimeAsync(0);
    other.drop();
    const { news, isCaptain } = other.rejoin();
    expect(news?.dayVoteTie).toEqual(['p1', 'p3']);
    expect(news?.tieCaptainName).toBeUndefined();
    expect(isCaptain).toBeUndefined();
  });

  it('refuses a target who is not tied, and anybody else’s choice', async () => {
    await seat([6]);
    const captain = table.phone(6);
    await accuse(1, 3);
    // Not while the narrator still talks
    captain.send('captain:picked-player', table.phone(1).sid);
    expect(captain.last('alert:action-error')).toEqual([
      'Captain pick is not allowed now',
    ]);
    await table.untilPrompted(captain, 'captain:pick-required');

    table.phone(0).send('captain:picked-player', table.phone(1).sid);
    expect(table.phone(0).last('alert:action-error')).toEqual([
      'Captain pick is not allowed now',
    ]);

    for (const target of [table.phone(0).sid, captain.sid, 'nobody', null]) {
      captain.send('captain:picked-player', target);
      expect(captain.last('alert:action-error')).toEqual([
        'Invalid Captain target',
      ]);
    }

    // Asked again each time
    expect(captain.count('captain:pick-required')).toBe(5);
    await vi.advanceTimersByTimeAsync(0);
    expect(table.livingNames()).toHaveLength(6);
  });

  it('waits for the captain however long they take', async () => {
    await seat([6]);
    const captain = table.phone(6);
    await accuse(1, 3);
    await vi.advanceTimersByTimeAsync(3 * HOUR_MS);

    expect(table.phase()).toBe('DAY');
    expect(table.livingNames()).toHaveLength(6);
    expect(captain.count('game:phase-timed-out')).toBe(0);

    captain.send('captain:picked-player', table.phone(1).sid);
    await table.untilPhase('SEER');
    expect(dayDeaths(table)).toEqual([['p1', 'DAY_VOTE']]);
  });

  it('does not reach the captain when the day ends before everyone voted', async () => {
    vi.stubEnv('DAY_VOTE_TIMEOUT_MS', '600000');
    await seat([6]);
    vi.unstubAllEnvs();
    table.phone(0).send('day:player-voted', table.phone(1).sid);
    table.phone(1).send('day:player-voted', table.phone(0).sid);
    await table.untilPhase('SEER');

    expect(table.phone(6).count('captain:pick-required')).toBe(0);
    expect(table.livingNames()).toHaveLength(6);
  });

  it('condemns the only other tied player when the captain is tied', async () => {
    await seat([1]);
    await accuse(1, 6);
    expect(table.phone(0).last('day:vote-tie')).toEqual([['p1', 'p6'], 'p1']);
    expect(lastClip(table)).toBe('day/captain-is-spared');

    await table.untilPhase('SEER');
    expect(dayDeaths(table)).toEqual([['p6', 'DAY_VOTE']]);
    expect(table.phone(1).count('captain:pick-required')).toBe(0);
    expect(table.clips).toContain('day/someone-is-condemned');
    // Still the captain
    expect(badgeHolders(table)).toEqual(['p1']);
  });

  it('lets a tied captain choose among several others, never themself', async () => {
    await seat([1]);
    const captain = table.phone(1);
    await accuse(1, 3, 6);
    expect(lastClip(table)).toBe('day/captain-is-spared');
    await table.untilPrompted(captain, 'captain:pick-required');
    expect(targetNames(captain)).toEqual(['p3', 'p6']);

    captain.send('captain:picked-player', captain.sid);
    expect(captain.last('alert:action-error')).toEqual([
      'Invalid Captain target',
    ]);

    captain.send('captain:picked-player', table.phone(6).sid);
    await table.untilPhase('SEER');
    expect(dayDeaths(table)).toEqual([['p6', 'DAY_VOTE']]);
  });

  it('spares a captain tied with their lover, who then takes them along', async () => {
    await seat([2, 6]);
    await accuse(2, 4);
    expect(lastClip(table)).toBe('day/captain-is-spared');
    await table.untilPhase('WEREWOLF');

    expect(dayDeaths(table)).toEqual([
      ['p4', 'DAY_VOTE'],
      ['p2', 'PARTNER_SUICIDE'],
    ]);
    // The next one is drawn once the lovers are both dead
    expect(badgeHolders(table)).toEqual(['p6']);
  });

  it('gives the captain their choice back after a reconnection', async () => {
    await seat([6]);
    const captain = table.phone(6);
    await accuse(1, 3);
    await table.untilPrompted(captain, 'captain:pick-required');

    captain.drop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(table.phase()).toBe('DAY');
    const { pendingPrompt, isCaptain } = captain.rejoin();
    expect(isCaptain).toBe(true);
    expect(pendingPrompt).toMatchObject({
      kind: 'CAPTAIN',
      targets: [{ name: 'p1' }, { name: 'p3' }],
    });

    captain.send('captain:picked-player', table.phone(1).sid);
    await table.untilPhase('SEER');
    expect(dayDeaths(table)).toEqual([['p1', 'DAY_VOTE']]);
  });

  it('follows a tied player to their new socket', async () => {
    await seat([6]);
    const captain = table.phone(6);
    await accuse(1, 3);
    await table.untilPrompted(captain, 'captain:pick-required');
    table.phone(1).drop();
    table.phone(1).rejoin();

    expect(captain.last('captain:pick-required')[0][0]).toMatchObject({
      name: 'p1',
      socketId: table.phone(1).sid,
    });
    captain.send('captain:picked-player', table.phone(1).sid);
    await table.untilPhase('SEER');
    expect(dayDeaths(table)).toEqual([['p1', 'DAY_VOTE']]);
  });

  it('kills nobody when the captain leaves for good before choosing', async () => {
    await seat([6, 0]);
    await accuse(1, 3);
    await table.untilPrompted(table.phone(6), 'captain:pick-required');
    table.phone(6).drop();
    await vi.advanceTimersByTimeAsync(AFTER_GRACE_MS);

    expect(table.clips).toContain('day/nobody-is-executed');
    expect(table.phone(0).last('day:vote-tie')).toEqual([['p1', 'p3']]);
    await table.untilPhase('SEER');
    expect(dayDeaths(table)).toEqual([['p6', 'LEFT_GAME']]);
    expect(badgeHolders(table)).toContain('p0');
  });

  it('kills nobody when the captain leaves while the narrator talks', async () => {
    await seat([6, 0]);
    table.phone(6).send('day:player-voted', table.phone(1).sid);
    table.phone(6).drop();
    await vi.advanceTimersByTimeAsync(AFTER_GRACE_MS - 1000 - CLIP_MS);

    // Six votes, the captain's among them: they are away but not gone yet
    for (const [index, voter] of [0, 1, 2, 3, 4].entries()) {
      table
        .phone(voter)
        .send('day:player-voted', table.phone(index % 2 === 0 ? 3 : 1).sid);
    }

    await vi.advanceTimersByTimeAsync(0);
    expect(lastClip(table)).toBe('day/captain-breaks-the-tie');
    await table.untilPhase('SEER');
    expect(table.clips).toContain('day/nobody-is-executed');
    expect(table.livingNames()).toEqual(['p0', 'p1', 'p2', 'p3', 'p4']);
  });

  it('still asks about the last tied player when the others leave', async () => {
    await seat([6]);
    const captain = table.phone(6);
    await accuse(1, 3);
    await table.untilPrompted(captain, 'captain:pick-required');
    table.phone(3).drop();
    await vi.advanceTimersByTimeAsync(AFTER_GRACE_MS);

    expect(table.phase()).toBe('DAY');
    expect(targetNames(captain)).toEqual(['p1']);
    captain.send('captain:picked-player', table.phone(1).sid);
    await table.untilPhase('SEER');
    expect(dayDeaths(table)).toEqual([
      ['p3', 'LEFT_GAME'],
      ['p1', 'DAY_VOTE'],
    ]);
  });

  it('kills nobody once every tied player left', async () => {
    await seat([6]);
    await accuse(1, 3);
    await table.untilPrompted(table.phone(6), 'captain:pick-required');
    table.phone(1).drop();
    table.phone(3).drop();
    await vi.advanceTimersByTimeAsync(AFTER_GRACE_MS);

    expect(table.clips).toContain('day/nobody-is-executed');
    await table.untilPhase('SEER');
    expect(table.livingNames()).toEqual(['p0', 'p2', 'p4', 'p6']);
  });

  it('ends the game at once when the last werewolf leaves meanwhile', async () => {
    await seat([6]);
    await accuse(1, 0);
    await table.untilPrompted(table.phone(6), 'captain:pick-required');
    table.phone(0).drop();
    await vi.advanceTimersByTimeAsync(AFTER_GRACE_MS);

    expect(table.phase()).toBe('FINISHED');
    expect(table.livingNames()).toContain('p1');
  });

  it('is forgotten when the game restarts', async () => {
    await seat([6]);
    const captain = table.phone(6);
    await accuse(1, 3);
    await table.untilPrompted(captain, 'captain:pick-required');
    table.runtime.reset();

    captain.send('captain:picked-player', table.phone(1).sid);
    expect(captain.last('alert:action-error')).toEqual([
      'Captain pick is not allowed now',
    ]);
    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(table.phase()).toBe('LOBBY');
    expect(table.runtime.game.getCaptain()).toBeNull();

    // The next game draws its own, with the setting as it was
    for (const phone of table.phones) {
      phone.send('player:join', phone.name, null, { canBeCaptain: true });
    }

    table.phone(0).send('lobby:start-game');
    expect(table.runtime.game.getCaptain()?.getName()).toBeDefined();
  });

  it('does not wait for a captain who comes back with an older app', async () => {
    await seat([6, 0]);
    await accuse(1, 3);
    await table.untilPrompted(table.phone(6), 'captain:pick-required');
    table.phone(6).drop();
    table.phone(6).connect();
    table.phone(6).send('player:join', 'p6');
    await vi.advanceTimersByTimeAsync(0);

    expect(lastClip(table)).toBe('day/nobody-is-executed');
    await table.untilPhase('SEER');
    expect(table.runtime.game.getCaptain()?.getName()).toBe('p0');
  });
});

describe('replacing the captain', () => {
  it('waits for the dawn that tells their death', async () => {
    const table = seatTable(ROLES, CLIP_MS, { captains: [5, 6] });
    const successor = table.phone(6);
    await playUntilVote(table);

    expect(successor.last('captain:badge-changed')).toEqual([true]);
    expect(table.phone(5).last('captain:badge-changed')).toEqual([false]);

    const events = successor.received.map(({ event }) => event);
    expect(events.indexOf('captain:badge-changed')).toBeGreaterThan(
      events.indexOf('night:deaths-announced')
    );

    // They find out from their card, also when the app restarts
    successor.drop();
    expect(successor.rejoin().isCaptain).toBe(true);
  });

  it('waits for the deaths that follow theirs', async () => {
    // The captain is the hunter, and the next in line the one he shoots
    const table = seatTable(ROLES, CLIP_MS, { captains: [3, 6, 1] });
    await playUntilVote(table);

    for (const phone of table.phones) {
      phone.send('day:player-voted', table.phone(3).sid);
    }

    await table.untilPrompted(table.phone(3), 'hunter:pick-required');
    expect(badgeHolders(table)).toEqual(['p3']);
    table.phone(3).send('hunter:killed-player', table.phone(6).sid);
    await table.untilPhase('SEER');

    expect(table.phone(6).count('captain:badge-changed')).toBe(0);
    expect(badgeHolders(table)).toEqual(['p1']);
  });

  it('happens before the vote when they leave during the debate', async () => {
    vi.stubEnv('DAY_DISCUSSION_MS', '300000');
    const table = seatTable(ROLES, CLIP_MS, { captains: [6, 1] });
    const vote = playUntilVote(table);
    await table.untilPhase('DAY');
    table.phone(6).drop();
    await vote;
    vi.unstubAllEnvs();

    expect(badgeHolders(table)).toContain('p1');
    expect(table.runtime.game.getCaptain()?.getName()).toBe('p1');
  });

  it('draws nobody once the game is over', async () => {
    const table = seatTable(ROLES, CLIP_MS, { captains: [0, 6] });
    await playUntilVote(table);

    for (const phone of table.phones) {
      phone.send('day:player-voted', table.phone(0).sid);
    }

    await table.untilPhase('FINISHED');
    expect(table.phone(6).count('captain:badge-changed')).toBe(0);
  });
});
