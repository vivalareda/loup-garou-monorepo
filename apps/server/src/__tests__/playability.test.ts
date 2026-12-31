import type { Role } from '@repo/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLIP_MS, type Phone, seatTable, type Table } from './helpers/table';

/**
 * Whole games on fake phones that lock, reconnect and tap at bad moments,
 * around a narrator whose clips take time. Each test is a way a real table
 * got stuck or was told something wrong.
 */
const ROLES: Role[] = [
  'WEREWOLF',
  'CUPID',
  'WITCH',
  'HUNTER',
  'SEER',
  'VILLAGER',
  'VILLAGER',
];

/** Plays the first night until the werewolf is asked for a victim. */
async function playUntilWolves(table: Table, lovers: readonly [Phone, Phone]) {
  const wolf = table.phone(0);
  const cupid = table.phone(1);
  const witch = table.phone(2);
  const seer = table.phone(4);
  await table.untilPrompted(cupid, 'cupid:pick-required');
  cupid.send(
    'cupid:lovers-pick',
    lovers.map((lover) => lover.sid)
  );
  await table.untilPrompted(lovers[1], 'alert:player-is-lover');

  for (const lover of lovers) {
    lover.send('alert:lover-closed-alert');
  }

  await table.untilPrompted(seer, 'seer:pick-required');
  seer.send('seer:picked-player', witch.sid);
  await table.untilPrompted(wolf, 'werewolf:pick-required');
}

/** Plays the first night up to the werewolves' vote for `victim`. */
async function playUntilVictim(
  table: Table,
  lovers: readonly [Phone, Phone],
  victim: Phone
) {
  await playUntilWolves(table, lovers);
  table.phone(0).send('werewolf:player-voted', victim.sid);
}

/** The witch keeps both potions; plays on until the village votes. */
async function playUntilDayVote(table: Table) {
  const witch = table.phone(2);
  await table.untilPrompted(witch, 'witch:can-heal');
  witch.send('witch:skipped-heal');
  await table.untilPrompted(witch, 'witch:pick-poison-player');
  witch.send('witch:skipped-poison');
  await table.untilPrompted(table.phone(0), 'day:voting-phase-start');
}

/** Every living player votes `target` out (who votes for the werewolf). */
function voteOut(table: Table, target: Phone) {
  const living = table.livingNames();

  for (const phone of table.phones) {
    if (living.includes(phone.name) && phone !== target) {
      phone.send('day:player-voted', target.sid);
    }
  }

  target.send('day:player-voted', table.phone(0).sid);
}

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

