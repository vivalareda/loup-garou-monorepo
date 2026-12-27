import {
  type Countdown,
  type GamePhase,
  isValidPlayerCount,
  type PendingPrompt,
  type PlayerGameSnapshot,
} from '@repo/types';
import { Schema } from 'effect';
import { resolvePlayerCount } from '@/config';
import type { Game } from '@/core/game';
import type { Player } from '@/core/player';
import { MockScenario } from '@/segments/mock-scenario';
import type { SegmentsManager } from '@/segments/segments-manager';
import type { Connection, ConnectionHost } from '@/server/connection';
import type { EventsActions } from '@/server/events-actions';

/** Wire payloads are not validated, so a join name may not be text at all. */
const isText = Schema.is(Schema.String);
const isTextList = Schema.is(Schema.Array(Schema.String));

/** A duration from the env var `name`, or `defaultMs` when it is not set. */
function resolveMs(name: string, defaultMs: number) {
  const raw = process.env[name];

  return raw === undefined || raw === '' ? defaultMs : Number(raw);
}

/**
 * How long a disconnected player keeps their seat before the game treats
 * the disconnect as a death (same consequences as before: votes cleared,
 * a lover's partner grieves). Long enough to cover a locked phone or an
 * app hop, the heartbeat noticing a dead socket (the host's 45s idle
 * timeout), and the client's reconnect backoff (capped at 5s, see
 * @repo/realtime).
 */
