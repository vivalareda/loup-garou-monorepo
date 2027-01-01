import {
  type ClientAbilities,
  type Countdown,
  DEFAULT_LOBBY_SETTINGS,
  type GamePhase,
  isPlayerCount,
  knownOptionalRoles,
  type LobbySettings,
  MAX_PLAYER_COUNT,
  MAX_TIME_LIMIT_SECONDS,
  maxWerewolfCount,
  MIN_PLAYER_COUNT,
  MIN_TIME_LIMIT_SECONDS,
  type PendingPrompt,
  type PlayerGameSnapshot,
} from '@repo/types';
import { Schema } from 'effect';
import type { Game } from '@/core/game';
import type { Player } from '@/core/player';
import { MockScenario } from '@/segments/mock-scenario';
import { resolveMs } from '@/resolve-ms';
import type { SegmentsManager } from '@/segments/segments-manager';
import type { Connection, ConnectionHost } from '@/server/connection';
import type { EventsActions } from '@/server/events-actions';

/** Wire payloads are not validated, so a join name may not be text at all. */
const isText = Schema.is(Schema.String);
const isTextList = Schema.is(Schema.Array(Schema.String));

const isLobbySettings = Schema.is(
  Schema.Struct({
    expectedPlayers: Schema.NullOr(Schema.Number),
    werewolfCount: Schema.NullOr(Schema.Number),
    hasCaptain: Schema.optional(Schema.Boolean),
    debateSeconds: Schema.optional(Schema.NullOr(Schema.Number)),
    werewolfSeconds: Schema.optional(Schema.NullOr(Schema.Number)),
    buzzOnTurn: Schema.optional(Schema.Boolean),
    waitBeforeNight: Schema.optional(Schema.Boolean),
    optionalRoles: Schema.optional(Schema.Array(Schema.String)),
  })
);

type Settings = Required<LobbySettings>;

/** A time limit within reason; null (none) for no time at all. */
function sanitizeTimeLimit(seconds: number | null) {
  return seconds !== null && Number.isFinite(seconds) && seconds > 0
    ? Math.min(
        Math.max(Math.round(seconds), MIN_TIME_LIMIT_SECONDS),
        MAX_TIME_LIMIT_SECONDS
      )
    : null;
}

const toMs = (seconds: number | null) =>
  seconds === null ? null : seconds * 1000;

/** The settings with what is missing or impossible back to its default. */
function sanitizeSettings(settings: LobbySettings): Settings {
  const {
    expectedPlayers,
    werewolfCount,
    hasCaptain,
    debateSeconds,
    werewolfSeconds,
    buzzOnTurn,
    waitBeforeNight,
    optionalRoles,
  } = { ...DEFAULT_LOBBY_SETTINGS, ...settings };

  return {
    hasCaptain,
    debateSeconds: sanitizeTimeLimit(debateSeconds),
    werewolfSeconds: sanitizeTimeLimit(werewolfSeconds),
    buzzOnTurn,
    waitBeforeNight,
    optionalRoles: knownOptionalRoles(optionalRoles),
    expectedPlayers:
      expectedPlayers !== null && isPlayerCount(expectedPlayers)
        ? expectedPlayers
        : null,
    werewolfCount:
      werewolfCount !== null &&
      Number.isInteger(werewolfCount) &&
      werewolfCount >= 1 &&
      werewolfCount <= maxWerewolfCount(MAX_PLAYER_COUNT)
        ? werewolfCount
        : null,
  };
}

/**
 * How long a disconnected player keeps their seat before the game treats
 * the disconnect as a death (same consequences as before: votes cleared,
 * a lover's partner grieves). Long enough to answer a message in another app:
 * iOS cuts the socket of an app in the background, and only the client's
 * reconnect once it is back on screen ends the grace.
 */
const resolveDisconnectGraceMs = () =>
  resolveMs('DISCONNECT_GRACE_MS', 300_000);

/**
 * The same before the game starts, when the seat is given up instead:
 * switching to a chat app to share the room's code drops the connection.
 */
const resolveLobbyGraceMs = () => resolveMs('LOBBY_GRACE_MS', 120_000);

export class GameEvents {
  private readonly io: ConnectionHost;
  private readonly game: Game;
  private readonly eventsActions: EventsActions;
  private readonly segmentsManager: SegmentsManager;
  /** The lovers who closed their alert, however their phones reconnected. */
  private readonly loverAcks = new Set<Player>();
  /** Grace timers for disconnected players, keyed by session token. */
  private readonly graceTimers = new Map<string, NodeJS.Timeout>();
  /** What the lobby's creator chose. */
  private settings: Settings = DEFAULT_LOBBY_SETTINGS;
  /**
   * Whether anything plays the narration. Speakers always do; a dashboard or
   * TV comes and goes (see `setHasNarrator`).
   */
  private hasNarrator = true;

  constructor(
    game: Game,
    segmentsManager: SegmentsManager,
    io: ConnectionHost,
    eventActions: EventsActions
  ) {
    this.io = io;
    this.eventsActions = eventActions;
    this.game = game;
    this.segmentsManager = segmentsManager;
  }

  /**
   * Registers every client event handler on each new connection.
   * `adminEvents` adds the dashboard's testing tools (`admin:*`,
   * `admin:mock-*`), which let any client drive the game; with it off they
   * are not registered at all, so those events are ignored.
   */
  setupSocketHandlers({ adminEvents = true }: { adminEvents?: boolean } = {}) {
    this.io.on('connection', (socket) => {
      socket.on('player:join', (name, settings, abilities) => {
        this.handlePlayerJoin(socket, name, settings, abilities);
      });

      socket.on('lobby:start-game', (options) => {
        this.handleStartGame(socket, options?.withoutNarrator === true);
      });

      socket.on('lobby:leave', () => {
        const player = this.game.getPlayerBySocketId(socket.id);

        if (player && !this.segmentsManager.hasStarted()) {
          this.leaveLobby(player);
        }
      });

      socket.on('game:restart', () => {
        if (!this.segmentsManager.hasFinished()) {
          socket.emit('alert:action-error', 'Game is not finished');

          return;
        }

        console.log(`🔄 Game restart requested by ${socket.id}`);
        this.resetGame();
      });

      socket.on('disconnect', () => {
        console.log('Player disconnected:', socket.id);
        this.handleTransportDisconnect(socket.id);
      });

      this.setupGettersEvents(socket);
      this.setupCupidEvents(socket);
      this.setupLoversEvents(socket);
      this.setupSeerEvents(socket);
      this.setupGuardEvents(socket);
      this.setupWerewolfEvents(socket);
      this.setupWitchEvents(socket);
      this.setupDayVoteEvents(socket);
      this.setupHunterEvents(socket);
      this.setupCaptainEvents(socket);
      this.setupScapegoatEvents(socket);

      if (adminEvents) {
        this.setupAdminEvents(socket);
      }
    });
  }

