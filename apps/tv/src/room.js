import { createRealtimeClient, roomExists } from '@repo/realtime';
import { roomUrl } from '@repo/types';

/** The game's server, set by build.sh. */
const SERVER = SERVER_URL;

/** A TV left on would keep an abandoned room alive on the server for days. */
const FORGOTTEN_AFTER_MS = 60 * 60_000;

/** Whether a room with this code exists. Throws when the server can't be reached. */
export function findRoom(code) {
  return roomExists(SERVER, code);
}

/** This TV as the narrator of one game. */
export class Room {
  /**
   * @param {string} code
   * @param {object} on
   * @param {(clip: string, roles?: string[], names?: string[]) => Promise<void>} on.say resolves once it was heard
   * @param {(board: import('@repo/types').VoteBoard | null) => void} on.votes the day vote, each time it changes
   * @param {(connected: boolean) => void} on.connection
   * @param {(why: 'gone' | 'forgotten') => void} on.close the room is over for us
   */
  constructor(code, on) {
    this.code = code;
    this.on = on;
    this.socket = createRealtimeClient(roomUrl(SERVER, code));

    // The server forgets its narrator when the connection drops
    this.socket.on('connect', () => {
      this.socket.emit('narrator:register');
      this.on.connection(true);
    });
    this.socket.on('disconnect', (reason) => {
      console.log(`Room ${code}: ${reason}`);
      this.on.connection(false);
    });
    this.socket.on('connect_error', (error) => {
      console.log(`Room ${code}:`, error.message);
      this.on.connection(false);
      this.closeIfGone();
    });
    this.socket.on('narrator:play', async (clipId, clip, roles, names) => {
      console.log(`Room ${code}: ${clip}`);
      this.expectMore();
      // The game waits for this, even if the clip couldn't be played
      await this.on.say(clip, roles, names);
      this.socket.emit('narrator:done', clipId);
    });
    this.socket.on('narrator:votes', (board) => {
      if (board) this.expectMore();
      this.on.votes(board);
    });
    this.expectMore();
  }

  expectMore() {
    clearTimeout(this.forgotten);
    this.forgotten = setTimeout(
      () => this.close('forgotten'),
      FORGOTTEN_AFTER_MS
    );
  }

  /** A refused connection looks like a network failure: ask which it was. */
  async closeIfGone() {
    const exists = await findRoom(this.code).catch(() => true);

    if (!exists) this.close('gone');
  }

  /** While the app is in the background, the game goes on without a voice. */
  pause() {
    this.socket.disconnect();
  }

  resume() {
    if (!this.left) this.socket.connect();
  }

  close(why) {
    if (this.left) return;
    this.leave();
    this.on.close(why);
  }

  leave() {
    this.left = true;
    clearTimeout(this.forgotten);
    this.socket.disconnect();
  }
}
