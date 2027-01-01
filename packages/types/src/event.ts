import type { DeathInfo } from './death';
import type {
  ClientAbilities,
  GameEndResult,
  LobbyPlayer,
  LobbySettings,
  Player,
  PlayerListItem,
} from './player';
import type { Role } from './role';
import type { SegmentType } from './segment';

/**
 * The action a reconnecting player is currently expected to take, so the
 * client can reopen the right prompt. Carries only information that player
 * is allowed to see.
 */
export type PendingPrompt =
  | { kind: 'CUPID' }
  | { kind: 'LOVERS'; partnerName: string }
  | { kind: 'SEER' }
  | { kind: 'GUARD'; targets: PlayerListItem[] }
  | { kind: 'WEREWOLF'; targets: PlayerListItem[] }
  | { kind: 'WITCH-HEAL'; victimSid: string; victimName: string }
  | { kind: 'WITCH-POISON' }
  | { kind: 'DAY-VOTE' }
  | { kind: 'HUNTER'; targets: PlayerListItem[] }
  | { kind: 'CAPTAIN'; targets: PlayerListItem[] }
  | { kind: 'SCAPEGOAT'; targets: PlayerListItem[] };

/** Public roster entry: alive/dead is public knowledge once announced. */
export type SnapshotPlayer = PlayerListItem & { isAlive: boolean };

type EventName = `${EventType}:${string}`;

type EventType =
  | 'lobby'
  | 'player'
  | 'alert'
  | 'night'
  | 'day'
  | 'game'
  | 'admin'
  | 'agent'
  | 'narrator'
  | 'captain'
  | Lowercase<Role>;

/** How many werewolves vote for each player, by the target's socket ID. */
export type WerewolvesVoteState = Record<string, number>;

/** The names of the werewolves voting for each player, by the same key. */
export type WerewolvesVoters = Record<string, string[]>;

export type GamePhase = SegmentType | 'LOBBY' | 'FINISHED';

/** What a client-visible countdown is for: a phase deadline, or the
 * day-discussion window that precedes the vote. */
export type CountdownPhase = GamePhase | 'DAY-DISCUSSION';

/** `remainingMs` is null for a debate or a vote without a time limit. */
export type Countdown = { phase: CountdownPhase; remainingMs: number | null };

export type PlayerGameSnapshot = {
  phase: GamePhase;
  players: SnapshotPlayer[];
  self: Player;
  /** Own private lover info; never another player's. */
  loverName?: string;
  /** The action this player still owes the current phase, if any. */
  pendingPrompt?: PendingPrompt;
  /** Only present when the game is finished. */
  gameResult?: GameEndResult;
  /** Only present when the game is finished. */
  didWin?: boolean;
  /** The running deadline (or discussion window), when one is active. */
  countdown?: Countdown;
  /** What the village was last told; absent before the first dawn. */
  news?: VillageNews;
  /** This player is the captain. */
  isCaptain?: true;
  /** This player is the Ancien, and a werewolf attack took their spare life. */
  isSpareLifeLost?: true;
  /** The village idiot, once pardoned: everyone knows them until the end. */
  pardonedIdiotName?: string;
  /** What the lobby's creator chose. */
  settings?: LobbySettings;
  /** Everyone was told that the villagers lost their powers, for good. */
  arePowersLost?: true;
  /** As in `day:night-waits-for`; absent unless the night waits. */
  nightWaitsFor?: string[];
};

/** The only players who may vote, as the scapegoat chose before dying. */
export type VoteLimit = {
  /** The day it is for: the one after their death. */
  day: 'today' | 'tomorrow';
  /** Those of them still alive: maybe none, and then nobody votes. */
  voterNames: string[];
};

/**
 * The village's vote as it goes: whom each player votes against, the earliest
 * first, and who has yet to vote.
 */
export type VoteBoard = {
  votes: { voterName: string; targetName: string }[];
  awaitedNames: string[];
};

/**
 * The day's public news: who died in the night, how the vote ended and who
 * died of it, never who voted for whom, which only the narrator's screen shows
 * (`narrator:votes`). The next night clears it.
 */
export type VillageNews = {
  nightDeaths: DeathInfo[];
  dayDeaths: DeathInfo[];
  /** The tied players' names when the day vote ended in a tie. */
  dayVoteTie: string[];
  /**
   * The captain, while they settle that tie: the only time others are told who
   * they are. They are spared, when tied. Once it is settled, `dayDeaths` has
   * its victim, if any.
   */
  tieCaptainName?: string;
  /** The Ancien, whose death today cost the villagers their powers. */
  fallenElderName?: string;
  /**
   * The scapegoat, who dies in place of the tied players. They first choose
   * tomorrow's voters: `voteLimit` then has them.
   */
  tieScapegoatName?: string;
  /** Absent when everybody votes. */
  voteLimit?: VoteLimit;
  /** Whom today's vote was about to kill: the village idiot, who lives on. */
  pardonedIdiotName?: string;
};