  /** Admin/Dashboard events for testing */
  private setupAdminEvents(socket: Connection) {
    socket.on('admin:start-game', () => {
      if (this.segmentsManager.hasStarted()) {
        socket.emit('alert:action-error', 'Game already started');

        return;
      }

      console.log('🎮 Admin starting game manually');
      this.startGame();
    });

    socket.on('admin:next-segment', () => {
      if (this.segmentsManager.hasFinished()) {
        socket.emit('alert:action-error', 'Game is finished');

        return;
      }

      console.log('⏭ Admin advancing to next segment');
      this.segmentsManager.finishSegment();
    });

    socket.on('admin:simulate-werewolf-vote', (targetPlayer: string) => {
      console.log(`🐺 Admin simulating werewolf vote for: ${targetPlayer}`);
      const werewolves = this.game.getWerewolves();

      for (const werewolf of werewolves) {
        this.game.handleWerewolfVote(werewolf.getSocketId(), targetPlayer);
      }

      this.segmentsManager.getGameActions().broadcastWerewolfVotes();

      if (this.game.hasAllWerewolvesAgreed()) {
        const victim = this.game.getWerewolfTarget();

        if (!victim) {
          throw new Error('The victim does not exist, this is not normal');
        }

        this.game.addPendingDeath(victim, 'WEREWOLVES');
        this.segmentsManager.finishSegment();
      }
    });

    socket.on('admin:simulate-day-vote', (targetPlayer: string) => {
      console.log(`☀ Admin simulating day vote for: ${targetPlayer}`);
      // For now, just log - day voting will be implemented later
    });

    this.setupMockEvents(socket);
  }

  setupGettersEvents(socket: Connection) {
    socket.on('lobby:get-players-list', () => {
      socket.emit('lobby:players-list', ...this.lobbyState());
    });

    socket.on('agent:get-state', (callback) => {
      const player = this.game.getPlayerBySocketId(socket.id);

      if (!player) {
        callback({
          phase: this.segmentsManager.getCurrentSegmentType(),
          players: this.game.getRosterForClient(),
          self: { type: 'waiting', name: '', socketId: socket.id },
        });

        return;
      }

      callback(this.buildSnapshotFor(player));
    });

    socket.on('player:rejoin', (sessionToken: string) => {
      const previousSid = this.game
        .getPlayerBySessionToken(sessionToken)
        ?.getSocketId();

      const player = this.game.reconnectPlayer(sessionToken, socket.id);

      if (!player) {
        socket.emit('player:rejoin-failed');

        return;
      }

      this.completeRejoin(player, previousSid, socket);
    });
  }

  private handlePlayerJoin(
    socket: Connection,
    name: string,
    settings: LobbySettings | null | undefined,
    abilities: ClientAbilities | undefined
  ) {
    const canBeCaptain = abilities?.canBeCaptain === true;
    const trimmedName = isText(name) ? name.trim() : '';

    if (!trimmedName) {
      socket.emit('lobby:join-rejected', 'Invalid name');

      return;
    }

    // Everyone left a finished game without asking for another: nobody is
    // there to press "play again", so whoever comes next starts afresh
    if (this.segmentsManager.hasFinished() && !this.game.isAnyoneConnected()) {
      this.resetGame();
    }

    if (this.segmentsManager.hasStarted()) {
      // Same name, disconnected seat → this is the player coming back
      // (lost token, reloaded app, different phone). Restore, don't reject.
      if (this.reclaimSeatByName(trimmedName, socket, canBeCaptain)) {
        return;
      }

      socket.emit('lobby:join-rejected', 'Game already started');

      return;
    }

    if (this.game.getPlayerBySocketId(socket.id)) {
      socket.emit('lobby:join-rejected', 'Player already joined');

      return;
    }

    // Back in the lobby without a session token, their seat is still held
    if (this.reclaimSeatByName(trimmedName, socket, canBeCaptain)) {
      return;
    }

    const seatsTaken = this.game.getPlayerList().size;

    // The app sends settings only for whoever created the room, so after a
    // restart the first player back leaves them alone
    if (seatsTaken === 0 && isLobbySettings(settings)) {
      this.settings = sanitizeSettings(settings);
    }

    if (seatsTaken >= (this.settings.expectedPlayers ?? MAX_PLAYER_COUNT)) {
      socket.emit('lobby:join-rejected', 'Game is full');

      return;
    }

    // Unique names keep the reclaim-seat-by-name recovery unambiguous
    if (this.isNameTaken(trimmedName)) {
      socket.emit('lobby:join-rejected', 'Name already taken');

      return;
    }

    const player = this.game.addPlayer(trimmedName, socket.id);
    player.canBeCaptain = canBeCaptain;
    socket.emit('lobby:player-data', player.getWaitingRoomData());
    socket.broadcast.emit(
      'lobby:update-players-list',
      player.getPlayerForClient()
    );
    console.log(
      `Player joined: ${trimmedName} (ID: ${socket.id}), player count: ${this.game.getPlayerList().size}`
    );
    this.startOnceComplete();
  }

  /**
   * The narrator connected or left. The lobby is told, and a complete one
   * that was only waiting for its narrator starts.
   */
  setHasNarrator(hasNarrator: boolean) {
    if (this.hasNarrator === hasNarrator) {
      return;
    }

    this.hasNarrator = hasNarrator;

    if (!this.segmentsManager.hasStarted()) {
      this.io.emit('lobby:players-list', ...this.lobbyState());
      this.startOnceComplete();
    }
  }

