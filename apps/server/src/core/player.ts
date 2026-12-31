import type {
  PlayerGetters,
  PlayerListItem,
  PlayerSetters,
  Role,
  WaitingRoomPlayer,
} from '@repo/types';
import type { Broadcaster } from '@/server/broadcaster';
import { randomUUID } from 'node:crypto';

export class Player implements PlayerGetters, PlayerSetters {
  readonly name: string;
  socketId: string;
  readonly sessionToken: string;
  readonly io: Broadcaster;
  role: Role | null;
  isAlive: boolean;
  /** False while the player's transport is down and their grace period is
   * running. A disconnected player is not required for phase completion. */
  isConnected: boolean;
  /** Their grace period ran out: they died of leaving the game. */
  hasLeft = false;
  /** The village idiot, whom a vote condemned: they live on without a vote. */
  isPardoned = false;
  /** Their app can show the captain's badge and prompt. */
  canBeCaptain = false;

  constructor(name: string, sid: string, io: Broadcaster) {
    this.name = name;
    this.role = null;
    this.isAlive = true;
    this.isConnected = true;
    this.socketId = sid;
    this.sessionToken = randomUUID();
    this.io = io;
  }

  /** Whether they vote by day, and may be voted for. */
  get canVoteByDay() {
    return this.isAlive && !this.isPardoned;
  }

  getPlayerForClient() {
    const playerListItem: PlayerListItem = {
      name: this.name,
      socketId: this.socketId,
    };

    return playerListItem;
  }

  getWaitingRoomData() {
    const waitingRoomPlayer: WaitingRoomPlayer = {
      type: 'waiting',
      name: this.name,
      socketId: this.socketId,
      sessionToken: this.sessionToken,
    };

    return waitingRoomPlayer;
  }

  setRole(role: Role) {
    this.role = role;
  }

  getRole() {
    if (!this.role) {
      throw new Error('Role is not assigned to the player');
    }

    return this.role;
  }

  getSocketId() {
    return this.socketId;
  }

  setSocketId(socketId: string) {
    this.socketId = socketId;
  }

  getName() {
    return this.name;
  }

  kill() {
    this.isAlive = false;

    this.io.to(this.socketId).emit('alert:player-is-dead');

    this.io.emit('lobby:player-died', this.socketId);

    console.log(`💀 Player ${this.name} (${this.socketId}) has been killed`);
  }

  setIsAlive(value: boolean) {
    this.isAlive = value;
  }

  assignRole(role: Role) {
    this.role = role;
  }
}
