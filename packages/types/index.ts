export type { DeathCause, DeathInfo, PendingDeath } from './src/death';

export {
  type ClientToServerEvents,
  type Countdown,
  type CountdownPhase,
  type GamePhase,
  isClientEvent,
  isServerEvent,
  type PendingPrompt,
  type PlayerGameSnapshot,
  type ServerToClientEvents,
  type SnapshotPlayer,
  type VillageNews,
  type VoteBoard,
  type VoteLimit,
  type WerewolvesVoters,
  type WerewolvesVoteState,
} from './src/event';

export {
  type ClientAbilities,
  DEFAULT_LOBBY_SETTINGS,
  type GameEndResult,
  type GamePlayer,
  isGamePlayer,
  isPlayerCount,
  type LobbyPlayer,
  type LobbySettings,
  MAX_PLAYER_COUNT,
  MAX_TIME_LIMIT_SECONDS,
  maxWerewolfCount,
  MIN_PLAYER_COUNT,
  MIN_TIME_LIMIT_SECONDS,
  optionalRoleSeats,
  type Player,
  type PlayerGetters,
  type PlayerListItem,
  type PlayerSetters,
  playersNeededFor,
  type RevealedPlayer,
  type WaitingRoomPlayer,
  werewolfCountFor,
  type WinningFaction,
} from './src/player';

export {
  getRoleDescription,
  knownOptionalRoles,
  OPTIONAL_ROLES,
  type OptionalRole,
  POWERS_LOST_WITH_ELDER,
  type Role,
} from './src/role';

export type { SegmentType, segments } from './src/segment';

export {
  type AckFrame,
  type ClientEventFrame,
  type ClientFrame,
  DEFAULT_ROOM_CODE,
  type EventFrame,
  encodeFrame,
  type FrameData,
  isRoomCode,
  normalizeRoomCode,
  type PingFrame,
  type PongFrame,
  parseClientFrame,
  parseRoomPath,
  parseRoomsRequest,
  parseServerFrame,
  type RoomInfo,
  type RoomsRequest,
  roomsApiUrl,
  roomUrl,
  type ServerFrame,
} from './src/wire';