  /**
   * Starts the game when every player the creator expected is connected, and
   * a narrator to wake them up.
   */
  private startOnceComplete() {
    const { expectedPlayers } = this.settings;

    if (
      expectedPlayers !== null &&
      this.hasNarrator &&
      !this.segmentsManager.hasStarted() &&
      this.game.getPlayerList().size >= expectedPlayers &&
      this.game.isEveryoneConnected()
    ) {
      this.startGame();
    }
  }

  /** The lobby's host (its earliest joined player) starts the game. */
  private handleStartGame(socket: Connection, withoutNarrator: boolean) {
    const rejection = this.startRejection(socket.id, withoutNarrator);

    if (rejection) {
      socket.emit('alert:action-error', rejection);

      return;
    }

    this.startGame();
  }

  private startGame() {
    this.game.assignRoles(
      this.settings.werewolfCount,
      this.settings.optionalRoles
    );
    this.game.record.note('GAME STARTS', {
      settings: { ...this.settings },
      hasNarrator: this.hasNarrator,
    });
    this.game.recordLiving('roles dealt');
    this.game.alertPlayersOfRoles();
    this.sendWerewolfTargets();

    if (this.settings.hasCaptain) {
      this.game.startCaptaincy();
    }

    this.eventsActions.setWaitBeforeNight(this.settings.waitBeforeNight);

    this.segmentsManager.startGame({
      debateMs: toMs(this.settings.debateSeconds),
      werewolfMs: toMs(this.settings.werewolfSeconds),
    });
  }

  private startRejection(senderSid: string, withoutNarrator: boolean) {
    if (this.segmentsManager.hasStarted()) {
      return 'Game already started';
    }

    if (this.game.getHost()?.getSocketId() !== senderSid) {
      return 'Only the host can start the game';
    }

    if (this.game.getPlayerList().size < MIN_PLAYER_COUNT) {
      return 'Not enough players';
    }

    // They would miss their role and first turn: wait for them to come back
    // or lose their seat
    if (!this.game.isEveryoneConnected()) {
      return 'A player is reconnecting';
    }

    // With their eyes closed, nobody could tell when to wake up
    if (!this.hasNarrator && !withoutNarrator) {
      return 'No narrator connected';
    }

    return null;
  }

  /** `lobby:players-list`'s arguments: roster, host, settings, narrator. */
  private lobbyState() {
    return [
      this.game.getClientPlayerList(),
      this.game.getHost()?.getSocketId() ?? null,
      this.settings,
      this.hasNarrator,
    ] as const;
  }

  /**
   * Tells the werewolves who they may devour. Only them: next to the public
   * roster, this list gives every werewolf away.
   */
  private sendWerewolfTargets() {
    for (const werewolf of this.game.getLivingWerewolves()) {
      this.io
        .to(werewolf.getSocketId())
        .emit('lobby:villagers-list', this.game.getVillagersList());
    }
  }

  private isNameTaken(trimmedName: string) {
    const wanted = trimmedName.toLowerCase();

    return Array.from(this.game.getPlayerList().values()).some(
      (candidate) => candidate.getName().trim().toLowerCase() === wanted
    );
  }

  /**
   * Fallback recovery when the session token is gone (reloaded app, new
   * phone): typing the SAME name reclaims that seat, but only while its owner is disconnected — a connected player's seat cannot be
   * stolen by name.
   */
  private reclaimSeatByName(
    name: string,
    socket: Connection,
    canBeCaptain: boolean
  ) {
    const wanted = name.trim().toLowerCase();

    const match = Array.from(this.game.getPlayerList().values()).find(
      (candidate) => candidate.getName().trim().toLowerCase() === wanted
    );

    if (!match || match.isConnected) {
      return false;
    }

    const previousSid = match.getSocketId();
    const player = this.game.reconnectPlayer(match.sessionToken, socket.id);

    if (!player) {
      return false;
    }

    console.log(`Player ${player.getName()} reclaimed their seat by name`);
    // This may be another phone, with another version of the app
    player.canBeCaptain = canBeCaptain;
    this.completeRejoin(player, previousSid, socket);

    return true;
  }

  /** Shared tail of both recovery paths (token rejoin and name reclaim). */
  private completeRejoin(
    player: Player,
    previousSid: string | undefined,
    socket: Connection
  ) {
    this.clearGraceTimer(player.sessionToken);

    console.log(
      `Player ${player.getName()} reconnected (${previousSid} → ${socket.id})`
    );

    socket.emit('game:snapshot', this.buildSnapshotFor(player));

    // Their socket ID changed: refresh every client's roster and the
    // werewolves' target list so stale IDs don't reject future actions
    this.io.emit('lobby:players-list', ...this.lobbyState());

    if (this.segmentsManager.hasStarted()) {
      this.sendWerewolfTargets();
    }

    // The captain or the scapegoat may be choosing them, by the ID they had
    // until now
    this.eventsActions.refreshCaptainDecision();
    this.refreshGuardTargets();
    this.eventsActions.refreshScapegoatChoice();
    this.eventsActions.refreshNightWait();
    this.eventsActions.refreshVoteBoard();

    // A wolf coming back mid-vote needs the current votes, and the pack those
    // against whoever came back, by their new ID
    if (this.segmentsManager.isAwaitingAction('WEREWOLF')) {
      this.segmentsManager.getGameActions().broadcastWerewolfVotes();
    }

    // They had voted and dropped, and whoever had not is gone for good since
    // while nobody else was there to vote: nothing else would end the vote
    if (
      this.segmentsManager.isCurrentSegment('DAY') &&
      this.game.isDayVoteComplete()
    ) {
      this.reevaluatePhaseCompletion();
    }

    // In a complete lobby, this may be the phone everyone was waiting for
    this.startOnceComplete();
  }

  setupCupidEvents(socket: Connection) {
    socket.on('cupid:lovers-pick', (selectedPlayers: string[]) => {
      const cupid = this.game.getSpecialRolePlayer('CUPID');

      if (
        !cupid ||
        cupid.getSocketId() !== socket.id ||
        !cupid.isAlive ||
        !this.segmentsManager.isAwaitingAction('CUPID')
      ) {
        socket.emit('alert:action-error', 'Cupid action is not allowed now');
        console.warn(`cupid:lovers-pick rejected from ${socket.id}`);

        return;
      }

      if (!this.isValidCupidSelection(selectedPlayers, cupid.getSocketId())) {
        socket.emit('alert:action-error', 'Invalid Cupid selection');
        console.warn(
          `cupid:lovers-pick rejected from ${socket.id} (bad payload)`
        );
        socket.emit('cupid:pick-required');

        return;
      }

      this.game.setLovers(selectedPlayers);
      this.segmentsManager.finishSegment();
    });
  }