/**
 * Checks an event map at compile time: every name is `<type>:<action>` and
 * every handler is a function. Resolves to the map itself.
 */
type EventMap<
  Events extends {
    [Name in keyof Events]: Name extends EventName
      ? (...args: never[]) => void
      : never;
  },
> = Events;

export type ServerToClientEvents = EventMap<{
  'lobby:player-data': (player: Player) => void;
  'lobby:join-rejected': (reason: string) => void;
  'lobby:player-left': (playerName: string) => void;
  'lobby:player-died': (playerSid: string) => void;

  'lobby:update-players-list': (player: PlayerListItem) => void;
  // The full lobby: who joined, and the host (the earliest joined player, who
  // starts the game), if anyone joined
  // Once the game started, only its living players are listed
  // `hasNarrator`: whether something plays the narration. Sent again when that
  // changes in the lobby. Servers from before it leave it out
  'lobby:players-list': (
    playersList: LobbyPlayer[],
    hostSocketId: string | null,
    settings: LobbySettings,
    hasNarrator?: boolean
  ) => void;
  'game:snapshot': (snapshot: PlayerGameSnapshot) => void;
  // The presented session token matched no player (server restarted, game
  // reset, or the player was removed): the client must forget the session
  'player:rejoin-failed': () => void;
  'game:phase-changed': (phase: GamePhase) => void;
  // Also opens a debate or a vote without a time limit, with null
  'game:countdown': (phase: CountdownPhase, remainingMs: number | null) => void;
  // A phase ended without its players' answer: their prompt is void. Sent to
  // everyone, except for HUNTER, which only his own phone gets
  'game:phase-timed-out': (phase: GamePhase) => void;
  // The server reset the game in place: every client must drop its local
  // game state and return to the join screen
  'game:restarted': () => void;
  // Living werewolves only: the players they may devour
  'lobby:villagers-list': (villagers: PlayerListItem[]) => void;

  'player:role-assigned': (role: Role) => void;
  'cupid:pick-required': () => void;

  'alert:player-is-lover': (loverName: string) => void;
  'alert:lovers-can-close-alert': () => void;
  'alert:player-is-dead': () => void;
  'alert:player-won': (result: GameEndResult) => void;
  'alert:player-lost': (result: GameEndResult) => void;
  'alert:action-error': (message: string) => void;

  'seer:pick-required': () => void;
  'seer:vision-result': (playerName: string, role: Role) => void;

  // Who the guard may protect: the living, themself included, but not whoever
  // they protected last night. Sent again when one of them leaves or
  // reconnects
  'guard:pick-required': (targets: PlayerListItem[]) => void;

  'werewolf:pick-required': () => void;
  // Living werewolves only, on every change: the votes that count, and whose
  // they are. Servers from before `voters` leave it out
  'werewolf:current-votes': (
    currentvotes: WerewolvesVoteState,
    voters?: WerewolvesVoters
  ) => void;
  'werewolf:voting-complete': () => void;
  'werewolf:player-update-vote': (
    targetPlayer: string,
    oldVote: string
  ) => void;

  'witch:can-heal': (playerSid: string) => void;
  'witch:pick-poison-player': () => void;

  // Dawn: everyone who died in the night, once the narrator has said so. Sent
  // on every dawn, with an empty list when nobody died. Each of the dead then
  // gets it again with the cause of their own death
  'night:deaths-announced': (deaths: DeathInfo[]) => void;

  // Day phase events
  // Sent to those who may vote: everyone, unless the scapegoat chose some
  'day:voting-phase-start': () => void;
  // `captainName` settles it (and is spared, when tied): someone will die of
  // it. Without one, nobody does. Sent again without one if the captain leaves
  // before choosing
  'day:vote-tie': (tiedPlayerNames: string[], captainName?: string) => void;
  // Instead of `day:vote-tie`, while the scapegoat lives: they die in place of
  // the tied players
  'day:scapegoat-pays': (
    tiedPlayerNames: string[],
    scapegoatName: string
  ) => void;
  // The scapegoat chose tomorrow's voters. Sent again when one of them dies,
  // and at the next dawn, for that day
  'day:vote-limited': (limit: VoteLimit) => void;
  // The vote or the captain condemned the village idiot: they live on, but no
  // longer vote and can't be voted for
  'day:idiot-pardoned': (playerName: string) => void;
  // Everyone who died since dawn, resent whole each time someone more does
  // (the vote's victim, then a lover, then the hunter's target)
  'day:deaths-announced': (deaths: DeathInfo[]) => void;
  // The day is told in full. Night falls once each of these players, all living,
  // says `day:ready-for-night`. Sent again each time they change, and empty while
  // someone who left takes their lover along: nobody can answer until it is told
  'day:night-waits-for': (playerNames: string[]) => void;

  // Who the hunter may take along: the living who are not already doomed
  'hunter:pick-required': (targets: PlayerListItem[]) => void;

  // Sent to one player, the only one told: they are the captain, or no longer
  'captain:badge-changed': (isCaptain: boolean) => void;
  // Who the captain may eliminate: the tied players still alive, never
  // themself. Sent again when one of them leaves or reconnects
  'captain:pick-required': (targets: PlayerListItem[]) => void;

  // The villagers have lost their powers for good, `elderName` having been
  // killed by their own side. Never says how
  'elder:powers-lost': (elderName: string) => void;
  // Sent to the Ancien, the only one told: they survived the werewolves'
  // attack last night, and won't survive the next one
  'elder:spare-life-lost': () => void;
  // Who the scapegoat may let vote tomorrow: every other living player. Sent
  // again when one of them leaves or reconnects
  'scapegoat:pick-required': (targets: PlayerListItem[]) => void;

  // TODO: remove this, temporary for testing
  'hunter:killed-player': (selectedPlayer: string) => void;

  // Sent only to the registered narrator; it answers `narrator:done`. `roles`
  // are the cards to show, for `reveal/…`, and `names` whose they were, in the
  // same order
  'narrator:play': (
    clipId: string,
    clip: string,
    roles?: readonly Role[],
    names?: readonly string[]
  ) => void;
  // Sent only to the registered narrator: the day vote to show, whole each time
  // it changes, until it is null. Sent at once to a narrator who registers
  'narrator:votes': (board: VoteBoard | null) => void;
}>;

