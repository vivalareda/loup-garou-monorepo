import type {
  GamePhase,
  LobbySettings,
  PlayerGameSnapshot,
  Role,
  ServerToClientEvents,
  VoteBoard,
} from '@repo/types';
import { vi } from 'vitest';
import { Game } from '@/core/game';
import { GameRecord } from '@/core/game-record';
import { Player } from '@/core/player';
import { createGameRuntime } from '@/game-runtime';
import { fakeSocket, type FakeSocket, newHost } from './fake-socket';

type ServerEvent = keyof ServerToClientEvents;

/** How long every narration clip lasts at the table. */
export const CLIP_MS = 5000;

/** One phone at the table: its current connection and all it was sent. */
export class Phone {
  readonly name: string;
  private readonly host: ReturnType<typeof newHost>;
  private connection: FakeSocket | undefined;
  /** Socket ID of the current connection. */
  sid = '';
  /** Every event received, across reconnects. */
  readonly received: { event: ServerEvent; args: unknown[] }[] = [];
  /** Says they are ready for the night as soon as it waits for them. */
  sleepsAtOnce = true;

  constructor(name: string, host: ReturnType<typeof newHost>) {
    this.name = name;
    this.host = host;
    this.connect();
  }

  connect() {
    const connection = fakeSocket();
    connection.frames.push = (...frames) => {
      if (this.sleepsAtOnce && frames.some((frame) => this.isAwaited(frame))) {
        void Promise.resolve().then(() => this.send('day:ready-for-night'));
      }

      return this.received.push(...frames);
    };

    this.connection = connection;
    this.sid = this.host.accept(connection.socket).id;
  }

  private isAwaited({ event, args }: { event: ServerEvent; args: unknown[] }) {
    const [names] = args;

    return (
      event === 'day:night-waits-for' &&
      Array.isArray(names) &&
      names.includes(this.name)
    );
  }

  get isOnline() {
    return this.connection !== undefined;
  }

  drop() {
    const { connection } = this;
    this.connection = undefined;
    connection?.drop();
  }

  send(event: string, ...args: unknown[]) {
    this.connection?.send(event, ...args);
  }

  count(event: ServerEvent) {
    return this.received.filter((frame) => frame.event === event).length;
  }

  /** Arguments of the latest `event`, which must have been received. */
  last<E extends ServerEvent>(event: E) {
    const frame = this.received.filter((sent) => sent.event === event).at(-1);

    if (!frame) {
      throw new Error(`${this.name} never received ${event}`);
    }

    // SAFETY: the host encoded these args as the event's own parameters
    return frame.args as Parameters<ServerToClientEvents[E]>;
  }

  /** The seat's token, as saved by the app when it joined. */
  get token() {
    return this.last('lobby:player-data')[0].sessionToken;
  }

  /** The phone comes back on a new connection, as the app does it. */
  rejoin(): PlayerGameSnapshot {
    this.connect();
    this.send('player:rejoin', this.token);

    return this.last('game:snapshot')[0];
  }
}

/** Where a drawn player stands in the order captains are drawn in. */
const seatRank = <T>(captainNames: readonly string[], drawn: T) =>
  drawn instanceof Player ? captainNames.indexOf(drawn.getName()) : 0;

/** Plays on until `check` holds, for at most ten minutes of game. */
async function playUntil(what: string, check: () => boolean) {
  for (let waited = 0; waited < 10 * 60_000 && !check(); waited += 500) {
    await vi.advanceTimersByTimeAsync(500);
  }

  if (!check()) {
    throw new Error(`Never happened: ${what}`);
  }
}

type Seating = {
  /** The seats that may be drawn as captain, in that order: the others'
   * apps don't know about captains. */
  captains?: readonly number[];
  /** What the creator chose; unless it says otherwise, a 2-minute debate, so
   * that the vote opens without a tap. */
  settings?: LobbySettings;
  /** Keeps the record of the game. */
  record?: GameRecord;
};

const SHORT_DEBATE: LobbySettings = {
  expectedPlayers: null,
  werewolfCount: null,
  debateSeconds: 120,
};

/**
 * A full game around fake phones, on fake timers: `roles[i]` is dealt to
 * the i-th player and every clip takes `CLIP_MS`, so tests can act while
 * the narrator talks.
 */
export function seatTable(
  roles: readonly Role[],
  clipMs = CLIP_MS,
  { captains = [], settings: chosen, record = new GameRecord() }: Seating = {}
) {
  const settings = { ...SHORT_DEBATE, ...chosen };
  const captainNames = captains.map((seat) => `p${seat}`);

  vi.spyOn(Game.prototype, 'pickRandom').mockImplementation((items) =>
    items
      .toSorted(
        (left, right) =>
          seatRank(captainNames, left) - seatRank(captainNames, right)
      )
      .at(0)
  );

  vi.spyOn(Game.prototype, 'shuffleArray').mockImplementation(
    // assignRoles deals from the end of the list
    () => roles.toReversed()
  );

  const host = newHost(record);
  const clips: string[] = [];
  /** Clips that started while another one was still being heard. */
  const overlaps: string[] = [];
  /** Every vote board the narrator was given to show. */
  const boards: (VoteBoard | null)[] = [];
  let playing: string | undefined;

  const runtime = createGameRuntime({
    host,
    adminEvents: false,
    record,
    narrator: {
      play: (clip) => {
        clips.push(clip);

        if (playing !== undefined) {
          overlaps.push(`${clip} over ${playing}`);
        }

        playing = clip;

        return new Promise((resolve) =>
          setTimeout(() => {
            playing = undefined;
            resolve();
          }, clipMs)
        );
      },
      showVotes: (board) => boards.push(board),
    },
  });

  const phones = roles.map((_, index) => new Phone(`p${index}`, host));

  for (const phone of phones) {
    if (captainNames.includes(phone.name)) {
      phone.send('player:join', phone.name, settings, { canBeCaptain: true });
    } else {
      phone.send('player:join', phone.name, settings);
    }
  }

  phones[0]?.send('lobby:start-game');

  /** The phone of the `seat`-th player, who holds `roles[seat]`. */
  const phone = (seat: number) => {
    const seated = phones[seat];

    if (!seated) {
      throw new Error(`Nobody sits at ${seat}`);
    }

    return seated;
  };

  const phase = () => runtime.segmentsManager.getCurrentSegmentType();

  return {
    host,
    runtime,
    clips,
    overlaps,
    boards,
    phones,
    phone,
    phase,
    untilPhase: (wanted: GamePhase) =>
      playUntil(`phase ${wanted}`, () => phase() === wanted),
    untilPrompted: (player: Phone, event: ServerEvent) => {
      const before = player.count(event);

      return playUntil(
        `${player.name} gets ${event}`,
        () => player.count(event) > before
      );
    },
    /** One more connection that never joins, as a dashboard's. */
    watch: () => new Phone('watcher', host),
    livingNames: () =>
      runtime.game.getAlivePlayers().map((player) => player.getName()),
  };
}

export type Table = ReturnType<typeof seatTable>;