  private isValidCupidSelection(
    selectedPlayers: readonly string[],
    cupidSid: string
  ) {
    // The type is the sender's claim: a client may send anything
    if (!isTextList(selectedPlayers) || selectedPlayers.length !== 2) {
      return false;
    }

    const uniquePlayers = new Set(selectedPlayers);

    if (uniquePlayers.size !== 2 || uniquePlayers.has(cupidSid)) {
      return false;
    }

    return selectedPlayers.every((sid) => {
      const player = this.game.getPlayerBySocketId(sid);

      return player?.isAlive === true;
    });
  }

  setupLoversEvents(socket: Connection) {
    socket.on('alert:lover-closed-alert', () => {
      if (!this.segmentsManager.isAwaitingAction('LOVERS')) {
        socket.emit(
          'alert:action-error',
          'Lover acknowledgement is not allowed now'
        );

        return;
      }

      const player = this.game.getPlayerBySocketId(socket.id);

      if (!player || !this.owesLoverAck(player)) {
        console.warn(`alert:lover-closed-alert ignored from ${socket.id}`);

        return;
      }

      this.loverAcks.add(player);
      this.finishLoversOnceAcknowledged();
    });
  }

  /** A living lover who has not closed their alert yet. */
  private owesLoverAck(player: Player) {
    return (
      player.isAlive &&
      this.game.isPlayerLover(player) &&
      !this.loverAcks.has(player)
    );
  }

  private finishLoversOnceAcknowledged() {
    if (
      this.segmentsManager.isAwaitingAction('LOVERS') &&
      !this.game.getLovers().some((lover) => this.owesLoverAck(lover))
    ) {
      this.segmentsManager.finishSegment();
    }
  }

  setupSeerEvents(socket: Connection) {
    socket.on('seer:picked-player', (targetSid: string) => {
      const seer = this.game.getSpecialRolePlayer('SEER');

      if (
        !this.segmentsManager.isAwaitingAction('SEER') ||
        !seer ||
        seer.getSocketId() !== socket.id ||
        !seer.isAlive
      ) {
        socket.emit('alert:action-error', 'Seer action is not allowed now');
        console.warn(`seer:picked-player rejected from ${socket.id}`);

        return;
      }

      const target = this.game.getPlayerBySocketId(targetSid);

      if (!target || !target.isAlive || target === seer) {
        socket.emit('alert:action-error', 'Invalid Seer target');
        console.warn(
          `seer:picked-player rejected: invalid target ${targetSid}`
        );
        socket.emit('seer:pick-required');

        return;
      }

      socket.emit('seer:vision-result', target.getName(), target.getRole());
      this.segmentsManager.openSeerVision();
    });

    // Late or repeated, it is no mistake of theirs: nothing to tell them
    socket.on('seer:closed-vision', () => {
      const seer = this.game.getSpecialRolePlayer('SEER');

      if (seer?.getSocketId() === socket.id) {
        this.segmentsManager.closeSeerVision();
      }
    });
  }

  setupGuardEvents(socket: Connection) {
    socket.on('guard:picked-player', (targetSid: string) => {
      const guard = this.game.getSpecialRolePlayer('GUARD');

      if (
        !this.segmentsManager.isAwaitingAction('GUARD') ||
        !guard ||
        guard.getSocketId() !== socket.id ||
        !guard.isAlive
      ) {
        socket.emit('alert:action-error', 'Guard action is not allowed now');
        console.warn(`guard:picked-player rejected from ${socket.id}`);

        return;
      }

      const targets = this.game.getGuardTargets();
      const target = this.game.getPlayerBySocketId(targetSid);

      if (!target || !targets.some(({ socketId }) => socketId === targetSid)) {
        socket.emit('alert:action-error', 'Invalid Guard target');
        console.warn(
          `guard:picked-player rejected: invalid target ${targetSid}`
        );
        socket.emit('guard:pick-required', targets);

        return;
      }

      this.game.protectPlayer(target);
      this.segmentsManager.finishSegment();
    });
  }

  /** Whoever the guard is choosing among just left, or has a new socket ID. */
  private refreshGuardTargets() {
    if (this.segmentsManager.isAwaitingAction('GUARD')) {
      this.segmentsManager.getGameActions().guardAction();
    }
  }

  setupWerewolfEvents(socket: Connection) {
    socket.on('werewolf:player-voted', (targetPlayer: string) => {
      if (!this.isLivingWerewolfSender(socket)) {
        return;
      }

      if (!this.isValidWerewolfTarget(targetPlayer)) {
        socket.emit('alert:action-error', 'Invalid werewolf target');

        return;
      }

      this.eventsActions.handleWerewolfVote(socket.id, targetPlayer);
    });

    socket.on(
      'werewolf:player-update-vote',
      (targetPlayer: string, oldVote: string) => {
        if (!this.isLivingWerewolfSender(socket)) {
          return;
        }

        if (!this.isValidWerewolfTarget(targetPlayer)) {
          socket.emit('alert:action-error', 'Invalid werewolf target');

          return;
        }

        if (this.game.getWerewolfVoteOf(socket.id) !== oldVote) {
          socket.emit('alert:action-error', 'Vote is out of date');
          console.warn(
            `werewolf:player-update-vote rejected from ${socket.id} (stale oldVote)`
          );

          return;
        }

        this.game.handleWerewolfUpdateVote(socket.id, targetPlayer, oldVote);
        this.eventsActions.tryCompleteWerewolfVote();
      }
    );
  }

