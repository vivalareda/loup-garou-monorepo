import type { Role } from './role';

export type GamePlayer = {
  type: 'game';
  name: string;
  socketId: string;
  sessionToken?: string;
  isAlive: boolean;
  role: Role;
};

export type PlayerGetters = {
  [
    K in keyof GamePlayer as K extends 'type' | 'isAlive' | 'sessionToken'
      ? never
      : `get${Capitalize<K>}`
  ]: () => GamePlayer[K];
};

export type PlayerSetters = {
  [
    K in keyof GamePlayer as K extends 'isAlive' | 'role'
      ? `set${Capitalize<K>}`
      : never
  ]: (value: GamePlayer[K]) => void;
};

export type Player = GamePlayer | WaitingRoomPlayer;

/**
 * How many players a game may have. Below 4 there are not enough players
 * for the special roles (`Game.initRolesList`); 16 keeps a room well under
 * the Worker's default 32 sockets (players, dashboards, reconnects).
 */
export const MIN_PLAYER_COUNT = 4;
export const MAX_PLAYER_COUNT = 16;

export function isValidPlayerCount(count: unknown): count is number {
  return (
    Number.isInteger(count) &&
    Number(count) >= MIN_PLAYER_COUNT &&
    Number(count) <= MAX_PLAYER_COUNT
  );
}

export type PlayerListItem = Pick<Player, 'name' | 'socketId'>;

/** A listed player, flagged while their connection is down. */
export type LobbyPlayer = PlayerListItem & { isDisconnected?: true };

export type WaitingRoomPlayer = Pick<GamePlayer, 'name' | 'socketId'> & {
  type: 'waiting';
  sessionToken?: string;
};

export function isGamePlayer(player: Player) {
  return player.type === 'game';
}

/** A player entry in the end-of-game reveal. Roles are public once the
 * game is finished, and only then. */
export type RevealedPlayer = {
  name: string;
  socketId: string;
  role: Role | null;
  isAlive: boolean;
};

/**
 * Who can win: a camp, or the two lovers alone when one is a werewolf and
 * the other is not.
 */
export type WinningFaction = 'villagers' | 'werewolves' | 'lovers';

export type GameEndResult = {
  winningFaction: WinningFaction;
  players: RevealedPlayer[];
};