describe('a table that plays through its phones locking', () => {
  let table: Table;
  let phones: Phone[];

  beforeEach(() => {
    // Shorter than by default, so that it can run out within one turn
    vi.stubEnv('DISCONNECT_GRACE_MS', '90000');
    table = seatTable(ROLES);
    ({ phones } = table);
  });

  /** The usual first night: p2 and p4 in love, p5 devoured. */
  async function firstNight() {
    await playUntilVictim(
      table,
      [table.phone(2), table.phone(4)],
      table.phone(5)
    );
  }

  it('lists only living players once someone rejoins', async () => {
    await firstNight();
    await playUntilDayVote(table);
    expect(table.livingNames()).not.toContain('p5');

    table.phone(6).drop();
    table.phone(6).rejoin();

    const [listed] = table.phone(0).last('lobby:players-list');
    expect(listed.map((player) => player.name)).toEqual(table.livingNames());
  });

  it('asks the witch about the victim even if the werewolf left after voting', async () => {
    await firstNight();
    table.phone(0).drop();
    await table.untilPrompted(table.phone(2), 'witch:can-heal');

    expect(table.phone(2).last('witch:can-heal')).toEqual([table.phone(5).sid]);
  });

  it('survives the werewolf dropping while the witch is being woken', async () => {
    await firstNight();
    await table.untilPhase('WITCH-HEAL');
    table.phone(0).drop();
    await table.untilPrompted(table.phone(2), 'witch:can-heal');

    expect(table.phase()).toBe('WITCH-HEAL');
  });

  it('resolves the vote once when someone drops during "the village has spoken"', async () => {
    await firstNight();
    await playUntilDayVote(table);
    voteOut(table, table.phone(3));
    table.phone(6).drop();
    await table.untilPrompted(table.phone(3), 'hunter:pick-required');
    table.phone(3).send('hunter:killed-player', table.phone(1).sid);
    await table.untilPrompted(table.phone(0), 'werewolf:pick-required');

    expect(table.phone(3).count('hunter:pick-required')).toBe(1);
    expect(
      table.clips.filter((clip) => clip === 'day/village-has-voted')
    ).toHaveLength(1);
  });

  it('refuses votes once the village has spoken', async () => {
    await firstNight();
    await playUntilDayVote(table);
    voteOut(table, table.phone(6));
    table.phone(1).send('day:player-voted', table.phone(4).sid);

    expect(table.phone(1).count('alert:action-error')).toBe(1);
  });

  it('gives a hunter voted out his pick back when he reconnects', async () => {
    await firstNight();
    await playUntilDayVote(table);
    voteOut(table, table.phone(3));
    await table.untilPrompted(table.phone(3), 'hunter:pick-required');

    table.phone(3).drop();
    const { pendingPrompt, self } = table.phone(3).rejoin();

    expect(self).toMatchObject({ isAlive: false });
    expect(pendingPrompt).toMatchObject({ kind: 'HUNTER' });
    expect(
      pendingPrompt?.kind === 'HUNTER' &&
        pendingPrompt.targets.map((target) => target.name)
    ).toEqual(['p0', 'p1', 'p2', 'p4', 'p6']);
  });

  it('asks the hunter again when he aims at someone already dead', async () => {
    await firstNight();
    await playUntilDayVote(table);
    voteOut(table, table.phone(3));
    await table.untilPrompted(table.phone(3), 'hunter:pick-required');
    table.phone(3).send('hunter:killed-player', table.phone(5).sid);

    expect(table.phone(3).count('alert:action-error')).toBe(1);
    expect(table.phone(3).count('hunter:pick-required')).toBe(2);
  });

  it('asks a voter again when their target is already dead', async () => {
    await firstNight();
    await playUntilDayVote(table);
    const prompts = table.phone(1).count('day:voting-phase-start');
    table.phone(1).send('day:player-voted', table.phone(5).sid);
    await vi.advanceTimersByTimeAsync(0);

    expect(table.phone(1).count('alert:action-error')).toBe(1);
    expect(table.phone(1).count('day:voting-phase-start')).toBe(prompts + 1);
  });

  it('keeps the vote closed at dawn after a tie', async () => {
    await firstNight();
    await playUntilDayVote(table);

    for (const [index, seat] of [0, 1, 2, 3, 4, 6].entries()) {
      table
        .phone(seat)
        .send('day:player-voted', table.phone(index % 2 === 0 ? 1 : 0).sid);
    }

    await vi.advanceTimersByTimeAsync(0);
    expect(table.phone(1).count('day:vote-tie')).toBe(1);
    await table.untilPrompted(table.phone(4), 'seer:pick-required');
    table.phone(4).send('seer:picked-player', table.phone(1).sid);
    await table.untilPrompted(table.phone(0), 'werewolf:pick-required');
    table.phone(0).send('werewolf:player-voted', table.phone(1).sid);
    await table.untilPhase('DAY');

    expect(
      table.runtime.segmentsManager.getGameActions().isDayVotingOpen()
    ).toBe(false);
  });

  it('ends the LOVERS phase on their answers when the couple was drawn for a silent Cupid', async () => {
    await table.untilPhase('LOVERS');
    await vi.advanceTimersByTimeAsync(CLIP_MS);

    const lovers = phones.filter((phone) =>
      phone.count('alert:player-is-lover')
    );

    expect(lovers).toHaveLength(2);

    for (const lover of lovers) {
      lover.send('alert:lover-closed-alert');
    }

    await vi.advanceTimersByTimeAsync(CLIP_MS + 500);
    expect(table.phase()).toBe('SEER');
  });

  it('draws a couple as soon as Cupid is gone for good', async () => {
    await table.untilPrompted(table.phone(1), 'cupid:pick-required');
    table.phone(1).drop();
    await vi.advanceTimersByTimeAsync(91_000 + CLIP_MS);

    expect(table.phase()).toBe('LOVERS');
  });

  it('ends the game when the last werewolf is gone for good', async () => {
    await firstNight();
    await playUntilDayVote(table);
    table.phone(0).drop();
    await vi.advanceTimersByTimeAsync(91_000);

    expect(table.phase()).toBe('FINISHED');
    expect(table.phone(1).last('alert:player-won')[0]).toMatchObject({
      winningFaction: 'villagers',
    });
  });

  it('lets a lover die of grief as soon as their partner is gone for good', async () => {
    await firstNight();
    await playUntilDayVote(table);
    // p4 loves p2; p6 wanted p4 out and must now choose again
    table.phone(6).send('day:player-voted', table.phone(4).sid);
    const prompts = table.phone(6).count('day:voting-phase-start');
    table.phone(2).drop();
    await vi.advanceTimersByTimeAsync(91_000 + CLIP_MS);

    expect(table.livingNames()).toEqual(['p0', 'p1', 'p3', 'p6']);
    expect(table.phone(6).count('day:voting-phase-start')).toBe(prompts + 1);
    expect(
      table
        .phone(0)
        .last('day:deaths-announced')[0]
        .map((death) => [death.playerName, death.cause])
    ).toEqual([
      ['p2', 'LEFT_GAME'],
      ['p4', 'PARTNER_SUICIDE'],
    ]);
  });

  it('follows up on someone gone for good while the village has spoken', async () => {
    await firstNight();
    await playUntilDayVote(table);
    table.phone(2).drop();
    await vi.advanceTimersByTimeAsync(88_000);
    // Their grace runs out during the clip that announces p6's fate
    voteOut(table, table.phone(6));
    await vi.advanceTimersByTimeAsync(4 * CLIP_MS);

    // p4 loved p2, and must not play the Seer's next turn
    expect(table.livingNames()).toEqual(['p0', 'p1', 'p3']);
    expect(table.phase()).not.toBe('SEER');
  });

  it('finishes telling a departure before a tied vote ends the day', async () => {
    await firstNight();
    await playUntilDayVote(table);
    table.phone(2).drop();
    // p4's grief is being told when the last votes come in
    await vi.advanceTimersByTimeAsync(91_000);

    for (const [voter, target] of [
      [0, 6],
      [1, 6],
      [3, 1],
      [4, 1],
      [6, 0],
    ] as const) {
      table.phone(voter).send('day:player-voted', table.phone(target).sid);
    }

    await vi.advanceTimersByTimeAsync(3 * CLIP_MS);

    expect(table.livingNames()).toEqual(['p0', 'p1', 'p3', 'p6']);
    expect(table.phase()).not.toBe('DAY');
  });

  describe('the last shot of the hunter', () => {
    const FOREVER_MS = 9 * 60_000;
    const GRACE_MS = 91_000;

    it.each(['day', 'night'] as const)(
      'waits for him as long as he needs, by %s',
      async (time) => {
        const hunter = await askHunter(table, time);
        await vi.advanceTimersByTimeAsync(FOREVER_MS);

        expect(hunter.count('game:phase-timed-out')).toBe(0);
        expect(table.livingNames()).toContain('p6');

        // His phone locks for a while: it still asks him when he is back
        hunter.drop();
        await vi.advanceTimersByTimeAsync(GRACE_MS / 2);
        expect(hunter.rejoin().pendingPrompt?.kind).toBe('HUNTER');

        hunter.send('hunter:killed-player', table.phone(6).sid);
        await vi.advanceTimersByTimeAsync(CLIP_MS);
        expect(table.livingNames()).not.toContain('p6');
      }
    );

    it.each(['day', 'night'] as const)(
      'goes on without it once his phone is gone for good, by %s',
      async (time) => {
        const hunter = await askHunter(table, time);
        const before = table.livingNames().filter((name) => name !== 'p3');
        hunter.drop();
        await vi.advanceTimersByTimeAsync(GRACE_MS + CLIP_MS);

        expect(table.livingNames()).toEqual(before);
        await (time === 'day'
          ? table.untilPhase('SEER')
          : table.untilPrompted(table.phone(0), 'day:voting-phase-start'));
        expect(hunter.rejoin().pendingPrompt).toBeUndefined();
      }
    );

    it('is not waited for when he left while the village was voting him out', async () => {
      await firstNight();
      await playUntilDayVote(table);
      const hunter = table.phone(3);
      hunter.drop();
      // His seat is still kept when the vote ends, and lost in its clips
      await vi.advanceTimersByTimeAsync(GRACE_MS - CLIP_MS - 2000);
      voteOut(table, hunter);
      await table.untilPhase('SEER');

      expect(table.livingNames()).not.toContain('p3');
    });

    it('is told as grief when the village voted his lover out', async () => {
      const [wolf, , , hunter, , victim, lover] = table.phones;
      await playUntilVictim(table, [hunter, lover], victim);
      await playUntilDayVote(table);
      voteOut(table, lover);
      await table.untilPrompted(hunter, 'hunter:pick-required');

      expect(table.clips.slice(-4)).toEqual([
        'day/village-has-voted',
        'day/someone-is-condemned',
        'day/victim-had-a-lover',
        'day/grieving-lover-is-hunter',
      ]);

      hunter.send('hunter:killed-player', wolf.sid);
      await table.untilPhase('FINISHED');
      expect(table.clips.at(-1)).toBe('end/villagers-won');
    });
  });

  it('tells only the werewolves who is not one', async () => {
    table.phone(5).drop();
    table.phone(5).rejoin();

    const told = table.phones.filter(
      (phone) => phone.count('lobby:villagers-list') > 0
    );

    expect(told).toEqual([table.phone(0)]);
  });

  it('tells the next dawn about someone who left at night', async () => {
    await playUntilVictim(
      table,
      [table.phone(2), table.phone(4)],
      table.phone(5)
    );
    table.phone(6).drop();
    await table.untilPrompted(table.phone(0), 'day:voting-phase-start');

    expect(
      table
        .phone(0)
        .last('night:deaths-announced')[0]
        .map((death) => death.playerName)
    ).toEqual(['p6', 'p5']);
  });

  it('announces who died during the day and why, and repeats it on rejoin', async () => {
    await firstNight();
    await playUntilDayVote(table);
    voteOut(table, table.phone(2));
    // p2, voted out
    await table.untilPrompted(table.phone(1), 'day:deaths-announced');
    // p4, who loved them: their name stays a while before the night
    vi.stubEnv('VERDICT_PAUSE_MS', '4000');
    await table.untilPrompted(table.phone(1), 'day:deaths-announced');
    vi.unstubAllEnvs();

    const expected = [
      expect.objectContaining({ playerName: 'p2', cause: 'DAY_VOTE' }),
      expect.objectContaining({ playerName: 'p4', cause: 'PARTNER_SUICIDE' }),
    ];

    expect(table.phone(1).last('day:deaths-announced')[0]).toEqual(expected);
    table.phone(1).drop();
    expect(table.phone(1).rejoin().news?.dayDeaths).toEqual(expected);
  });

  it('does not narrate a quiet night when someone left during it', async () => {
    table.phone(6).drop();
    await firstNight();
    const witch = table.phone(2);
    await table.untilPrompted(witch, 'witch:can-heal');
    // p6's grace runs out while the witch thinks
    await vi.advanceTimersByTimeAsync(50_000);
    witch.send('witch:healed-player');
    await table.untilPrompted(witch, 'witch:pick-poison-player');
    witch.send('witch:skipped-poison');
    await table.untilPrompted(table.phone(0), 'day:voting-phase-start');

    expect(table.phone(0).last('night:deaths-announced')[0]).toMatchObject([
      { playerName: 'p6' },
    ]);
    expect(table.clips).toContain('dawn/someone-died');
    expect(table.clips).not.toContain('dawn/nobody-died');
  });

  it.each(['before', 'after'])(
    'lets a healed victim die of grief when their lover left %s the bite',
    async (moment) => {
      const leaver = table.phone(4);
      const victim = table.phone(6);
      const wolf = table.phone(0);
      const witch = table.phone(2);
      await playUntilWolves(table, [leaver, victim]);
      leaver.drop();
      const graceMs = 91_000;
      const biteAtMs = moment === 'before' ? graceMs : 50_000;
      await vi.advanceTimersByTimeAsync(biteAtMs);
      wolf.send('werewolf:player-voted', victim.sid);
      await table.untilPrompted(witch, 'witch:can-heal');
      await vi.advanceTimersByTimeAsync(graceMs - biteAtMs);
      witch.send('witch:healed-player');
      await table.untilPrompted(witch, 'witch:pick-poison-player');
      witch.send('witch:skipped-poison');
      await table.untilPrompted(wolf, 'day:voting-phase-start');

      expect(table.livingNames()).not.toContain('p6');
      expect(wolf.last('night:deaths-announced')[0]).toMatchObject([
        { playerName: 'p4' },
        { playerName: 'p6' },
      ]);
      expect(victim.last('night:deaths-announced')[0]).toMatchObject([
        { playerName: 'p4' },
        { playerName: 'p6', cause: 'PARTNER_SUICIDE' },
      ]);
    }
  );

  it('says so when nobody died, so phones forget the previous dawn', async () => {
    await firstNight();
    const witch = table.phone(2);
    await table.untilPrompted(witch, 'witch:can-heal');
    witch.send('witch:healed-player');
    await table.untilPrompted(witch, 'witch:pick-poison-player');
    witch.send('witch:skipped-poison');
    await table.untilPrompted(table.phone(0), 'day:voting-phase-start');

    expect(table.phone(0).last('night:deaths-announced')[0]).toEqual([]);
    expect(table.clips).toContain('dawn/nobody-died');
  });

  it('counts one pick per turn, however often the player taps', async () => {
    const wolf = table.phone(0);
    const cupid = table.phone(1);
    const seer = table.phone(4);
    const first = table.phone(5);
    const second = table.phone(6);
    await table.untilPrompted(cupid, 'cupid:pick-required');
    cupid.send('cupid:lovers-pick', [first.sid, second.sid]);
    cupid.send('cupid:lovers-pick', [wolf.sid, seer.sid]);
    expect(
      table.runtime.game.getLovers().map((lover) => lover.getName())
    ).toEqual(['p5', 'p6']);

    await table.untilPrompted(seer, 'seer:pick-required');
    seer.send('seer:picked-player', wolf.sid);
    seer.send('seer:picked-player', cupid.sid);
    expect(seer.count('seer:vision-result')).toBe(1);

    await table.untilPrompted(wolf, 'werewolf:pick-required');
    wolf.send('werewolf:player-voted', first.sid);
    wolf.send('werewolf:player-voted', cupid.sid);
    expect(table.runtime.game.getDeathQueue()).toHaveLength(1);
  });

  it('ignores a malformed Cupid pick and asks again', async () => {
    const cupid = table.phone(1);
    await table.untilPrompted(cupid, 'cupid:pick-required');
    cupid.send('cupid:lovers-pick', null);
    cupid.send('cupid:lovers-pick', [1, 2]);

    expect(cupid.count('alert:action-error')).toBe(2);
    expect(cupid.count('cupid:pick-required')).toBe(3);
  });

  it('prompts nobody who reconnects before the narrator called their role', async () => {
    const cupid = table.phone(1);
    await vi.advanceTimersByTimeAsync(1000);
    cupid.drop();

    expect(cupid.rejoin().pendingPrompt).toBeUndefined();
    await table.untilPrompted(cupid, 'cupid:pick-required');
  });

  it('puts the village to sleep before each night', async () => {
    await firstNight();
    await playUntilDayVote(table);
    voteOut(table, table.phone(6));
    await table.untilPrompted(table.phone(4), 'seer:pick-required');

    expect(table.clips.slice(0, 2)).toEqual([
      'night/village-falls-asleep',
      'cupid/wakes-up',
    ]);
    expect(table.clips.slice(-5)).toEqual([
      'day/village-has-voted',
      'day/someone-is-condemned',
      'reveal/villager',
      'night/village-falls-asleep-short',
      'seer/wakes-up-short',
    ]);
  });
});