  /**
   * Sender guard for the werewolf vote events. Rejecting instead of letting
   * Game throw matters for reconnects: a client that emitted while offline
   * flushes those events from its NEW socket before `player:rejoin` lands,
   * and an unknown sender must not crash the process.
   */
  private isLivingWerewolfSender(socket: Connection) {
    if (!this.segmentsManager.isAwaitingAction('WEREWOLF')) {
      socket.emit('alert:action-error', 'Werewolf vote is not allowed now');

      return false;
    }

    const voter = this.game.getPlayerBySocketId(socket.id);

    if (!voter || !voter.isAlive || voter.role !== 'WEREWOLF') {
      socket.emit('alert:action-error', 'Werewolf vote is not allowed now');
      console.warn(
        `werewolf vote rejected from ${socket.id} (not a living werewolf)`
      );

      return false;
    }

    return true;
  }

  private isValidWerewolfTarget(targetSid: string) {
    const target = this.game.getPlayerBySocketId(targetSid);

    return !!target && target.isAlive && target.getRole() !== 'WEREWOLF';
  }

  setupWitchEvents(socket: Connection) {
    socket.on('witch:healed-player', () => {
      const witch = this.game.getSpecialRolePlayer('WITCH');

      if (
        !this.segmentsManager.isAwaitingAction('WITCH-HEAL') ||
        !witch ||
        witch.getSocketId() !== socket.id ||
        !this.game.canWitchHeal()
      ) {
        socket.emit('alert:action-error', 'Witch heal is not allowed now');
        console.warn(`witch:healed-player rejected from ${socket.id}`);

        return;
      }

      this.game.healWerewolfVictim();
      this.segmentsManager.finishSegment();
    });

    socket.on('witch:poisoned-player', (playerSid: string) => {
      const witch = this.game.getSpecialRolePlayer('WITCH');
      const target = this.game.getPlayerBySocketId(playerSid);

      if (
        !this.segmentsManager.isAwaitingAction('WITCH-POISON') ||
        !witch ||
        witch.getSocketId() !== socket.id ||
        !this.game.canWitchPoison()
      ) {
        socket.emit('alert:action-error', 'Witch poison is not allowed now');
        console.warn(`witch:poisoned-player rejected from ${socket.id}`);

        return;
      }

      if (!target?.isAlive) {
        socket.emit('alert:action-error', 'Invalid Witch target');
        console.warn(
          `witch:poisoned-player rejected: invalid target ${playerSid}`
        );
        socket.emit('witch:pick-poison-player');

        return;
      }

      this.game.witchKill(playerSid);
      this.segmentsManager.finishSegment();
    });

    socket.on('witch:skipped-heal', () => {
      const witch = this.game.getSpecialRolePlayer('WITCH');

      if (
        !this.segmentsManager.isAwaitingAction('WITCH-HEAL') ||
        !witch ||
        witch.getSocketId() !== socket.id
      ) {
        socket.emit('alert:action-error', 'Witch heal is not allowed now');
        console.warn(`witch:skipped-heal rejected from ${socket.id}`);

        return;
      }

      console.log('🧙 Witch skipped heal action');
      this.segmentsManager.finishSegment();
    });

    socket.on('witch:skipped-poison', () => {
      const witch = this.game.getSpecialRolePlayer('WITCH');

      if (
        !this.segmentsManager.isAwaitingAction('WITCH-POISON') ||
        !witch ||
        witch.getSocketId() !== socket.id
      ) {
        socket.emit('alert:action-error', 'Witch poison is not allowed now');
        console.warn(`witch:skipped-poison rejected from ${socket.id}`);

        return;
      }

      console.log('🧙 Witch skipped poison action');
      this.segmentsManager.finishSegment();
    });
  }

  setupDayVoteEvents(socket: Connection) {
    socket.on('day:player-voted', (targetPlayer: string) => {
      if (
        !this.segmentsManager.isCurrentSegment('DAY') ||
        !this.segmentsManager.getGameActions().isDayVotingOpen()
      ) {
        socket.emit('alert:action-error', 'Day vote is not allowed now');

        return;
      }

      const voter = this.game.getPlayerBySocketId(socket.id);

      if (voter?.canVoteByDay && !this.game.mayVote(voter)) {
        socket.emit('alert:action-error', 'Not one of the chosen voters');

        return;
      }

      this.handleDayVote(socket, targetPlayer).catch((error) => {
        this.game.record.failed('day vote failed', error);
      });
    });

    socket.on('day:ready-for-night', () => {
      const player = this.game.getPlayerBySocketId(socket.id);

      if (player) {
        this.eventsActions.submitReadyForNight(player);
      }
    });
  }

  private async handleDayVote(socket: Connection, targetSid: string) {
    if (await this.eventsActions.handleDayVote(socket.id, targetSid)) {
      return;
    }

    // Their target died meanwhile: ask again, or the vote waits on them
    const stillVoting = this.game.getPlayerBySocketId(socket.id);

    if (stillVoting && this.game.mayVote(stillVoting)) {
      socket.emit('alert:action-error', 'Invalid vote target');
      socket.emit('day:voting-phase-start');
    }
  }

  setupHunterEvents(socket: Connection) {
    socket.on('hunter:killed-player', (targetSid: string) => {
      const hunter = this.game.getSpecialRolePlayer('HUNTER');

      if (!hunter || hunter.getSocketId() !== socket.id) {
        console.warn(
          `hunter:killed-player rejected from ${socket.id} (not hunter)`
        );

        return;
      }

      const targets = this.game.getHunterTargets();

      if (!targets.some((target) => target.socketId === targetSid)) {
        console.warn(
          `hunter:killed-player rejected: invalid target ${targetSid}`
        );
        socket.emit('alert:action-error', 'Invalid Hunter target');

        if (this.eventsActions.hasPendingHunterPick()) {
          socket.emit('hunter:pick-required', targets);
        }

        return;
      }

      if (!this.eventsActions.submitHunterPick(targetSid)) {
        socket.emit('alert:action-error', 'Hunter pick is not allowed now');
        console.warn(
          `hunter pick for ${targetSid} received but no resolution is waiting`
        );
      }
    });
  }

  setupCaptainEvents(socket: Connection) {
    socket.on('captain:picked-player', (targetSid) => {
      const captain = this.game.getPlayerBySocketId(socket.id);
      const targets = captain && this.eventsActions.getCaptainTargets(captain);

      if (!targets) {
        socket.emit('alert:action-error', 'Captain pick is not allowed now');
        console.warn(`captain:picked-player rejected from ${socket.id}`);

        return;
      }

      if (!this.eventsActions.submitCaptainPick(targetSid)) {
        socket.emit('alert:action-error', 'Invalid Captain target');
        console.warn(
          `captain:picked-player rejected: invalid target ${targetSid}`
        );
        socket.emit('captain:pick-required', targets);
      }
    });
  }

