import type { Role } from '@repo/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameRecord } from '@/core/game-record';
import { finishGame } from './helpers/segments';
import { type Phone, seatTable, type Table } from './helpers/table';

const [WOLF, CUPID, WITCH, GUARD, ELDER, SCAPEGOAT, ANN, BOB] = [
  0, 1, 2, 3, 4, 5, 6, 7,
];

const ROLES: Role[] = [
  'WEREWOLF',
  'CUPID',
  'WITCH',
  'GUARD',
  'ELDER',
  'SCAPEGOAT',
  'VILLAGER',
  'VILLAGER',
];

/** A table whose game is recorded: `lines` has them without their time. */
function recordedTable({ captains = [BOB] }: { captains?: number[] } = {}) {
  const lines: string[] = [];

  const record = new GameRecord((line) => {
    lines.push(line.slice(line.indexOf(' ') + 1));
  });

  return { lines, table: seatTable(ROLES, 0, { captains, record }) };
}

type Night = {
  protect: number;
  attack: number;
  heal?: boolean;
  poison?: number;
};

/** The couple is Ann and Bob, on the first night. */
async function playFirstNight(table: Table, night: Night) {
  const cupid = table.phone(CUPID);
  const lovers = [table.phone(ANN), table.phone(BOB)];
  await table.untilPrompted(cupid, 'cupid:pick-required');
  cupid.send(
    'cupid:lovers-pick',
    lovers.map((lover) => lover.sid)
  );
  await table.untilPrompted(lovers[1], 'alert:player-is-lover');

  for (const lover of lovers) {
    lover.send('alert:lover-closed-alert');
  }

  await playNight(table, night);
}

async function playNight(table: Table, { protect, attack, ...night }: Night) {
  const [wolf, witch, guard] = [WOLF, WITCH, GUARD].map(table.phone);
  await table.untilPrompted(guard, 'guard:pick-required');
  guard.send('guard:picked-player', table.phone(protect).sid);
  await table.untilPrompted(wolf, 'werewolf:pick-required');
  wolf.send('werewolf:player-voted', table.phone(attack).sid);

  if (protect !== attack) {
    await table.untilPrompted(witch, 'witch:can-heal');
    witch.send(night.heal ? 'witch:healed-player' : 'witch:skipped-heal');
  }

  await table.untilPrompted(witch, 'witch:pick-poison-player');

  if (night.poison === undefined) {
    witch.send('witch:skipped-poison');
  } else {
    witch.send('witch:poisoned-player', table.phone(night.poison).sid);
  }

  await table.untilPrompted(wolf, 'day:voting-phase-start');
}

const living = (table: Table) =>
  table.phones.filter((phone) => table.livingNames().includes(phone.name));