const resolveDisconnectGraceMs = () => resolveMs('DISCONNECT_GRACE_MS', 90_000);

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
  /** The game starts once this many players joined; the host may change it. */
  private requiredPlayerCount = resolvePlayerCount();
  /** The lovers who closed their alert, however their phones reconnected. */
  private readonly loverAcks = new Set<Player>();
  /** Grace timers for disconnected players, keyed by session token. */
  private readonly graceTimers = new Map<string, NodeJS.Timeout>();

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
      socket.on('player:join', (name: string) => {
        this.handlePlayerJoin(socket, name);
      });

      socket.on('lobby:set-player-count', (count: number) => {
        this.handleSetPlayerCount(socket, count);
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
      this.setupWerewolfEvents(socket);
      this.setupWitchEvents(socket);
      this.setupDayVoteEvents(socket);
      this.setupHunterEvents(socket);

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
      this.game.assignRandomRoles();
      this.game.alertPlayersOfRoles();
      this.sendWerewolfTargets();
      this.segmentsManager.startGame();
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

  private handlePlayerJoin(socket: Connection, name: string) {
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
      if (this.reclaimSeatByName(trimmedName, socket)) {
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
    if (this.reclaimSeatByName(trimmedName, socket)) {
      return;
    }

    if (this.game.getPlayerList().size >= this.requiredPlayerCount) {
      socket.emit('lobby:join-rejected', 'Game is full');

      return;
    }

    // Unique names keep the reclaim-seat-by-name recovery unambiguous
    if (this.isNameTaken(trimmedName)) {
      socket.emit('lobby:join-rejected', 'Name already taken');

      return;
    }

    const player = this.game.addPlayer(trimmedName, socket.id);
    socket.emit('lobby:player-data', player.getWaitingRoomData());
    socket.broadcast.emit(
      'lobby:update-players-list',
      player.getPlayerForClient()
    );
    console.log(
      `Player joined: ${trimmedName} (ID: ${socket.id}), player count: ${this.game.getPlayerList()}`
    );

    this.startIfFull();
  }

  /**
   * The lobby's host (its earliest joined player) sets how many players
   * the game starts at: within MIN/MAX_PLAYER_COUNT and never below the
   * players already in. Reaching it starts the game at once, so setting
   * the count to the current headcount is how the host starts early.
   */
  private handleSetPlayerCount(socket: Connection, count: number) {
    const rejection = this.playerCountRejection(socket.id, count);

    if (rejection) {
      socket.emit('alert:action-error', rejection);

      return;
    }

    console.log(`👥 Host set the player count to ${count}`);
    this.requiredPlayerCount = count;
    this.io.emit('lobby:players-list', ...this.lobbyState());
    this.startIfFull();
  }

  private playerCountRejection(senderSid: string, count: number) {
    if (this.segmentsManager.hasStarted()) {
      return 'Game already started';
    }

    if (this.game.getHost()?.getSocketId() !== senderSid) {
      return 'Only the host can change the player count';
    }

    if (!isValidPlayerCount(count)) {
      return 'Invalid player count';
    }

    if (count < this.game.getPlayerList().size) {
      return 'More players have already joined';
    }

    return null;
  }

  /** `lobby:players-list`'s arguments: roster, required count and host. */
  private lobbyState() {
    return [
      this.game.getClientPlayerList(),
      this.requiredPlayerCount,
      this.game.getHost()?.getSocketId() ?? null,
    ] as const;
  }

  /**
   * Deals the roles and starts the game once the lobby is full. A player
   * whose connection is down would miss their role and first turn: the
   * game waits for them to come back or lose their seat.
   */
  private startIfFull() {
    if (
      this.segmentsManager.hasStarted() ||
      this.game.getPlayerList().size !== this.requiredPlayerCount ||
      !this.game.isEveryoneConnected()
    ) {
      return;
    }

    this.game.assignRoles();
    this.game.alertPlayersOfRoles();
    this.sendWerewolfTargets();
    this.segmentsManager.startGame();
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
  private reclaimSeatByName(name: string, socket: Connection) {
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

    // A wolf coming back mid-vote also needs the current tallies
    if (
      this.segmentsManager.isCurrentSegment('WEREWOLF') &&
      player.role === 'WEREWOLF'
    ) {
      this.segmentsManager.getGameActions().broadcastWerewolfVotes();
    }

    // The lobby may have been waiting for exactly this player
    this.startIfFull();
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
      this.segmentsManager.finishSegment();
    });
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

      this.handleDayVote(socket, targetPlayer).catch((error) => {
        console.error('day vote failed:', error);
      });
    });

    socket.on('day:start-vote', () => {
      const gameActions = this.segmentsManager.getGameActions();
      const player = this.game.getPlayerBySocketId(socket.id);

      if (
        !player?.isAlive ||
        !this.segmentsManager.isCurrentSegment('DAY') ||
        !gameActions.isDiscussionActive()
      ) {
        socket.emit('alert:action-error', 'Cannot start the vote now');

        return;
      }

      console.log(`☀ ${player.getName()} ended the discussion early`);
      gameActions.startDayVote();
    });
  }

  private async handleDayVote(socket: Connection, targetSid: string) {
    if (await this.eventsActions.handleDayVote(socket.id, targetSid)) {
      return;
    }

    // Their target died meanwhile: ask again, or the vote waits on them
    if (this.game.getPlayerBySocketId(socket.id)?.isAlive) {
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

  /** Frees a lobby seat; the game may now be waiting for one more player. */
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

    this.askVotersAgain(player, 'werewolf:pick-required');
    this.reevaluatePhaseCompletion();
  }

  /** Nothing else ends the wait for the last shot of a hunter who left. */
  private giveUpShotOf(player: Player) {
    if (player.role === 'HUNTER') {
      this.eventsActions.giveUpHunterPick();
    }
  }

  private handleDayDeparture(player: Player) {
    // A lover who left first may have queued their grief for the next dawn
    this.game.removePendingDeath(player.getSocketId());
    this.game.announceDayDeath(player, 'LEFT_GAME');
    this.askVotersAgain(player, 'day:voting-phase-start');
    this.eventsActions.resolveDayDeparture(player).catch((error) => {
      console.error('resolving a departure failed:', error);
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
        if (this.game.getLivingWerewolves().length === 0) {
          // Only until dawn settles the deaths still queued: then the
          // village has won
          this.segmentsManager.finishSegment();
        } else if (this.segmentsManager.isAwaitingAction(phase)) {
          this.eventsActions.tryCompleteWerewolfVote();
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
        this.eventsActions.tryCompleteDayVote().catch((error) => {
          console.error('day vote completion after disconnect failed:', error);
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
    };

    if (partner) {
      snapshot.loverName = partner.getName();
    }

    if (phase === 'FINISHED' && gameResult) {
      snapshot.gameResult = gameResult;
      snapshot.didWin = this.game.hasWon(player);
    }

    const news = this.game.getNews();

    if (news) {
      snapshot.news = news;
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
    const discussionMs = this.segmentsManager
      .getGameActions()
      .getDiscussionRemainingMs();

    if (phase === 'DAY' && discussionMs !== null) {
      return { phase: 'DAY-DISCUSSION', remainingMs: discussionMs };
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

    if (!this.segmentsManager.getGameActions().isDayVotingOpen()) {
      return;
    }

    return this.game.hasPlayerDayVoted(player.getSocketId())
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
    this.game.resetForNewGame();
    this.game.removeAllPlayers();
    this.segmentsManager.resetForNewGame();
    this.loverAcks.clear();

    for (const timer of this.graceTimers.values()) {
      clearTimeout(timer);
    }

    this.graceTimers.clear();
    this.io.emit('game:restarted');
  }
}