  setupScapegoatEvents(socket: Connection) {
    socket.on('scapegoat:picked-voters', (voterSids) => {
      const scapegoat = this.game.getPlayerBySocketId(socket.id);

      const targets =
        scapegoat && this.eventsActions.getScapegoatTargets(scapegoat);

      if (!targets) {
        socket.emit('alert:action-error', 'Scapegoat pick is not allowed now');
        console.warn(`scapegoat:picked-voters rejected from ${socket.id}`);

        return;
      }

      if (
        !isTextList(voterSids) ||
        !this.eventsActions.submitScapegoatPick(voterSids)
      ) {
        socket.emit('alert:action-error', 'Invalid Scapegoat pick');
        console.warn(
          `scapegoat:picked-voters rejected from ${socket.id} (bad payload)`
        );
        socket.emit('scapegoat:pick-required', targets);
      }
    });
  }

  setupMockEvents(socket: Connection) {
    socket.on('admin:mock-hunter-event', () => {
      const mockScenario = new MockScenario(
        this.game,
        this.segmentsManager,
        this.io,
        this.eventsActions
      );

      mockScenario.runWerewolfKillHunter();
    });

    socket.on('admin:mock-lover-event', () => {
      const mockScenario = new MockScenario(
        this.game,
        this.segmentsManager,
        this.io,
        this.eventsActions
      );

      mockScenario.runWerewolfKillLover();
    });

    socket.on('admin:mock-lover-second-hunter-event', () => {
      const mockScenario = new MockScenario(
        this.game,
        this.segmentsManager,
        this.io,
        this.eventsActions
      );

      mockScenario.runWerewolfKillLoverSecondIsHunter();
    });

    socket.on('admin:mock-lover-is-hunter-event', () => {
      const mockScenario = new MockScenario(
        this.game,
        this.segmentsManager,
        this.io,
        this.eventsActions
      );

      mockScenario.runWerewolfKillLoverWhoIsHunter();
    });

    socket.on('admin:mock-day-vote-hunter-event', () => {
      const mockScenario = new MockScenario(
        this.game,
        this.segmentsManager,
        this.io,
        this.eventsActions
      );

      mockScenario.runDayVoteKillHunter();
    });

    socket.on('admin:mock-day-vote-lover-event', () => {
      const mockScenario = new MockScenario(
        this.game,
        this.segmentsManager,
        this.io,
        this.eventsActions
      );

      mockScenario.runDayVoteKillLover();
    });

    socket.on('admin:mock-day-vote-lover-is-hunter-event', () => {
      const mockScenario = new MockScenario(
        this.game,
        this.segmentsManager,
        this.io,
        this.eventsActions
      );

      mockScenario.runDayVoteKillLoverWhoIsHunter();
    });

    socket.on('admin:mock-day-vote-lover-second-hunter-event', () => {
      const mockScenario = new MockScenario(
        this.game,
        this.segmentsManager,
        this.io,
        this.eventsActions
      );

      mockScenario.runDayVoteKillLoverSecondIsHunter();
    });

    socket.on('admin:mock-hunter-revenge-kills-lover', () => {
      const mockScenario = new MockScenario(
        this.game,
        this.segmentsManager,
        this.io,
        this.eventsActions
      );

      mockScenario.runHunterRevengeKillsLover();
    });
  }

  /**
   * A socket dropped. The player keeps their seat for a grace period: in
   * the lobby they lose it when it expires; during a game they are not
   * required for phase completion while gone, and only when the grace
   * expires does the disconnect count as a death.
   */
  private handleTransportDisconnect(socketId: string) {
    const player = this.game.markDisconnected(socketId);

    if (!player) {
      return;
    }

    if (!this.segmentsManager.hasStarted()) {
      console.log(`Player ${player.getName()} dropped from the lobby`);
      // Their seat shows as reconnecting, and another player hosts meanwhile
      this.io.emit('lobby:players-list', ...this.lobbyState());
      this.startGrace(player, resolveLobbyGraceMs(), () =>
        this.leaveLobby(player)
      );

      return;
    }

    // Of the dead, only the hunter may still be waited on, for his last shot
    if (
      this.segmentsManager.hasFinished() ||
      (!player.isAlive && player.role !== 'HUNTER')
    ) {
      return;
    }

    console.log(
      `Player ${player.getName()} (${socketId}) disconnected — grace period started`
    );

    // Their absence may be exactly what completes the current phase
    this.reevaluatePhaseCompletion();
    this.startGrace(player, resolveDisconnectGraceMs(), () =>
      this.expireGrace(player)
    );
  }

  /** Calls `onExpiry` unless `player` reconnects within `graceMs`. */
  private startGrace(player: Player, graceMs: number, onExpiry: () => void) {
    this.clearGraceTimer(player.sessionToken);

    if (!Number.isFinite(graceMs) || graceMs <= 0) {
      onExpiry();

      return;
    }

    const timer = setTimeout(() => {
      this.graceTimers.delete(player.sessionToken);
      onExpiry();
    }, graceMs);

    timer.unref?.();
    this.graceTimers.set(player.sessionToken, timer);
  }

  /** Frees a lobby seat. */
  private leaveLobby(player: Player) {
    this.clearGraceTimer(player.sessionToken);
    this.game.removePlayer(player.getSocketId());
    this.io.emit('lobby:player-died', player.getSocketId());
    // The full lobby too: if the host left, the next player took over
    this.io.emit('lobby:players-list', ...this.lobbyState());
    console.log(`Player ${player.getName()} left the lobby`);
  }

