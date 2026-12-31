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
  type WerewolvesVoteState,
} from './src/event';

export {
  type ClientAbilities,
  type GameEndResult,
  type GamePlayer,
  isGamePlayer,
  isPlayerCount,
  type LobbyPlayer,
  type LobbySettings,
  MAX_PLAYER_COUNT,
  maxWerewolfCount,
  MIN_PLAYER_COUNT,
  type Player,
  type PlayerGetters,
  type PlayerListItem,
  type PlayerSetters,
  type RevealedPlayer,
  type WaitingRoomPlayer,
  werewolfCountFor,
  type WinningFaction,
} from './src/player';

export { getRoleDescription, type Role } from './src/role';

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