export type ClientToServerEvents = EventMap<{
  'lobby:get-players-list': () => void;
  /** Agent/CLI protocol: request the complete private snapshot for this player. */
  'agent:get-state': (callback: (snapshot: PlayerGameSnapshot) => void) => void;

  // `settings` count only from the first player in, who created the lobby
  'player:join': (
    playerName: string,
    settings?: LobbySettings | null,
    abilities?: ClientAbilities
  ) => void;
  // Host only: deals the roles to everyone in the lobby and starts. Takes
  // MIN_PLAYER_COUNT players, all of them connected, even when more were
  // expected. Without a narrator the host must ask for it explicitly: players
  // with their eyes closed would not hear when to wake up
  'lobby:start-game': (options?: { withoutNarrator?: boolean }) => void;
  'player:rejoin': (sessionToken: string) => void;
  // Give up the lobby seat now. Without it a dropped connection keeps the
  // seat for a grace period, as it may only be a phone locking
  'lobby:leave': () => void;
  // Play-again after a finished game; any player may trigger it
  'game:restart': () => void;

  // Admin/Dashboard events for testing
  'admin:start-game': () => void;
  'admin:next-segment': () => void;
  'admin:simulate-werewolf-vote': (targetPlayer: string) => void;
  'admin:simulate-day-vote': (targetPlayer: string) => void;
  'admin:mock-hunter-event': () => void;
  'admin:mock-lover-event': () => void;
  'admin:mock-lover-second-hunter-event': () => void;
  'admin:mock-lover-is-hunter-event': () => void;
  'admin:mock-day-vote-hunter-event': () => void;
  'admin:mock-day-vote-lover-event': () => void;
  'admin:mock-day-vote-lover-is-hunter-event': () => void;
  'admin:mock-day-vote-lover-second-hunter-event': () => void;
  'admin:mock-hunter-revenge-kills-lover': () => void;

  // A dashboard takes over playing the narration clips
  'narrator:register': () => void;
  'narrator:done': (clipId: string) => void;

  'cupid:lovers-pick': (selectedPlayers: string[]) => void;
  'alert:lover-closed-alert': () => void;

  'seer:picked-player': (targetSid: string) => void;
  // The seer has read the vision: the night goes on. Without it (an app from
  // before it, a phone put down), it does a few seconds later by itself
  'seer:closed-vision': () => void;

  'guard:picked-player': (targetSid: string) => void;

  'werewolf:player-voted': (targetPlayer: string) => void;

  'witch:healed-player': () => void;
  'witch:poisoned-player': (targetPlayer: string) => void;
  'witch:skipped-heal': () => void;
  'witch:skipped-poison': () => void;

  'day:player-voted': (targetPlayer: string) => void;
  // Enough said about the day: this player is ready to close their eyes
  'day:ready-for-night': () => void;
  // Any living player may end the day discussion and open the vote
  'alert:hunter-died': () => void;
  'hunter:killed-player': (selectedPlayer: string) => void;
  'captain:picked-player': (targetSid: string) => void;
  'scapegoat:picked-voters': (voterSids: string[]) => void;

  //TODO: REMOVE THIS ONLY FOR TESTING
  'werewolf:current-votes': (currentvotes: WerewolvesVoteState) => void;
  'werewolf:player-update-vote': (
    targetPlayer: string,
    oldVote: string
  ) => void;
}>;

