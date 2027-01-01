import { Schema } from 'effect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DashboardNarrator } from '@/server/dashboard-narrator';
import { RecordingIO } from '@/simulation/recording-io';

/** Whether `promise` has settled once pending microtasks have run. */
const hasSettled = async (promise: Promise<void>) => {
  let settled = false;
  promise.then(() => {
    settled = true;
  });
  await vi.advanceTimersByTimeAsync(0);

  return settled;
};

const decodeClipId = Schema.decodeUnknownSync(Schema.String);

describe('DashboardNarrator', () => {
  let io: RecordingIO;
  let narrator: DashboardNarrator;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'log').mockReturnValue();
    vi.spyOn(console, 'warn').mockReturnValue();
    io = new RecordingIO();
    narrator = new DashboardNarrator(io, 1000);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** The id of the clip last sent to the narrator tab (throws if none). */
  const lastClipId = () =>
    decodeClipId(io.eventsOf('narrator:play').at(-1)?.args[0]);

  it('skips clips when no narrator is registered', async () => {
    await narrator.play('night/village-falls-asleep');
    expect(io.emitted('narrator:play')).toBe(false);
  });

  it('sends the cards to show, and whose they were, along with the clip', () => {
    narrator.attach('dash');
    void narrator.play('reveal/several', [
      { role: 'SEER', name: 'Ada' },
      { role: 'WITCH', name: 'Bob' },
    ]);

    expect(io.eventsOf('narrator:play')[0]?.args).toEqual([
      expect.any(String),
      'reveal/several',
      ['SEER', 'WITCH'],
      ['Ada', 'Bob'],
    ]);
  });

  it('shows the vote, also to a narrator who registers meanwhile', () => {
    const board = {
      votes: [{ voterName: 'Ada', targetName: 'Bob' }],
      awaitedNames: ['Bob'],
    };

    narrator.showVotes(board);
    expect(io.emits).toEqual([]);

    narrator.attach('tv');
    expect(io.emits).toEqual([
      { scope: 'tv', event: 'narrator:votes', args: [board] },
    ]);

    // It may come back to a vote that is over
    narrator.detach('tv');
    narrator.showVotes(null);
    narrator.attach('tv-again');
    expect(io.emits.at(-1)).toEqual({
      scope: 'tv-again',
      event: 'narrator:votes',
      args: [null],
    });
  });

  it('sends the clip only to the narrator and waits for done', async () => {
    narrator.attach('dash');
    const playing = narrator.play('werewolves/wake-up');

    expect(io.eventsOf('narrator:play')).toEqual([
      {
        scope: 'dash',
        event: 'narrator:play',
        args: [expect.any(String), 'werewolves/wake-up'],
      },
    ]);
    expect(await hasSettled(playing)).toBe(false);

    narrator.complete('dash', lastClipId());
    expect(await hasSettled(playing)).toBe(true);
  });

  it('ignores a done for an unknown clip', async () => {
    narrator.attach('dash');
    const playing = narrator.play('night/village-falls-asleep');

    narrator.complete('dash', `${lastClipId()}-unknown`);
    expect(await hasSettled(playing)).toBe(false);

    narrator.complete('dash', lastClipId());
    expect(await hasSettled(playing)).toBe(true);
  });

  it('moves on when the narrator never answers', async () => {
    narrator.attach('dash');
    const playing = narrator.play('night/village-falls-asleep');
    await vi.advanceTimersByTimeAsync(1000);
    await expect(playing).resolves.toBeUndefined();
  });

  it('releases clips in flight when the narrator disconnects', async () => {
    narrator.attach('dash');
    const playing = narrator.play('night/village-falls-asleep');

    narrator.detach('someone-else');
    expect(await hasSettled(playing)).toBe(false);

    narrator.detach('dash');
    expect(await hasSettled(playing)).toBe(true);

    await narrator.play('witch/falls-asleep');
    expect(io.eventsOf('narrator:play')).toHaveLength(1);
  });

  it('ignores a done from a socket the clip was not sent to', async () => {
    narrator.attach('dash');
    const playing = narrator.play('night/village-falls-asleep');

    narrator.complete('player', lastClipId());
    expect(await hasSettled(playing)).toBe(false);

    narrator.complete('dash', lastClipId());
    expect(await hasSettled(playing)).toBe(true);
  });

  it("releases a replaced narrator's clips when it leaves", async () => {
    narrator.attach('old-tab');
    const playing = narrator.play('night/village-falls-asleep');

    // The tab reconnects under a new socket id before the old one drops
    narrator.attach('new-tab');
    expect(await hasSettled(playing)).toBe(false);

    narrator.detach('old-tab');
    expect(await hasSettled(playing)).toBe(true);

    const next = narrator.play('witch/falls-asleep');
    expect(io.eventsOf('narrator:play').at(-1)?.scope).toBe('new-tab');
    narrator.complete('new-tab', lastClipId());
    await next;
  });
});