const voteFor = (voter: Phone, target: Phone) =>
  voter.send('day:player-voted', target.sid);

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the record of a game', () => {
  it('says who is who, who loves whom, and who is captain', async () => {
    const { lines, table } = recordedTable();
    await playFirstNight(table, { protect: ANN, attack: ANN });
    expect(lines).toContain(
      '* roles dealt, alive: ["p0 (WEREWOLF)","p1 (CUPID)","p2 (WITCH)","p3 (GUARD)","p4 (ELDER)","p5 (SCAPEGOAT)","p6 (VILLAGER)","p7 (VILLAGER)"]'
    );
    expect(lines).toContain('* lovers: ["p6 (VILLAGER)","p7 (VILLAGER)"]');
    expect(lines).toContain(
      '* captain drawn at random: {"captain":"p7 (VILLAGER)","replaces":null,"because":null}'
    );
    expect(lines).toContain('to p6: alert:player-is-lover ["p7"]');
  });

  it.each([
    [
      'the Salvateur',
      { protect: ANN, attack: ANN },
      '* the attack kills nobody, the Salvateur protects: "p6 (VILLAGER)"',
    ],
    [
      'the witch',
      { protect: BOB, attack: ANN, heal: true },
      '* the attack kills nobody, the witch heals: "p6"',
    ],
    [
      'the spare life of the Ancien',
      { protect: BOB, attack: ELDER },
      '* the attack kills nobody, the Ancien uses their spare life: "p4"',
    ],
  ])('says that %s stopped an attack', async (_, night, line) => {
    const { lines, table } = recordedTable();
    await playFirstNight(table, night);
    expect(lines).toContain(line);
    expect(lines).toContain('* dawn, dead: []');
  });

  it('says what killed whom, and who is left', async () => {
    const { lines, table } = recordedTable();
    await playFirstNight(table, { protect: BOB, attack: ANN, poison: ELDER });
    const dawn = lines.findIndex((line) => line.startsWith('* dawn, dead'));
    expect(lines[dawn]).toContain('{"player":"p6","cause":"WEREWOLVES"}');
    expect(lines[dawn]).toContain('{"player":"p4","cause":"WITCH_POISON"}');
    expect(lines[dawn]).toContain(
      '{"player":"p7","cause":"PARTNER_SUICIDE","loverId":"p6"}'
    );
    expect(lines[dawn + 1]).toBe(
      '* dawn, alive: ["p0 (WEREWOLF)","p1 (CUPID)","p2 (WITCH)","p3 (GUARD)","p5 (SCAPEGOAT)"]'
    );
    expect(lines).toContain(
      '* the villagers lose their powers: {"elder":"p4","cause":"WITCH_POISON"}'
    );
  });

  it('says who voted for whom, changed votes too, and how a tie ended', async () => {
    const { lines, table } = recordedTable();
    await playFirstNight(table, { protect: ANN, attack: ANN });
    const [wolf, cupid, scapegoat] = [WOLF, CUPID, SCAPEGOAT].map(table.phone);
    voteFor(wolf, table.phone(ELDER));

    for (const [seat, voter] of living(table).entries()) {
      voteFor(voter, seat % 2 === 0 ? cupid : wolf);
    }

    await table.untilPrompted(scapegoat, 'scapegoat:pick-required');
    scapegoat.send('scapegoat:picked-voters', [wolf.sid, cupid.sid]);
    await vi.advanceTimersByTimeAsync(5000);

    expect(lines.indexOf('p0 sends day:player-voted ["p4"]')).toBeLessThan(
      lines.indexOf('p0 sends day:player-voted ["p1"]')
    );
    expect(lines).toContain(
      '* day vote closed, voters by target: {"votes":{"p1":["p0","p2","p4","p6"],"p0":["p1","p3","p5","p7"]},"didNotVote":[]}'
    );
    expect(lines).toContain(
      'to everyone: day:scapegoat-pays [["p1","p0"],"p5"]'
    );
    expect(lines).toContain('p5 sends scapegoat:picked-voters [["p0","p1"]]');
    expect(lines).toContain(
      '* dies by day: {"player":"p5 (SCAPEGOAT)","cause":"SCAPEGOAT"}'
    );
  });

  it('shows what was refused, and who dropped and came back', async () => {
    const { lines, table } = recordedTable();
    const ann = table.phone(ANN);
    ann.send('werewolf:player-voted', table.phone(BOB).sid);
    ann.drop();
    ann.rejoin();
    ann.send('lobby:start-game');
    expect(lines.slice(-6)).toEqual([
      'p6 sends werewolf:player-voted ["p7"]',
      'to p6: alert:action-error ["Werewolf vote is not allowed now"]',
      'p6 sends disconnect ',
      '* reconnected: "p6"',
      'p6 sends lobby:start-game []',
      'to p6: alert:action-error ["Game already started"]',
    ]);
    expect(lines.join('\n')).not.toContain(ann.token);
    expect(lines.join('\n')).not.toContain(ann.token?.slice(0, 8));
  });

  it('says who won, and when the next lobby opens', async () => {
    const { lines, table } = recordedTable();
    const { game, segmentsManager } = table.runtime;
    finishGame(segmentsManager, game, 'villagers');
    table.phone(ANN).send('game:restart');
    expect(lines.some((line) => line.startsWith('* GAME OVER'))).toBe(true);
    expect(lines).toContain('* NEW LOBBY, the last game is over or abandoned');
  });

  it('never disturbs a game when it breaks', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const record = new GameRecord(() => {
      throw new Error('disk full');
    });

    const table = seatTable(ROLES, 0, { captains: [BOB], record });
    await playFirstNight(table, { protect: BOB, attack: ANN });
    expect(table.livingNames()).not.toContain('p6');
  });

  it('keeps the notes when a client sends without end', () => {
    const lines: string[] = [];
    const record = new GameRecord((line) => lines.push(line));

    for (let sent = 0; sent < 10_000; sent += 1) {
      record.received('spammer', 'day:player-voted', 'x'.repeat(2000));
    }

    record.note('GAME OVER');
    expect(lines.join('').length).toBeLessThan(5_002_000);
    expect(lines[0]?.length).toBeLessThan(1100);
    expect(lines.at(-1)).toContain('GAME OVER');
  });

  it('names everyone in a long list, without a trace of their IDs', () => {
    const lines: string[] = [];
    const record = new GameRecord((line) => lines.push(line));

    const targets = Array.from({ length: 32 }, (_, seat) => ({
      name: `Player ${seat}`,
      socketId: crypto.randomUUID(),
    }));

    for (const { name, socketId } of targets) {
      record.seat(socketId, name);
    }

    record.sent(null, 'guard:pick-required', JSON.stringify([targets]));
    expect(lines[0]?.slice(lines[0].indexOf('[['))).toBe(
      JSON.stringify([targets.map(({ name }) => name)])
    );
  });

  it('survives an error that has no text', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const lines: string[] = [];
    const record = new GameRecord((line) => lines.push(line));
    record.failed('voting', Object.create(null));
    record.failed('voting', new Error('no such player'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('* ERROR voting: Error: no such player');
  });
});
