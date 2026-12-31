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

/** The roles every game has from 5 players: Cupid, Witch, Hunter and Seer. */
const SPECIAL_ROLE_COUNT = 4;

/**
 * The most werewolves `playerCount` players can have: the special roles keep
 * their seats, and the werewolves start as a minority, or they would have
 * won already.
 */
export function maxWerewolfCount(playerCount: number) {
  const besidesSpecialRoles = playerCount - SPECIAL_ROLE_COUNT;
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

/**
 * How many seats the werewolves and the special roles leave to villagers, and
 * so to optional roles: these come last, and never cost a werewolf.
 */
export function optionalRoleSeats(
  playerCount: number,
  chosenWerewolves: number | null
) {
  return Math.max(
    0,
    playerCount -
      werewolfCountFor(playerCount, chosenWerewolves) -
      SPECIAL_ROLE_COUNT
  );
}

/** The fewest players among whom `roleCount` optional roles are all dealt. */
export function playersNeededFor(
  roleCount: number,
  chosenWerewolves: number | null
) {
  let playerCount = MIN_PLAYER_COUNT;

  while (
    playerCount < MAX_PLAYER_COUNT &&
    optionalRoleSeats(playerCount, chosenWerewolves) < roleCount
  ) {
    playerCount += 1;
  }

  return playerCount;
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
  /**
   * How long the village debates before the vote opens by itself; null (the
   * default): until a player opens it. The vote itself has no limit.
   */
  debateSeconds?: number | null;
  /** How long the werewolves have to agree; null (the default): no limit. */
  werewolfSeconds?: number | null;
  /**
   * Whether a phone also buzzes as soon as its player is asked something, and
   * not only when they take long to answer. On by default.
   */
  buzzOnTurn?: boolean;
  /**
   * Whether the night, once the day is over, waits until every living player
   * says they are ready. On by default; else it falls right away.
   */
  waitBeforeNight?: boolean;
  /** The optional roles (`OPTIONAL_ROLES`) to deal. None by default. */
  optionalRoles?: readonly Role[];
};

/** What a lobby is played with when its creator changes nothing. */
export const DEFAULT_LOBBY_SETTINGS = {
  expectedPlayers: null,
  werewolfCount: null,
  hasCaptain: true,
  debateSeconds: null,
  werewolfSeconds: null,
  buzzOnTurn: true,
  waitBeforeNight: true,
  optionalRoles: [],
} as const satisfies Required<LobbySettings>;

/** The shortest and longest time limits a creator may set, in seconds. */
export const MIN_TIME_LIMIT_SECONDS = 30;
export const MAX_TIME_LIMIT_SECONDS = 60 * 60;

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