describe('the narration', () => {
  it('finishes the lovers clip before it moves on, however fast they tap', async () => {
    // As long as the real recording, and the lovers tap within it
    const table = seatTable(ROLES, 13_000);
    await playUntilWolves(table, [table.phone(2), table.phone(4)]);

    expect(table.overlaps).toEqual([]);
    expect(table.clips).toEqual([
      'night/village-falls-asleep',
      'cupid/wakes-up',
      'cupid/falls-asleep',
      'lovers/wake-up',
      'lovers/fall-asleep',
      'seer/wakes-up',
      'seer/falls-asleep',
      'werewolves/wake-up',
    ]);
  });

  it('is brief from the second night on, until a new game', async () => {
    const table = seatTable(ROLES);
    const [wolf, , witch, , seer, victim, bystander] = table.phones;
    await playUntilVictim(table, [witch, seer], victim);
    await table.untilPrompted(witch, 'witch:can-heal');
    witch.send('witch:healed-player');
    await table.untilPrompted(witch, 'witch:pick-poison-player');
    witch.send('witch:skipped-poison');
    await table.untilPrompted(wolf, 'day:voting-phase-start');

    expect(table.clips).toContain('witch/has-a-potion-left');
    expect(table.clips.at(-1)).toBe('day/vote-begins');

    voteOut(table, bystander);
    await table.untilPrompted(seer, 'seer:pick-required');
    const secondNight = table.clips.indexOf('night/village-falls-asleep-short');
    seer.send('seer:picked-player', wolf.sid);
    await table.untilPrompted(wolf, 'werewolf:pick-required');
    wolf.send('werewolf:player-voted', victim.sid);
    await table.untilPrompted(witch, 'witch:pick-poison-player');
    witch.send('witch:skipped-poison');
    await table.untilPrompted(wolf, 'day:voting-phase-start');

    // The healing potion is gone: the witch wakes up for the poison alone
    expect(table.clips.slice(secondNight)).toEqual([
      'night/village-falls-asleep-short',
      'seer/wakes-up-short',
      'seer/falls-asleep-short',
      'werewolves/wake-up-short',
      'werewolves/fall-asleep-short',
      'witch/wakes-up-with-a-potion-left',
      'witch/falls-asleep',
      'dawn/village-wakes-up',
      'dawn/someone-died',
      'reveal/villager',
      'day/debate-begins-short',
      'day/vote-begins',
    ]);

    table.runtime.reset();

    for (const phone of table.phones) {
      phone.send('player:join', phone.name);
    }

    table.phone(0).send('lobby:start-game');
    await table.untilPrompted(table.phone(1), 'cupid:pick-required');

    expect(table.clips.slice(-2)).toEqual([
      'night/village-falls-asleep',
      'cupid/wakes-up',
    ]);
  });

  it('finishes the victory clip before the next game begins', async () => {
    const table = seatTable(ROLES);
    await playUntilVictim(
      table,
      [table.phone(2), table.phone(4)],
      table.phone(5)
    );
    await playUntilDayVote(table);
    voteOut(table, table.phone(0));
    await table.untilPhase('FINISHED');
    table.runtime.reset();

    for (const phone of table.phones) {
      phone.send('player:join', phone.name);
    }

    table.phone(0).send('lobby:start-game');
    await table.untilPrompted(table.phone(1), 'cupid:pick-required');

    expect(table.overlaps).toEqual([]);
    expect(table.clips.slice(-3)).toEqual([
      'end/villagers-won',
      'night/village-falls-asleep',
      'cupid/wakes-up',
    ]);
  });

  it('does not open the debate when the night decided the game', async () => {
    const table = seatTable(['WEREWOLF', 'CUPID', 'WITCH', 'HUNTER']);
    const wolf = table.phone(0);
    const cupid = table.phone(1);
    const witch = table.phone(2);
    const hunter = table.phone(3);
    await table.untilPrompted(cupid, 'cupid:pick-required');
    cupid.send('cupid:lovers-pick', [witch.sid, hunter.sid]);
    await table.untilPrompted(witch, 'alert:player-is-lover');
    witch.send('alert:lover-closed-alert');
    hunter.send('alert:lover-closed-alert');
    await table.untilPrompted(wolf, 'werewolf:pick-required');
    wolf.send('werewolf:player-voted', cupid.sid);
    await table.untilPrompted(witch, 'witch:can-heal');
    witch.send('witch:skipped-heal');
    await table.untilPrompted(witch, 'witch:pick-poison-player');
    witch.send('witch:poisoned-player', wolf.sid);
    await table.untilPhase('FINISHED');

    expect(table.clips.slice(-4)).toEqual([
      'dawn/village-wakes-up',
      'dawn/two-died',
      'reveal/several',
      'end/villagers-won',
    ]);
  });
});

