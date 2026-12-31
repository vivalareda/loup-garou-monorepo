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
 * for the special roles (`buildRolesList`). Raising the maximum also takes
 * raising the Worker's MAX_CONNECTIONS_PER_ROOM (players, narrators,
 * reconnects).
 */
export const MIN_PLAYER_COUNT = 4;
export const MAX_PLAYER_COUNT = 32;

/** Whether a game can be played by `count` players. */
export function isPlayerCount(count: number) {
  return (
    Number.isInteger(count) &&
    count >= MIN_PLAYER_COUNT &&
    count <= MAX_PLAYER_COUNT
  );
}

/**
 * The most werewolves `playerCount` players can have: the special roles keep
 * their seats, and the werewolves start as a minority, or they would have
 * won already.
 */
export function maxWerewolfCount(playerCount: number) {
  const besidesSpecialRoles = playerCount - 4;
  const minority = Math.ceil(playerCount / 2) - 1;

  return Math.max(1, Math.min(besidesSpecialRoles, minority));
}

/**
 * How many werewolves are dealt to `playerCount` players: the number the
 * lobby's creator chose, as far as it fits, else one player in three.
 */
export function werewolfCountFor(playerCount: number, chosen: number | null) {
  return Math.min(
    chosen ?? Math.floor(playerCount / 3),
    maxWerewolfCount(playerCount)
  );
}

/** What a lobby's creator may set; null leaves the default. */
export type LobbySettings = {
  /** The game starts by itself once that many are in; null: the host does. */
  expectedPlayers: number | null;
  /** Null: one player in three. */
  werewolfCount: number | null;
  /**
   * Whether a captain, drawn at random, settles the day votes that end in a
   * tie. On by default; an app from before the captain leaves it out.
   */
  hasCaptain?: boolean;
};

/** What the app a player joins with is able to do. */
export type ClientAbilities = {
  /**
   * It shows the captain's badge and asks them to settle a tie. The game waits
   * for the captain as long as it takes, so nobody without it is made captain.
   */
  canBeCaptain?: boolean;
};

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
