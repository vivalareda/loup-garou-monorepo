/** Every key of the log, in the order it was written. */
const PREFIX = 'log:';

/**
 * Lines are written together, at most once per interval: rows written count
 * towards the account's daily limit, over which no room could open any more.
 * A crash or a deploy loses at most that much.
 */
const FLUSH_MS = 3000;

/** In characters. A stored value may hold 2 MB, and a character takes up to 3. */
const MAX_PENDING_LENGTH = 500_000;

/** Digits of a timestamp in ms, until the year 2286. */
const TIME_DIGITS = 13;

/**
 * The lines of a room's `GameRecord`, in its Durable Object's storage. They
 * outlive the game, a deploy and the room itself (see `GameRoom.alarm`).
 */
export class RoomLog {
  private readonly storage: DurableObjectStorage;
  private pending: string[] = [];
  private pendingLength = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastKeyAt = 0;

  constructor(storage: DurableObjectStorage) {
    this.storage = storage;
  }

  write(line: string) {
    this.pending.push(line);
    this.pendingLength += line.length;

    if (this.pendingLength >= MAX_PENDING_LENGTH) {
      this.flush();

      return;
    }

    this.timer ??= setTimeout(() => this.flush(), FLUSH_MS);
  }

  /** Stores what is pending. A failure loses those lines, never the game. */
  flush() {
    clearTimeout(this.timer);
    this.timer = undefined;

    if (this.pending.length === 0) {
      return;
    }

    const text = this.pending.join('\n');
    this.pending = [];
    this.pendingLength = 0;
    // Never twice the same key, even within a millisecond
    this.lastKeyAt = Math.max(Date.now(), this.lastKeyAt + 1);
    const key = `${PREFIX}${String(this.lastKeyAt).padStart(TIME_DIGITS, '0')}`;

    this.store(key, text).catch((error) => {
      console.error('Could not store the room log:', error);
    });
  }

  private async store(key: string, text: string) {
    // `allowUnconfirmed`: no message to a phone waits for this write
    await this.storage.put(key, text, { allowUnconfirmed: true });
  }

  async isEmpty() {
    const first = await this.storage.list({ prefix: PREFIX, limit: 1 });

    return this.pending.length === 0 && first.size === 0;
  }

  /** The whole log, up to now. */
  async read() {
    this.flush();
    const chunks = await this.storage.list<string>({ prefix: PREFIX });

    return [...chunks.values()].join('\n');
  }
}