describe('a werewolf in love with a villager', () => {
  it('wins with them, and nobody else does', async () => {
    const table = seatTable(['WEREWOLF', 'CUPID', 'WITCH', 'HUNTER']);
    const wolf = table.phone(0);
    const cupid = table.phone(1);
    const witch = table.phone(2);
    const hunter = table.phone(3);
    await table.untilPrompted(cupid, 'cupid:pick-required');
    cupid.send('cupid:lovers-pick', [wolf.sid, witch.sid]);
    await table.untilPrompted(wolf, 'alert:player-is-lover');
    wolf.send('alert:lover-closed-alert');
    witch.send('alert:lover-closed-alert');
    await table.untilPrompted(wolf, 'werewolf:pick-required');
    wolf.send('werewolf:player-voted', cupid.sid);
    await table.untilPrompted(witch, 'witch:can-heal');
    witch.send('witch:skipped-heal');
    await table.untilPrompted(witch, 'witch:pick-poison-player');
    witch.send('witch:poisoned-player', hunter.sid);
    await table.untilPrompted(hunter, 'hunter:pick-required');
    // He leaves without a shot
    hunter.drop();
    await table.untilPhase('FINISHED');

    expect(table.clips.at(-1)).toBe('end/lovers-won');
    expect(wolf.last('alert:player-won')[0].winningFaction).toBe('lovers');
    expect(witch.count('alert:player-won')).toBe(1);
    expect(cupid.count('alert:player-lost')).toBe(1);
    expect(hunter.rejoin().didWin).toBe(false);

    witch.drop();
    expect(witch.rejoin().didWin).toBe(true);
  });

  it('loses with them, even when the camp they left wins', async () => {
    const table = seatTable(ROLES);
    const wolf = table.phone(0);
    const lover = table.phone(6);
    await playUntilVictim(table, [wolf, lover], table.phone(5));
    await playUntilDayVote(table);
    voteOut(table, wolf);
    await table.untilPhase('FINISHED');

    expect(table.phone(1).last('alert:player-won')[0].winningFaction).toBe(
      'villagers'
    );
    expect(wolf.count('alert:player-lost')).toBe(1);
    expect(lover.count('alert:player-lost')).toBe(1);

    lover.drop();
    expect(lover.rejoin().didWin).toBe(false);
  });
});