/*
 * The event names at runtime. Typed as a record over the event map's keys,
 * so a name missing from (or extra to) its map fails typecheck.
 */
const serverEventNames: Record<keyof ServerToClientEvents, true> = {
  'lobby:player-data': true,
  'lobby:join-rejected': true,
  'lobby:player-left': true,
  'lobby:player-died': true,
  'lobby:update-players-list': true,
  'lobby:players-list': true,
  'game:snapshot': true,
  'player:rejoin-failed': true,
  'game:phase-changed': true,
  'game:countdown': true,
  'game:phase-timed-out': true,
  'game:restarted': true,
  'lobby:villagers-list': true,
  'player:role-assigned': true,
  'cupid:pick-required': true,
  'alert:player-is-lover': true,
  'alert:lovers-can-close-alert': true,
  'alert:player-is-dead': true,
  'alert:player-won': true,
  'alert:player-lost': true,
  'alert:action-error': true,
  'seer:pick-required': true,
  'seer:vision-result': true,
  'guard:pick-required': true,
  'werewolf:pick-required': true,
  'werewolf:current-votes': true,
  'werewolf:voting-complete': true,
  'werewolf:player-update-vote': true,
  'witch:can-heal': true,
  'witch:pick-poison-player': true,
  'night:deaths-announced': true,
  'day:voting-phase-start': true,
  'day:vote-tie': true,
  'day:scapegoat-pays': true,
  'day:vote-limited': true,
  'day:idiot-pardoned': true,
  'day:deaths-announced': true,
  'day:night-waits-for': true,
  'hunter:pick-required': true,
  'captain:badge-changed': true,
  'captain:pick-required': true,
  'elder:powers-lost': true,
  'elder:spare-life-lost': true,
  'scapegoat:pick-required': true,
  'hunter:killed-player': true,
  'narrator:play': true,
  'narrator:votes': true,
};

const clientEventNames: Record<keyof ClientToServerEvents, true> = {
  'lobby:get-players-list': true,
  'agent:get-state': true,
  'player:join': true,
  'lobby:start-game': true,
  'player:rejoin': true,
  'lobby:leave': true,
  'game:restart': true,
  'admin:start-game': true,
  'admin:next-segment': true,
  'admin:simulate-werewolf-vote': true,
  'admin:simulate-day-vote': true,
  'admin:mock-hunter-event': true,
  'admin:mock-lover-event': true,
  'admin:mock-lover-second-hunter-event': true,
  'admin:mock-lover-is-hunter-event': true,
  'admin:mock-day-vote-hunter-event': true,
  'admin:mock-day-vote-lover-event': true,
  'admin:mock-day-vote-lover-is-hunter-event': true,
  'admin:mock-day-vote-lover-second-hunter-event': true,
  'admin:mock-hunter-revenge-kills-lover': true,
  'narrator:register': true,
  'narrator:done': true,
  'cupid:lovers-pick': true,
  'alert:lover-closed-alert': true,
  'seer:picked-player': true,
  'seer:closed-vision': true,
  'guard:picked-player': true,
  'werewolf:player-voted': true,
  'witch:healed-player': true,
  'witch:poisoned-player': true,
  'witch:skipped-heal': true,
  'witch:skipped-poison': true,
  'day:player-voted': true,
  'day:ready-for-night': true,
  'alert:hunter-died': true,
  'hunter:killed-player': true,
  'captain:picked-player': true,
  'scapegoat:picked-voters': true,
  'werewolf:current-votes': true,
  'werewolf:player-update-vote': true,
};

const serverEventNameSet: ReadonlySet<unknown> = new Set(
  Object.keys(serverEventNames)
);

const clientEventNameSet: ReadonlySet<unknown> = new Set(
  Object.keys(clientEventNames)
);

/** Runtime guard for an event name a client may send. */
export function isClientEvent(
  name: unknown
): name is keyof ClientToServerEvents {
  return clientEventNameSet.has(name);
}

/** Runtime guard for an event name the server may send. */
export function isServerEvent(
  name: unknown
): name is keyof ServerToClientEvents {
  return serverEventNameSet.has(name);
}
