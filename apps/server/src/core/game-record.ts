import type { ClientToServerEvents, ServerToClientEvents } from '@repo/types';

/** What a line may carry, as JSON. */
type Detail =
  | string
  | number
  | boolean
  | null
  | undefined
  | readonly Detail[]
  | { readonly [key: string]: Detail };

/** Client events that say nothing about the game. */
const IGNORED_FROM_CLIENTS: ReadonlySet<string> = new Set<
  keyof ClientToServerEvents
>([
  'lobby:get-players-list',
  'agent:get-state',
  'narrator:done',
  // Its only argument is the player's secret session token
  'player:rejoin',
]);

/** Server events too noisy to keep, or that a note tells better. */
const IGNORED_FROM_SERVER: ReadonlySet<string> = new Set<
  keyof ServerToClientEvents
>([
  'lobby:player-data',
  'lobby:player-died',
  'lobby:players-list',
  'lobby:update-players-list',
  'lobby:villagers-list',
  'game:snapshot',
  'game:countdown',
  'player:role-assigned',
  'captain:badge-changed',
  'werewolf:current-votes',
  'werewolf:voting-complete',
  'night:deaths-announced',
  'day:deaths-announced',
  'alert:player-is-dead',
  'alert:player-won',
  'alert:player-lost',
  'narrator:votes',
]);

/** Socket IDs, and session tokens, which must not be readable in a record. */
const UUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;

/** A `PlayerListItem` once its socket ID is replaced by the player's name. */
const LISTED_PLAYER = /\{"name":("(?:[^"\\]|\\.)*"),"socketId":"[^"]*"\}/g;

/** A client may send anything: longer lines are cut. */
const MAX_LINE_LENGTH = 1000;

/**
 * In characters, far more than an evening of games in one room. Beyond the
 * first, only the notes are kept: a client sending without end can't push them
 * out.
 */
const MAX_EVENTS_LENGTH = 5_000_000;
const MAX_LENGTH = 10_000_000;

/**
 * The record of a room's games: one line of text for everything that players
 * did, were asked or were refused, and a note wherever the game decides
 * something nobody is told (an attack that killed nobody, a captain drawn...).
 * Someone reading it afterwards can explain what happened and why.
 *
 * It holds every secret of the game, so it never goes to a client. Recording
 * must never disturb a game: nothing here throws. Without a `write` (the Node
 * server, tests) nothing is recorded.
 */
export class GameRecord {
  private readonly write: ((line: string) => void) | undefined;
  /** By socket ID. Former IDs stay: a stale one may still turn up. */
  private readonly names = new Map<string, string>();
  /** Of all the lines so far, in characters. */
  private length = 0;

  constructor(write?: (line: string) => void) {
    this.write = write;
  }

  /** `name` now plays from this socket. */
  seat(socketId: string, name: string) {
    // As it reads inside JSON, on a single line
    this.names.set(socketId, JSON.stringify(name).slice(1, -1));
  }

  /** Something the game decided, or that only it knows. */
  note(what: string, detail?: Detail) {
    this.add(MAX_LENGTH, () =>
      detail === undefined
        ? `* ${what}`
        : `* ${what}: ${JSON.stringify(detail)}`
    );
  }

  /** Something broke: also logged, with its stack. */
  failed<Thrown>(what: string, error: Thrown) {
    console.error(`${what}:`, error);
    // Anything may be thrown, even what has no text
    this.add(MAX_LENGTH, () => `* ERROR ${what}: ${String(error)}`);
  }

  /** A client's event, before it is handled. */
  received(socketId: string, event: string, args: string) {
    if (!IGNORED_FROM_CLIENTS.has(event)) {
      this.add(MAX_EVENTS_LENGTH, () => `${socketId} sends ${event} ${args}`);
    }
  }

  /** An event sent to one client, or to all of them. */
  sent(to: string | null, event: string, args: string, isDelivered = true) {
    if (!IGNORED_FROM_SERVER.has(event)) {
      this.add(
        MAX_EVENTS_LENGTH,
        () =>
          `to ${to ?? 'everyone'}: ${event} ${args}${isDelivered ? '' : ' (NOT DELIVERED: disconnected)'}`
      );
    }
  }

  private add(limit: number, describe: () => string) {
    if (!this.write || this.length >= limit) {
      return;
    }

    try {
      // Cut last: IDs are long, and half of one could not be replaced
      const text = describe()
        .replace(UUID, (id) => this.names.get(id) ?? `?${id.slice(0, 8)}`)
        .replace(LISTED_PLAYER, '$1')
        .slice(0, MAX_LINE_LENGTH);

      const line = `${new Date().toISOString()} ${text}`;
      this.length += line.length;
      this.write(line);
    } catch (error) {
      console.error('Could not record a line:', error);
    }
  }
}