/** The hunter, asked for his target: voted out, or devoured. */
async function askHunter(table: Table, time: 'day' | 'night') {
  const hunter = table.phone(3);
  const lovers = [table.phone(2), table.phone(4)] as const;
  await playUntilVictim(
    table,
    lovers,
    time === 'day' ? table.phone(5) : hunter
  );

  if (time === 'day') {
    await playUntilDayVote(table);
    voteOut(table, hunter);
  } else {
    const witch = table.phone(2);
    await table.untilPrompted(witch, 'witch:can-heal');
    witch.send('witch:skipped-heal');
    await table.untilPrompted(witch, 'witch:pick-poison-player');
    witch.send('witch:skipped-poison');
  }

  await table.untilPrompted(hunter, 'hunter:pick-required');

  return hunter;
}

/** Four seats in the lobby, of which the last phone has not joined yet. */
function almostFull() {
  const table = seatTable(['WEREWOLF', 'CUPID', 'WITCH', 'HUNTER']);
  // The table started its game: play again, minus one
  table.runtime.reset();

  for (const phone of table.phones.slice(0, 3)) {
    phone.send('player:join', phone.name);
  }

  return table;
}

describe('the lobby', () => {
  it('keeps the seat and the host of a phone that locks to share the code', () => {
    const table = almostFull();
    const host = table.phone(0);
    const guest = table.phone(1);
    host.drop();
    expect(guest.last('lobby:players-list')[0][0]).toEqual({
      name: 'p0',
      socketId: expect.any(String),
      isDisconnected: true,
    });
    // Someone must be able to start meanwhile
    expect(guest.last('lobby:players-list')[1]).toBe(guest.sid);

    expect(host.rejoin().phase).toBe('LOBBY');
    expect(guest.last('lobby:players-list')[1]).toBe(host.sid);
  });

  it('waits for a locked phone before dealing the roles', () => {
    const table = almostFull();
    table.phone(1).drop();
    table.phone(3).send('player:join', 'p3');
    table.phone(0).send('lobby:start-game');
    expect(table.phase()).toBe('LOBBY');
    expect(table.phone(0).last('alert:action-error')).toEqual([
      'A player is reconnecting',
    ]);

    table.phone(1).rejoin();
    table.phone(0).send('lobby:start-game');
    expect(table.phase()).toBe('CUPID');
    expect(table.phone(1).last('player:role-assigned')).toEqual(['CUPID']);
  });

  it('gives the seat back to someone who lost their token', () => {
    const table = almostFull();
    const phone = table.phone(1);
    phone.drop();
    phone.connect();
    phone.send('player:join', 'P1 ');

    expect(phone.last('game:snapshot')[0].self.name).toBe('p1');
    expect(phone.count('lobby:join-rejected')).toBe(0);
  });

  it('frees the seat at once when a player leaves on purpose', () => {
    const table = almostFull();
    table.phone(1).send('lobby:leave');

    expect(table.livingNames()).toEqual(['p0', 'p2']);
  });

  it('starts over for newcomers when everyone left a finished game', async () => {
    const table = seatTable(['WEREWOLF', 'CUPID', 'WITCH', 'HUNTER']);
    await table.untilPrompted(table.phone(1), 'cupid:pick-required');

    for (const phone of table.phones) {
      phone.drop();
    }

    await table.untilPhase('FINISHED');

    const newcomer = table.phone(0);
    newcomer.connect();
    newcomer.send('player:join', 'someone else');
    expect(newcomer.last('lobby:player-data')[0].name).toBe('someone else');
  });
});