  /** The grace ran out: the disconnect now counts as a death. */
  private expireGrace(player: Player) {
    if (player.isConnected || this.segmentsManager.hasFinished()) {
      return;
    }

    if (!player.isAlive) {
      player.hasLeft = true;
      this.giveUpShotOf(player);

      return;
    }

    console.log(
      `Grace period expired for ${player.getName()} — treating as death`
    );
    this.game.handleDisconnect(player.getSocketId());
    this.giveUpShotAtNobody();

    // Before the dawn reveals the night's deaths, this one joins them
    if (
      this.segmentsManager.isCurrentSegment('DAY') &&
      this.segmentsManager.getGameActions().isNightRevealed()
    ) {
      this.handleDayDeparture(player);

      return;
    }

    this.game.recordNightDeparture(player);
    this.giveUpShotOf(player);

    // Unless deaths are still queued for dawn, this may decide the game
    if (this.segmentsManager.isGameOver()) {
      return;
    }

    // Once they agreed, the night has moved on without this vote. Nor is there
    // a choice to make when nobody is left to devour
    if (
      this.segmentsManager.isAwaitingAction('WEREWOLF') &&
      this.game.canWerewolvesHunt()
    ) {
      this.askVotersAgain(player, 'werewolf:pick-required');
    }

    this.reevaluatePhaseCompletion();
    this.refreshGuardTargets();
  }

  /** Nothing else ends the wait for the last shot of a hunter who left. */
  private giveUpShotOf(player: Player) {
    if (player.role === 'HUNTER') {
      this.eventsActions.giveUpHunterPick();
    }
  }

  /** Nor for a hunter still choosing when the last of his targets leaves. */
  private giveUpShotAtNobody() {
    if (this.game.getHunterTargets().length === 0) {
      this.eventsActions.giveUpHunterPick();
    }
  }

  private handleDayDeparture(player: Player) {
    // A lover who left first may have queued their grief for the next dawn
    this.game.removePendingDeath(player.getSocketId());
    this.game.announceDayDeath(player, 'LEFT_GAME');

    // The captain and the scapegoat take their time: they need not choose for
    // a village that has just won or lost without it
    if (
      (this.eventsActions.isCaptainDeciding() ||
        this.eventsActions.isScapegoatChoosing()) &&
      this.segmentsManager.isGameOver()
    ) {
      return;
    }

    this.eventsActions.refreshCaptainDecision();
    this.eventsActions.refreshScapegoatChoice();
    this.askVotersAgain(player, 'day:voting-phase-start');
    this.eventsActions.resolveDayDeparture(player).catch((error) => {
      this.game.record.failed('resolving a departure failed', error);
    });
  }

  /** Whoever voted for a player who just left must pick someone else. */
  private askVotersAgain(
    target: Player,
    prompt: 'werewolf:pick-required' | 'day:voting-phase-start'
  ) {
    for (const voterSid of this.game.removeVotesAgainst(target.getSocketId())) {
      this.io.to(voterSid).emit(prompt);
    }
  }

  private clearGraceTimer(sessionToken: string) {
    const timer = this.graceTimers.get(sessionToken);

    if (timer) {
      clearTimeout(timer);
      this.graceTimers.delete(sessionToken);
    }
  }

  /**
   * A player just left the required set (disconnected or died): the phase
   * they were being waited on for may now be complete. The segment deadline
   * remains the last-resort fallback for anything not handled here.
   */
  private reevaluatePhaseCompletion() {
    const phase = this.segmentsManager.getCurrentSegmentType();

    switch (phase) {
      case 'WEREWOLF':
        if (!this.game.canWerewolvesHunt()) {
          // Only until dawn settles the deaths still queued: then the
          // game is over
          this.segmentsManager.finishSegment();
        } else if (
          this.segmentsManager.isAwaitingAction(phase) &&
          !this.eventsActions.tryCompleteWerewolfVote()
        ) {
          // A vote that no longer counts may have gone with them
          this.segmentsManager.getGameActions().broadcastWerewolfVotes();
        }

        break;

      case 'CUPID':
        // Nobody is left to pick: the couple is drawn as on a timeout
        if (!this.game.getSpecialRolePlayer('CUPID')?.isAlive) {
          this.segmentsManager.giveUpOnSegment();
        }

        break;

      case 'LOVERS':
        this.finishLoversOnceAcknowledged();
        break;

      case 'DAY':
        this.eventsActions.refreshNightWait();
        this.eventsActions.tryCompleteDayVote().catch((error) => {
          this.game.record.failed(
            'day vote completion after disconnect failed',
            error
          );
        });
        break;

      case 'WITCH-HEAL':
      case 'WITCH-POISON': {
        // Only a dead witch skips the phase; one merely in her grace period
        // may still come back and act before the segment deadline
        const witch = this.game.getSpecialRolePlayer('WITCH');

        if (!witch?.isAlive) {
          this.segmentsManager.finishSegment();
        }

        break;
      }

      case 'SEER': {
        const seer = this.game.getSpecialRolePlayer('SEER');

        if (!seer?.isAlive) {
          this.segmentsManager.finishSegment();
        }

        break;
      }

      case 'GUARD': {
        const guard = this.game.getSpecialRolePlayer('GUARD');

        if (!guard?.isAlive) {
          this.segmentsManager.finishSegment();
        }

        break;
      }

      default:
        break;
    }
  }

  /**
   * Everything a reconnecting player is allowed to know, including the
   * action they still owe the current phase. Never contains another
   * player's role or private state.
   */
  buildSnapshotFor(player: Player): PlayerGameSnapshot {
    const phase = this.segmentsManager.getCurrentSegmentType();

    const self = player.role
      ? {
          type: 'game' as const,
          name: player.getName(),
          socketId: player.getSocketId(),
          sessionToken: player.sessionToken,
          isAlive: player.isAlive,
          role: player.getRole(),
        }
      : player.getWaitingRoomData();

    const partner = this.game.isPlayerLover(player)
      ? this.game.getPartner(player)
      : undefined;

    const gameResult = this.game.getLastGameResult();

    const snapshot: PlayerGameSnapshot = {
      phase,
      players: this.game.getRosterForClient(),
      self,
      settings: this.settings,
    };

    if (partner) {
      snapshot.loverName = partner.getName();
    }

    if (phase === 'FINISHED' && gameResult) {
      snapshot.gameResult = gameResult;
      snapshot.didWin = this.game.hasWon(player);
    }

    const news = this.game.getNewsFor(player);

    if (news) {
      snapshot.news = news;
    }

    if (this.game.getCaptain() === player) {
      snapshot.isCaptain = true;
    }

    if (this.game.isPowerLossKnown()) {
      snapshot.arePowersLost = true;
    }

    if (this.game.knowsSpareLifeIsLost(player)) {
      snapshot.isSpareLifeLost = true;
    }

    const pardonedIdiot = this.game.getPardonedIdiot();

    if (pardonedIdiot) {
      snapshot.pardonedIdiotName = pardonedIdiot.getName();
    }

    const nightWaitsFor = this.eventsActions.getNightWaitNames();

    if (nightWaitsFor) {
      snapshot.nightWaitsFor = nightWaitsFor;
    }

    const countdown = this.buildCountdown(phase);

    if (countdown) {
      snapshot.countdown = countdown;
    }

    const pendingPrompt = this.resolvePendingPrompt(player, phase);

    if (pendingPrompt) {
      snapshot.pendingPrompt = pendingPrompt;
    }

    return snapshot;
  }

