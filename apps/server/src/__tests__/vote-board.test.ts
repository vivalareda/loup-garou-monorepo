import type { Role } from '@repo/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLIP_MS, seatTable, type Table } from './helpers/table';

const ROLES: Role[] = [
  'WEREWOLF',
  'CUPID',
  'WITCH',
  'HUNTER',
  'SEER',
  'VILLAGER',
  'VILLAGER',
  'VILLAGER',
];

const DEVOURED = 7;
const AFTER_GRACE_MS = 301_000;

let table: Table;

const everyoneVotes = (targetOf: (voter: number) => number) => {
  for (let voter = 0; voter < DEVOURED; voter += 1) {
    vote(voter, targetOf(voter));
  }
};

const vote = (voter: number, target: number) =>
  table.phone(voter).send('day:player-voted', table.phone(target).sid);

/** What the narrator shows: the votes, then who is waited for. */
const shown = () => {
  const board = table.boards.at(-1);

  return board
    ? [
        board.votes.map((cast) => `${cast.voterName}>${cast.targetName}`),
        board.awaitedNames,
      ]
    : board;
};

beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  table = seatTable(ROLES);

  for (const phone of table.phones) {
    phone.sleepsAtOnce = false;
  }

  // The others let their time run out
  await table.untilPrompted(table.phone(0), 'werewolf:pick-required');
  table.phone(0).send('werewolf:player-voted', table.phone(DEVOURED).sid);
  await table.untilPrompted(table.phone(0), 'day:voting-phase-start');
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the vote the narrator shows', () => {
  it('starts empty, and has each vote as soon as it is cast', () => {
    expect(table.boards.filter((board) => board !== null)).toEqual([
      { votes: [], awaitedNames: ['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6'] },
    ]);

    vote(5, 3);
    vote(0, 5);
    expect(shown()).toEqual([
      ['p5>p3', 'p0>p5'],
      ['p1', 'p2', 'p3', 'p4', 'p6'],
    ]);
  });

  it('never reaches a phone', async () => {
    everyoneVotes((voter) => (voter === 5 ? 6 : 5));

    await vi.advanceTimersByTimeAsync(10 * CLIP_MS);

    for (const phone of table.phones) {
      expect(phone.count('narrator:votes')).toBe(0);
    }
  });

  it('stays once the vote is over, until the night', async () => {
    everyoneVotes((voter) => (voter === 5 ? 6 : 5));

    const final = [
      ['p0>p5', 'p1>p5', 'p2>p5', 'p3>p5', 'p4>p5', 'p5>p6', 'p6>p5'],
      [],
    ];

    expect(shown()).toEqual(final);

    // p5 is dead, and the village talks about it
    await vi.advanceTimersByTimeAsync(10 * CLIP_MS);
    expect(table.livingNames()).not.toContain('p5');
    expect(shown()).toEqual(final);

    for (const phone of table.phones) {
      phone.send('day:ready-for-night');
    }

    await vi.advanceTimersByTimeAsync(0);
    expect(shown()).toBeNull();
  });

  it('goes away when the vote ends the game', async () => {
    everyoneVotes((voter) => (voter === 0 ? 5 : 0));

    expect(shown()).not.toBeNull();
    await vi.advanceTimersByTimeAsync(10 * CLIP_MS);
    expect(table.runtime.segmentsManager.hasFinished()).toBe(true);
    expect(shown()).toBeNull();
  });

  it('does not wait for a player who is away, until they are back', () => {
    vote(5, 3);
    table.phone(6).drop();
    expect(shown()?.[1]).not.toContain('p6');

    table.phone(6).rejoin();
    expect(shown()?.[1]).toContain('p6');

    // Nor does a vote get lost with the connection it came from or is against
    table.phone(5).drop();
    table.phone(5).rejoin();
    table.phone(3).drop();
    table.phone(3).rejoin();
    expect(shown()?.[0]).toEqual(['p5>p3']);
  });

  it('gives back the votes against a player who left for good', async () => {
    vote(5, 6);
    vote(4, 3);
    table.phone(6).drop();
    await vi.advanceTimersByTimeAsync(AFTER_GRACE_MS);

    expect(shown()).toEqual([['p4>p3'], ['p0', 'p1', 'p2', 'p3', 'p5']]);
  });
});
