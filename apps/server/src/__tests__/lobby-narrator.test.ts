import type { LobbySettings } from '@repo/types';
import { beforeEach, describe, expect, it } from 'vitest';
import { createGameRuntime, type GameRuntime } from '@/game-runtime';
import { silentNarrator } from '@/segments/narrator';
import { DashboardNarrator } from '@/server/dashboard-narrator';
import { newHost } from './helpers/fake-socket';
import { Phone } from './helpers/table';

const FOUR: LobbySettings = { expectedPlayers: 4, werewolfCount: null };

/** Whether the phone was last told there is a narrator. */
const toldOfNarrator = (phone: Phone | undefined) =>
  phone?.last('lobby:players-list')[3];

describe('a lobby narrated by a dashboard or a TV', () => {
  let host: ReturnType<typeof newHost>;
  let runtime: GameRuntime;

  beforeEach(() => {
    host = newHost();
    runtime = createGameRuntime({
      host,
      narrator: new DashboardNarrator(host),
      adminEvents: false,
    });
  });

  const hasStarted = () => runtime.segmentsManager.hasStarted();

  const join = (count: number, settings?: LobbySettings) =>
    Array.from({ length: count }, (_, index) => {
      const phone = new Phone(`p${index}`, host);
      phone.send('player:join', phone.name, settings);

      return phone;
    });

  const openTv = () => {
    const tv = new Phone('tv', host);
    tv.send('narrator:register');

    return tv;
  };

  it('tells the lobby when the narrator comes and goes', () => {
    const [phone] = join(2);
    phone?.send('lobby:get-players-list');
    expect(toldOfNarrator(phone)).toBe(false);

    const tv = openTv();
    expect(toldOfNarrator(phone)).toBe(true);

    tv.drop();
    expect(toldOfNarrator(phone)).toBe(false);
  });

  it('keeps its narrator when the connection it replaced drops', () => {
    const [phone] = join(1);
    const stale = openTv();
    openTv();
    stale.drop();
    phone?.send('lobby:get-players-list');
    expect(toldOfNarrator(phone)).toBe(true);
  });

  it('holds a complete lobby until a narrator registers, then narrates', () => {
    join(4, FOUR);
    expect(hasStarted()).toBe(false);

    const tv = openTv();
    expect(hasStarted()).toBe(true);
    expect(tv.count('narrator:play')).toBe(1);
  });

  it('starts with the last player when the narrator was there first', () => {
    openTv();
    join(3, FOUR);
    expect(hasStarted()).toBe(false);

    const last = new Phone('last', host);
    last.send('player:join', 'last');
    expect(hasStarted()).toBe(true);
  });

  it('holds the start again when the narrator left before the last player', () => {
    const tv = openTv();
    join(3, FOUR);
    tv.drop();

    const last = new Phone('last', host);
    last.send('player:join', 'last');
    expect(hasStarted()).toBe(false);

    openTv();
    expect(hasStarted()).toBe(true);
  });

  it('does not start on a narrator while a player is away', () => {
    const [, away] = join(4, FOUR);
    away?.drop();
    openTv();
    expect(hasStarted()).toBe(false);

    away?.rejoin();
    expect(hasStarted()).toBe(true);
  });

  it('never starts a lobby without a number of players by itself', () => {
    join(4);
    openTv();
    expect(hasStarted()).toBe(false);
  });

  it.each([
    [[]],
    [[null]],
    [['yes']],
    [[{}]],
    [[{ withoutNarrator: false }]],
    [[{ withoutNarrator: 'true' }]],
  ])('refuses the host who starts unnarrated with %j', (args) => {
    const [phone] = join(4);
    phone?.send('lobby:start-game', ...args);
    expect(hasStarted()).toBe(false);
    expect(phone?.last('alert:action-error')).toEqual([
      'No narrator connected',
    ]);
  });

  it('lets the host ask to start without a narrator, and only the host', () => {
    const [phone, guest] = join(4, { ...FOUR, expectedPlayers: 8 });
    guest?.send('lobby:start-game', { withoutNarrator: true });
    expect(hasStarted()).toBe(false);

    phone?.send('lobby:start-game', { withoutNarrator: true });
    expect(hasStarted()).toBe(true);
  });

  it('still needs enough players without a narrator', () => {
    const [phone] = join(3);
    phone?.send('lobby:start-game', { withoutNarrator: true });
    expect(hasStarted()).toBe(false);
    expect(phone?.last('alert:action-error')).toEqual(['Not enough players']);
  });

  it('starts with a plain request, as older apps send, once narrated', () => {
    const [phone] = join(4);
    openTv();
    phone?.send('lobby:start-game');
    expect(hasStarted()).toBe(true);
  });

  it('keeps the narrator through a restart, but not one who left', () => {
    const tv = openTv();
    join(4)[0]?.send('lobby:start-game');
    runtime.reset();

    const [phone] = join(4);
    phone?.send('lobby:get-players-list');
    expect(toldOfNarrator(phone)).toBe(true);
    phone?.send('lobby:start-game');
    expect(hasStarted()).toBe(true);

    // Mid-game the lobby has nobody to tell, but the next one must know
    tv.drop();
    runtime.reset();
    const [next] = join(4);
    next?.send('lobby:start-game');
    expect(hasStarted()).toBe(false);
  });
});

it('always has a narrator when the server plays the clips itself', () => {
  const host = newHost();

  const runtime = createGameRuntime({
    host,
    narrator: silentNarrator,
    adminEvents: false,
  });

  for (const name of ['A', 'B', 'C', 'D']) {
    new Phone(name, host).send('player:join', name, FOUR);
  }

  expect(runtime.segmentsManager.hasStarted()).toBe(true);
});