  private buildCountdown(phase: GamePhase): Countdown | undefined {
    const gameActions = this.segmentsManager.getGameActions();

    if (phase === 'DAY' && gameActions.isDiscussionActive()) {
      return {
        phase: 'DAY-DISCUSSION',
        remainingMs: gameActions.getDiscussionRemainingMs(),
      };
    }

    const remainingMs = this.segmentsManager.getRemainingDeadlineMs();

    if (remainingMs === null || phase === 'LOBBY' || phase === 'FINISHED') {
      return undefined;
    }

    return { phase, remainingMs };
  }

  private resolvePendingPrompt(
    player: Player,
    phase: GamePhase
  ): PendingPrompt | undefined {
    // The one action of the dead: a hunter voted out picks his target after
    // his own death
    if (!player.isAlive) {
      return this.hunterPrompt(player);
    }

    // An intro still playing will prompt them itself; a segment that ended
    // has nothing left to ask
    if (phase !== 'DAY' && !this.isAwaitingAction(phase)) {
      return;
    }

    switch (phase) {
      case 'CUPID':
        return this.cupidPrompt(player);
      case 'LOVERS':
        return this.loversPrompt(player);
      case 'SEER':
        return player.role === 'SEER' ? { kind: 'SEER' } : undefined;
      case 'GUARD':
        return player.role === 'GUARD'
          ? { kind: 'GUARD', targets: this.game.getGuardTargets() }
          : undefined;
      case 'WEREWOLF':
        return player.role === 'WEREWOLF'
          ? { kind: 'WEREWOLF', targets: this.game.getVillagersList() }
          : undefined;
      case 'WITCH-HEAL':
        return this.witchHealPrompt(player);
      case 'WITCH-POISON':
        return player.role === 'WITCH' && this.game.canWitchPoison()
          ? { kind: 'WITCH-POISON' }
          : undefined;
      case 'DAY':
        return this.dayPrompt(player);
      case 'HUNTER':
        return this.hunterPrompt(player);
      default:
        return;
    }
  }

  private isAwaitingAction(phase: GamePhase) {
    return (
      phase !== 'LOBBY' &&
      phase !== 'FINISHED' &&
      this.segmentsManager.isAwaitingAction(phase)
    );
  }

  private cupidPrompt(player: Player): PendingPrompt | undefined {
    const cupid = this.game.getSpecialRolePlayer('CUPID');

    return cupid === player && this.game.getLovers().length === 0
      ? { kind: 'CUPID' }
      : undefined;
  }

  private loversPrompt(player: Player): PendingPrompt | undefined {
    if (!this.owesLoverAck(player)) {
      return;
    }

    const partner = this.game.getPartner(player);

    return partner
      ? { kind: 'LOVERS', partnerName: partner.getName() }
      : undefined;
  }

  private witchHealPrompt(player: Player): PendingPrompt | undefined {
    const victimSid = this.game.getWerewolfVictimSid();

    if (player.role !== 'WITCH' || !this.game.canWitchHeal() || !victimSid) {
      return;
    }

    const victim = this.game.getPlayerBySocketId(victimSid);

    return {
      kind: 'WITCH-HEAL',
      victimSid,
      victimName: victim?.getName() ?? victimSid,
    };
  }

  private dayPrompt(player: Player): PendingPrompt | undefined {
    // Both death-chain resolutions pause for the hunter inside the DAY
    // segment; a reconnecting hunter must get his pick back, not a vote
    const hunterPrompt = this.hunterPrompt(player);

    if (hunterPrompt) {
      return hunterPrompt;
    }

    const captainTargets = this.eventsActions.getCaptainTargets(player);

    if (captainTargets) {
      return { kind: 'CAPTAIN', targets: captainTargets };
    }

    const scapegoatTargets = this.eventsActions.getScapegoatTargets(player);

    if (scapegoatTargets) {
      return { kind: 'SCAPEGOAT', targets: scapegoatTargets };
    }

    if (
      !this.segmentsManager.getGameActions().isDayVotingOpen() ||
      !this.game.mayVote(player)
    ) {
      return;
    }

    return !player.canVoteByDay ||
      this.game.hasPlayerDayVoted(player.getSocketId())
      ? undefined
      : { kind: 'DAY-VOTE' };
  }

  private hunterPrompt(player: Player): PendingPrompt | undefined {
    return player.role === 'HUNTER' && this.eventsActions.hasPendingHunterPick()
      ? { kind: 'HUNTER', targets: this.game.getHunterTargets() }
      : undefined;
  }

  /**
   * In-place reset of all per-game state, keeping every socket handler and
   * handler object alive. Used by the phone play-again flow and the keyboard
   * `r` shortcut. Players are removed so everyone goes through the join flow
   * again — clients are told via `game:restarted` to return to the lobby.
   */
  resetGame() {
    this.game.record.note('NEW LOBBY, the last game is over or abandoned');
    this.game.resetForNewGame();
    this.game.removeAllPlayers();
    this.segmentsManager.resetForNewGame();
    this.loverAcks.clear();
    // The next game may have more or fewer players: its host starts it by hand
    this.settings = { ...this.settings, expectedPlayers: null };

    for (const timer of this.graceTimers.values()) {
      clearTimeout(timer);
    }

    this.graceTimers.clear();
    this.io.emit('game:restarted');
  }
}
