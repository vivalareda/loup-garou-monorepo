import type { Role } from '@repo/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLIP_MS, type Phone, seatTable, type Table } from './helpers/table';

const NIGHTFALL_MS = 4000;
const SLEEP_MS = 3000;
const VERDICT_MS = 4000;

const ROLES: Role[] = [
  'WEREWOLF',
  'CUPID',
  'WITCH',
  'HUNTER',
  'SEER',
  'VILLAGER',
  'VILLAGER',
];

/** The silences are the defaults: unset, unlike in every other test. */
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv('NIGHTFALL_PAUSE_MS', '');
  vi.stubEnv('SLEEP_PAUSE_MS', '');
  vi.stubEnv('VERDICT_PAUSE_MS', '');
  vi.stubEnv('DAY_DISCUSSION_MS', '0');
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** Expects silence after `clip` ends, for `pauseMs`, then `next`. */
async function expectPause(
  table: Table,
  clip: string,
  pauseMs: number,
  next: string
) {
  expect(table.clips.at(-1)).toBe(clip);
  await wait(CLIP_MS + pauseMs - 1);
  expect(table.clips.at(-1)).toBe(clip);
  await wait(1);
  expect(table.clips.at(-1)).toBe(next);
}

describe('the silences of the night', () => {
  let table: Table;
  let wolf: Phone;
  let cupid: Phone;
  let witch: Phone;
  let seer: Phone;

  beforeEach(() => {
    table = seatTable(ROLES);
    wolf = table.phone(0);
    cupid = table.phone(1);
    witch = table.phone(2);
    seer = table.phone(4);
  });

  async function playUntilSeer() {
    await table.untilPrompted(cupid, 'cupid:pick-required');
    cupid.send('cupid:lovers-pick', [witch.sid, seer.sid]);
    await table.untilPrompted(seer, 'alert:player-is-lover');
    witch.send('alert:lover-closed-alert');
    seer.send('alert:lover-closed-alert');
    await table.untilPrompted(seer, 'seer:pick-required');
  }

  async function playUntilWitch() {
    await playUntilSeer();
    seer.send('seer:picked-player', wolf.sid);
    await table.untilPrompted(wolf, 'werewolf:pick-required');
    wolf.send('werewolf:player-voted', table.phone(5).sid);
    await table.untilPrompted(witch, 'witch:can-heal');
  }

  it('lets the village close its eyes before the first role wakes', async () => {
    await expectPause(
      table,
      'night/village-falls-asleep',
      NIGHTFALL_MS,
      'cupid/wakes-up'
    );
    // Told to act once the clip is over, not before
    expect(cupid.count('cupid:pick-required')).toBe(0);
  });

  it('lets a role close their eyes, on the same phase, before the next wakes', async () => {
    await playUntilSeer();
    const phases = wolf.count('game:phase-changed');
    seer.send('seer:picked-player', wolf.sid);
    // The vision comes at once: the clip and the silence are for reading it
    expect(seer.count('seer:vision-result')).toBe(1);

    await wait(CLIP_MS + SLEEP_MS - 1);
    expect(table.clips.at(-1)).toBe('seer/falls-asleep');
    expect(table.phase()).toBe('SEER');
    expect(wolf.count('game:phase-changed')).toBe(phases);

    await wait(1);
    expect(table.clips.at(-1)).toBe('werewolves/wake-up');
    expect(table.phase()).toBe('WEREWOLF');
    expect(wolf.count('werewolf:pick-required')).toBe(0);
  });

  it('leaves the players their whole time to answer', async () => {
    await playUntilSeer();
    expect(seer.last('game:countdown')).toEqual(['SEER', 60_000]);
    expect(table.runtime.segmentsManager.getRemainingDeadlineMs()).toBe(60_000);
  });

  it('does not pause while the witch stays awake, only once she sleeps', async () => {
    await playUntilWitch();
    witch.send('witch:skipped-heal');
    expect(table.clips.at(-1)).toBe('witch/has-a-potion-left');

    await table.untilPrompted(witch, 'witch:pick-poison-player');
    witch.send('witch:skipped-poison');
    await expectPause(
      table,
      'witch/falls-asleep',
      SLEEP_MS,
      'dawn/village-wakes-up'
    );
  });

  it('pauses once at the next nightfall, not for the roles passed over', async () => {
    await playUntilWitch();
    witch.send('witch:skipped-heal');
    await table.untilPrompted(witch, 'witch:pick-poison-player');
    witch.send('witch:skipped-poison');
    await table.untilPrompted(wolf, 'day:voting-phase-start');

    const living = table.livingNames();

    // A tie: nobody dies
    for (const phone of table.phones.filter((p) => living.includes(p.name))) {
      phone.send(
        'day:player-voted',
        [wolf, cupid, witch].includes(phone) ? seer.sid : wolf.sid
      );
    }

    const isNightfall = () =>
      table.clips.at(-1) === 'night/village-falls-asleep-short';

    for (let waited = 0; waited < 60_000 && !isNightfall(); waited += 1) {
      await wait(1);
    }

    // Cupid and the lovers are passed over
    await wait(CLIP_MS + NIGHTFALL_MS - 2);
    expect(isNightfall()).toBe(true);
    await wait(2);
    expect(table.clips.at(-1)).toBe('seer/wakes-up-short');
  });

  async function playUntilCondemned(victim: Phone) {
    await playUntilWitch();
    witch.send('witch:skipped-heal');
    await table.untilPrompted(witch, 'witch:pick-poison-player');
    witch.send('witch:skipped-poison');
    await table.untilPrompted(wolf, 'day:voting-phase-start');
    const living = table.livingNames();

    for (const phone of table.phones.filter((p) => living.includes(p.name))) {
      phone.send('day:player-voted', phone === victim ? wolf.sid : victim.sid);
    }

    const isCondemned = () => table.clips.at(-1) === 'day/someone-is-condemned';

    for (let waited = 0; waited < 60_000 && !isCondemned(); waited += 1) {
      await wait(1);
    }
  }

  it('lets the village name who it voted out before the story goes on', async () => {
    await playUntilCondemned(seer);
    // The phones already show who died
    expect(table.livingNames()).not.toContain(seer.name);
    await expectPause(
      table,
      'day/someone-is-condemned',
      VERDICT_MS,
      'day/victim-had-a-lover'
    );
  });

  it('is cut short by a reset while the village names the dead', async () => {
    await playUntilCondemned(seer);
    await wait(CLIP_MS + 1000);
    const heard = table.clips.length;

    table.runtime.reset();
    await wait(60_000);
    expect(table.phase()).toBe('LOBBY');
    expect(table.clips).toHaveLength(heard);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('is cut short by a reset, and leaves nothing running', async () => {
    await playUntilSeer();
    seer.send('seer:picked-player', wolf.sid);
    await wait(CLIP_MS + 1000);
    const heard = table.clips.length;

    table.runtime.reset();
    await wait(60_000);
    expect(table.phase()).toBe('LOBBY');
    expect(table.clips).toHaveLength(heard);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('moves on once when the role leaves for good during it', async () => {
    vi.stubEnv('DISCONNECT_GRACE_MS', '1000');
    await playUntilSeer();
    seer.send('seer:picked-player', wolf.sid);
    await wait(CLIP_MS);
    // Their grace runs out in the silence
    seer.drop();
    await wait(SLEEP_MS - 1);
    expect(table.phase()).toBe('SEER');
    await wait(1);
    expect(table.phase()).toBe('WEREWOLF');
    expect(table.clips.filter((clip) => clip === 'seer/falls-asleep')).toEqual([
      'seer/falls-asleep',
    ]);
  });

  it('gives a player who comes back during it no stale prompt', async () => {
    await playUntilSeer();
    seer.send('seer:picked-player', wolf.sid);
    await wait(CLIP_MS + 1000);
    seer.drop();
    wolf.drop();
    expect(seer.rejoin().pendingPrompt).toBeUndefined();
    expect(wolf.rejoin().pendingPrompt).toBeUndefined();
  });
});

describe('the time to read a vision', () => {
  const VISION_MS = 10_000;
  let table: Table;
  let wolf: Phone;
  let seer: Phone;

  /** Lets the seer pick, `thinkingMs` after being asked. */
  async function pickAfter(thinkingMs: number) {
    await table.untilPrompted(seer, 'seer:pick-required');
    await wait(thinkingMs);
    seer.send('seer:picked-player', wolf.sid);
    expect(seer.count('seer:vision-result')).toBe(1);
  }

  const isSeerAsleep = () => table.clips.includes('seer/falls-asleep');

  beforeEach(() => {
    vi.stubEnv('SEER_VISION_MS', '');
    table = seatTable(ROLES);
    wolf = table.phone(0);
    seer = table.phone(4);
  });

  it('lasts until the seer closes it', async () => {
    await pickAfter(0);
    await wait(VISION_MS - 1);
    expect(isSeerAsleep()).toBe(false);

    seer.send('seer:closed-vision');
    await wait(0);
    expect(isSeerAsleep()).toBe(true);
    expect(seer.count('alert:action-error')).toBe(0);
  });

  it('runs out by itself, without closing the vision on the phone', async () => {
    await pickAfter(0);
    await wait(VISION_MS - 1);
    expect(isSeerAsleep()).toBe(false);
    await wait(1);
    expect(isSeerAsleep()).toBe(true);
    // That would close it: only Cupid and the lovers timed out before
    expect(seer.last('game:phase-timed-out')).toEqual(['LOVERS']);
  });

  it('is whole even for a seer who picked at the last second', async () => {
    await pickAfter(59_000);
    expect(seer.last('game:countdown')).toEqual(['SEER', VISION_MS]);
    await wait(VISION_MS - 1);
    expect(isSeerAsleep()).toBe(false);
    await wait(1);
    expect(isSeerAsleep()).toBe(true);
  });

  it('is only cut short by the seer, and only during it', async () => {
    await table.untilPrompted(seer, 'seer:pick-required');
    seer.send('seer:closed-vision');
    expect(isSeerAsleep()).toBe(false);
    seer.send('seer:picked-player', wolf.sid);
    wolf.send('seer:closed-vision');
    await wait(0);
    expect(isSeerAsleep()).toBe(false);

    // Closed twice, then once more on the werewolves' turn
    seer.send('seer:closed-vision');
    seer.send('seer:closed-vision');
    await table.untilPrompted(wolf, 'werewolf:pick-required');
    seer.send('seer:closed-vision');
    await wait(CLIP_MS);
    expect(table.phase()).toBe('WEREWOLF');
    expect(table.clips.filter((clip) => clip === 'seer/falls-asleep')).toEqual([
      'seer/falls-asleep',
    ]);
    expect(seer.count('alert:action-error')).toBe(0);
  });

  it('gives no second look, not even after a reconnect', async () => {
    await pickAfter(0);
    seer.drop();
    expect(seer.rejoin().pendingPrompt).toBeUndefined();
    seer.send('seer:picked-player', table.phone(2).sid);
    expect(seer.count('seer:vision-result')).toBe(1);

    // They can still close it from the new connection
    seer.send('seer:closed-vision');
    await wait(0);
    expect(isSeerAsleep()).toBe(true);
  });

  it('is dropped by a reset, and leaves nothing running', async () => {
    await pickAfter(0);
    table.runtime.reset();
    await wait(60_000);
    expect(table.phase()).toBe('LOBBY');
    expect(isSeerAsleep()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});

it.each(['0', '-5', 'soon'])('keeps no silence when set to %s', async (ms) => {
  vi.stubEnv('NIGHTFALL_PAUSE_MS', ms);
  vi.stubEnv('SLEEP_PAUSE_MS', ms);
  const table = seatTable(ROLES);
  const cupid = table.phone(1);
  await wait(CLIP_MS);
  expect(table.clips.at(-1)).toBe('cupid/wakes-up');

  await wait(CLIP_MS);
  cupid.send('cupid:lovers-pick', [table.phone(5).sid, table.phone(6).sid]);
  await wait(CLIP_MS);
  expect(table.clips.at(-1)).toBe('lovers/wake-up');
});
