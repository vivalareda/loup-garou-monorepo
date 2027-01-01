import type {
  DeathCause,
  DeathInfo,
  GameEndResult,
  LobbyPlayer,
  PlayerListItem,
  Role,
  VillageNews,
  VoteBoard,
  VoteLimit,
  WerewolvesVoters,
  WerewolvesVoteState,
  WinningFaction,
} from '@repo/types';
import type { DeathManager } from '@/core/death-manager';
import { GameRecord } from '@/core/game-record';
import { Player } from '@/core/player';
import { Lovers } from '@/core/lovers';
import { VotePool } from '@/core/vote-pool';
import { checkWinner } from '@/core/win-conditions';
import { buildRolesList } from '@/core/role-assignment';
import type { Broadcaster } from '@/server/broadcaster';

export type DayVoteResult =
  | { kind: 'elimination'; player: Player }
  | { kind: 'tie'; tiedPlayers: Player[] };

/** A night's death as told to the others: how they died stays secret. */
const withoutCause = ({
  playerId,
  playerName,
  timestamp,
}: DeathInfo): DeathInfo => ({ playerId, playerName, timestamp });

const noNews = (): VillageNews => ({
  nightDeaths: [],
  dayDeaths: [],
  dayVoteTie: [],
});

/** The deaths of the Ancien that cost the villagers their powers. */
const COSTS_POWERS: Record<DeathCause, boolean> = {
  DAY_VOTE: true,
  WITCH_POISON: true,
  HUNTER_REVENGE: true,
  WEREWOLVES: false,
  PARTNER_SUICIDE: false,
  LEFT_GAME: false,
  SCAPEGOAT: false,
};

/** A player in the game's record: "Jade (WEREWOLF)". */
const withRole = (player: Player) => `${player.getName()} (${player.role})`;

export class Game {
  private readonly io: Broadcaster;
  /** Everything that happened, for whoever has to explain it afterwards. */
  readonly record: GameRecord;
  /** Keyed by socket ID, in join order (see `rekeyPlayer`). */
  private readonly players: Map<string, Player>;
  private readonly specialRolePlayers: Map<Role, Player> = new Map();
  private readonly deathManager: DeathManager;
  private readonly lovers: Lovers = new Lovers();
  private readonly werewolfVotes: VotePool = new VotePool();
  private readonly dayVotes: VotePool = new VotePool();
  /** Whether this game is played with a captain (see `nameCaptain`). */
  private isCaptainWanted = false;
  private captain: Player | null = null;
  /** Whom the guard protects from the werewolves tonight. */
  private protectedPlayer: Player | null = null;
  /** Whom they protected last night, and may not protect tonight. */
  private lastProtectedPlayer: Player | null = null;
  /** Who alone may vote on `day`, as the scapegoat chose. */
  private chosenVoters: { day: VoteLimit['day']; voters: Player[] } | null =
    null;
  private witchHasHealPotion = true;
  private witchHasPoisonPotion = true;
  /** The Ancien's one spare life against the werewolves. */
  private elderHasSpareLife = true;
  /** They know that it is gone: not before the dawn is told. */
  private isSpareLifeLossTold = false;
  /** The Ancien whose death cost the villagers their powers (see `arePowersLost`). */
  private fallenElder: Player | null = null;
  private isPowerLossAnnounced = false;
  /** The reveal payload of the finished game, kept for reconnect snapshots. */
  private lastGameResult: GameEndResult | null = null;
  /** What the village was told since the last dawn; none at night. */
  private news: VillageNews | null = null;
  /** Injectable for tests that need deterministic role assignment. */
  private readonly shuffleRoles: (roles: Role[]) => Role[];

  availableRoles: Role[] = [];

  constructor(
    io: Broadcaster,
    deathManager: DeathManager,
    options?: {
      shuffleRoles?: (roles: Role[]) => Role[];
      record?: GameRecord;
    }
  ) {
    this.io = io;
    this.record = options?.record ?? new GameRecord();
    this.deathManager = deathManager;
    this.players = new Map<string, Player>();
    this.shuffleRoles =
      options?.shuffleRoles ?? ((items) => this.shuffleArray(items));
  }

  addPlayer(name: string, sid: string) {
    const existing = this.players.get(sid);

    if (existing) {
      return existing;
    }

    const player = new Player(name, sid, this.io);
    this.players.set(sid, player);
    this.record.seat(sid, name);
    console.log(
      `new players list: ${JSON.stringify(Array.from(this.players.keys()))}`
    );

    return player;
  }

  resetForNewGame() {
    this.specialRolePlayers.clear();
    this.deathManager.reset();
    this.lovers.clear();
    this.werewolfVotes.clear();
    this.dayVotes.clear();
    this.isCaptainWanted = false;
    this.captain = null;
    this.chosenVoters = null;
    this.availableRoles = [];
    this.protectedPlayer = null;
    this.lastProtectedPlayer = null;
    this.witchHasHealPotion = true;
    this.witchHasPoisonPotion = true;
    this.elderHasSpareLife = true;
    this.isSpareLifeLossTold = false;
    this.fallenElder = null;
    this.isPowerLossAnnounced = false;
    this.lastGameResult = null;
    this.news = null;

    for (const player of this.players.values()) {
      player.role = null;
      player.isAlive = true;
      player.hasLeft = false;
      player.isPardoned = false;
    }
  }

  /** Full lobby reset: everyone must join again (phone-triggered restart). */
  removeAllPlayers() {
    this.players.clear();
  }

  /**
   * The lobby's host: the earliest joined player whose connection is up
   * (someone must be able to start the game), else the earliest joined.
   */
  getHost(): Player | undefined {
    const players = Array.from(this.players.values());

    return players.find((player) => player.isConnected) ?? players[0];
  }

  /** The living players as clients list them (everyone, in the lobby). */
  getClientPlayerList(): LobbyPlayer[] {
    return this.getAlivePlayers().map((player) => {
      const listed: LobbyPlayer = player.getPlayerForClient();

      if (!player.isConnected) {
        listed.isDisconnected = true;
      }

      return listed;
    });
  }

  isEveryoneConnected() {
    return Array.from(this.players.values()).every(
      (player) => player.isConnected
    );
  }

  isAnyoneConnected() {
    return Array.from(this.players.values()).some(
      (player) => player.isConnected
    );
  }

  /** Public roster for snapshots: names, socket IDs, and alive state only. */
  getRosterForClient() {
    return Array.from(this.players.values()).map((player) => ({
      name: player.getName(),
      socketId: player.getSocketId(),
      isAlive: player.isAlive,
    }));
  }

  /** Remove a player entirely (lobby leave before the game starts). */
  removePlayer(socketId: string) {
    return this.players.delete(socketId);
  }

  getPlayerBySessionToken(sessionToken: string) {
    return Array.from(this.players.values()).find(
      (player) => player.sessionToken === sessionToken
    );
  }

  reconnectPlayer(sessionToken: string, newSocketId: string) {
    const player = this.getPlayerBySessionToken(sessionToken);

    if (!player) {
      return null;
    }

    const oldSocketId = player.getSocketId();
    this.rekeyPlayer(oldSocketId, newSocketId);
    player.setSocketId(newSocketId);
    player.isConnected = true;
    this.remapSocketId(oldSocketId, newSocketId);
    this.record.seat(newSocketId, player.getName());
    this.record.note('reconnected', player.getName());

    return player;
  }

  /**
   * Moves a player to a new socket ID in place: `players` stays in join
   * order, which the lobby relies on (its host is the earliest joined).
   */
  private rekeyPlayer(oldSid: string, newSid: string) {
    if (oldSid === newSid) {
      return;
    }

    const entries = Array.from(this.players.entries());
    this.players.clear();

    for (const [sid, player] of entries) {
      this.players.set(sid === oldSid ? newSid : sid, player);
    }
  }

  /**
   * Socket IDs are (still) the working player identity, so every structure
   * keyed by or holding one must follow a reconnecting player to their new
   * socket, or their past votes/pending deaths would dangle forever.
   */
  private remapSocketId(oldSid: string, newSid: string) {
    if (oldSid === newSid) {
      return;
    }

    this.werewolfVotes.remapSocketId(oldSid, newSid);
    this.dayVotes.remapSocketId(oldSid, newSid);
    this.deathManager.remapSocketId(oldSid, newSid);
  }

  /**
   * Transport dropped: the player enters their grace period. They are no
   * longer required for phase completion, but nothing is killed or cleared
   * yet — a reconnect within the grace fully restores them.
   */
  markDisconnected(socketId: string) {
    const player = this.players.get(socketId);

    if (!player) {
      return null;
    }

    player.isConnected = false;

    return player;
  }

  initRolesList(
    chosenWerewolves: number | null = null,
    optionalRoles: readonly Role[] = []
  ) {
    this.availableRoles = buildRolesList(
      this.players.size,
      chosenWerewolves,
      optionalRoles
    );
  }

  getPlayerList() {
    return this.players;
  }

  getVillagersList() {
    // Living villagers only: this is the werewolves' target list
    const villagersList = this.deathManager.getTeamVillagers();
    const villagers: PlayerListItem[] = [];

    for (const player of villagersList) {
      if (!player.isAlive) {
        continue;
      }

      villagers.push({
        socketId: player.getSocketId(),
        name: player.getName(),
      });
    }

    return villagers;
  }

  getSpecialRolePlayer(role: Role) {
    return this.specialRolePlayers.get(role);
  }

  shuffleArray<T>(array: T[]): T[] {
    const shuffled = [...array];

    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }

    return shuffled;
  }

  pickRandom<T>(items: readonly T[]): T | undefined {
    return items[Math.floor(Math.random() * items.length)];
  }

  /**
   * Plays this game with a captain, on top of the roles: a player drawn at
   * random settles the day votes that end in a tie.
   */
  startCaptaincy() {
    this.isCaptainWanted = true;
    this.renewCaptain();
  }

  /**
   * Draws a captain among the living when the game wants one and has none, at
   * its start or once the last one's death is settled. Only their own phone is
   * told.
   */
  renewCaptain() {
    if (!this.isCaptainWanted || this.getCaptain()) {
      return;
    }

    const former = this.captain;

    if (former) {
      this.io.to(former.getSocketId()).emit('captain:badge-changed', false);
    }

    const candidates = this.getAlivePlayers().filter(
      (player) =>
        player.canBeCaptain &&
        !player.isPardoned &&
        !this.deathManager.isInDeathQueue(player.getSocketId())
    );

    this.captain = this.pickRandom(candidates) ?? null;
    this.record.note('captain drawn at random', {
      captain: this.captain && withRole(this.captain),
      replaces: former && withRole(former),
      because: former && (former.isPardoned ? 'pardoned' : 'dead'),
    });

    if (this.captain) {
      this.io
        .to(this.captain.getSocketId())
        .emit('captain:badge-changed', true);
    }
  }

  /** The living captain, if their phone can still ask them to settle a tie. */
  getCaptain() {
    return this.captain?.isAlive &&
      this.captain.canBeCaptain &&
      !this.captain.isPardoned
      ? this.captain
      : null;
  }

  /**
   * The living scapegoat, who pays for a tied vote, unless the villagers lost
   * their powers.
   */
  getScapegoat() {
    const scapegoat = this.getSpecialRolePlayer('SCAPEGOAT');

    return scapegoat?.isAlive && !this.arePowersLost() ? scapegoat : null;
  }

  /** The dying scapegoat chose who may vote tomorrow: everyone is told. */
  limitTomorrowsVote(voters: readonly Player[]) {
    this.chosenVoters = { day: 'tomorrow', voters: [...voters] };
    this.announceVoteLimit();
  }

  /** A new day: yesterday's choice of voters counts now, and no longer than
   * that. */
  beginDay() {
    this.chosenVoters =
      this.chosenVoters?.day === 'tomorrow'
        ? { ...this.chosenVoters, day: 'today' }
        : null;
  }

  /** Whether `player` may take part in today's vote. */
  mayVote(player: Player) {
    return (
      player.canVoteByDay &&
      (this.chosenVoters?.day !== 'today' ||
        this.chosenVoters.voters.includes(player))
    );
  }

  /** Those who may vote today, connected or not. */
  getVoters() {
    return this.getAlivePlayers().filter((player) => this.mayVote(player));
  }

  /**
   * Whether the scapegoat's choice keeps some of the living from voting today.
   * The pardoned idiot, who never votes again, doesn't count.
   */
  isVoteLimited() {
    return this.getAlivePlayers().some(
      (player) => player.canVoteByDay && !this.mayVote(player)
    );
  }

  /**
   * Whether there is no vote today, as nobody has anyone to vote for: whoever
   * may vote is dead or gone, or only werewolves are left with the pardoned
   * idiot.
   */
  isVotePointless() {
    if (this.areWerewolvesAloneWithIdiot()) {
      return true;
    }

    const living = this.getUndoomedPlayers();
    const voters = living.filter((player) => this.mayVote(player));

    return (
      voters.length < living.length &&
      !voters.some((voter) =>
        living.some((target) => target.canVoteByDay && target !== voter)
      )
    );
  }

  /** The living, without whoever is about to die of grief. */
  private getUndoomedPlayers() {
    const doomed = new Set(
      this.deathManager.getPendingDeaths().map((death) => death.playerId)
    );

    return this.getAlivePlayers().filter(
      (player) => !doomed.has(player.getSocketId())
    );
  }

  /**
   * The pardoned idiot takes no part in the vote, so the werewolves could only
   * vote each other out. The one in love with the idiot has a reason to: the
   * couple wins alone.
   */
  areWerewolvesAloneWithIdiot() {
    const living = this.getUndoomedPlayers();
    const targets = living.filter((player) => player.canVoteByDay);

    return (
      targets.length < living.length &&
      targets.every((target) => target.role === 'WEREWOLF') &&
      !this.lovers.isMixedCoupleAlive()
    );
  }

  /** Tells everyone who alone may vote today or tomorrow, if anyone chose. */
  private announceVoteLimit() {
    if (!this.chosenVoters) {
      return;
    }

    const { day, voters } = this.chosenVoters;

    const voteLimit = {
      day,
      voterNames: voters
        .filter((voter) => voter.isAlive)
        .map((voter) => voter.getName()),
    };

    this.news = { ...(this.news ?? noNews()), voteLimit };
    this.io.emit('day:vote-limited', voteLimit);
  }

  getDeathQueue() {
    return this.deathManager.getPendingDeaths();
  }

  /** Deals the roles; `chosenWerewolves` null leaves their number to the default. */
  assignRoles(
    chosenWerewolves: number | null = null,
    optionalRoles: readonly Role[] = []
  ) {
    this.initRolesList(chosenWerewolves, optionalRoles);
    const shuffledRoles = this.shuffleRoles(this.availableRoles);
    console.log(`Shuffled roles: ${shuffledRoles}`);

    // Dev-only: force a specific player to be the hunter by setting
    // DEV_FORCE_HUNTER=<player name> when starting the server. HUNTER is
    // in the normal role list, so this just controls WHICH player gets it.
    // The forced player is handled FIRST, before the loop pops roles, so the
    // HUNTER slot is still in the shuffled pool to splice out — otherwise a
    // random player could pop it first and the fallback splice(0, 1) would
    // remove the wrong role, creating two hunters.
    const forcedHunterName = process.env.DEV_FORCE_HUNTER;

    const forcedHunterPlayer = forcedHunterName
      ? [...this.players.values()].find((p) => p.getName() === forcedHunterName)
      : undefined;

    if (forcedHunterPlayer) {
      forcedHunterPlayer.assignRole('HUNTER');
      const hunterIndex = shuffledRoles.indexOf('HUNTER');

      if (hunterIndex !== -1) {
        shuffledRoles.splice(hunterIndex, 1);
      }

      this.setPlayerTeams(forcedHunterPlayer);
      this.setSpecialRolePlayer(forcedHunterPlayer);
    }

    for (const player of this.players.values()) {
      if (player === forcedHunterPlayer) {
        continue;
      }

      const role = shuffledRoles.pop();

      if (!role) {
        throw new Error('No roles available to assign, this shouldnt happen');
      }

      player.assignRole(role);
      this.setSpecialRolePlayer(player);
      this.setPlayerTeams(player);
    }
  }

  setSpecialRolePlayer(player: Player) {
    const role = player.getRole();

    if (role === 'WEREWOLF' || role === 'VILLAGER') {
      return;
    }

    this.specialRolePlayers.set(role, player);
  }

  /** For the record: who is still alive, and as what. */
  recordLiving(when: string) {
    this.record.note(`${when}, alive`, this.getAlivePlayers().map(withRole));
  }

  alertPlayersOfRoles() {
    for (const player of this.players.values()) {
      const role = player.getRole();
      console.log(`Assigning role ${role} to player ${player.getName()}`);

      if (!role) {
        return;
      }

      this.io.to(player.getSocketId()).emit('player:role-assigned', role);
    }
  }

  getWerewolfList() {
    return this.deathManager.getTeamWerewolves();
  }

  /** The werewolves who take part in the night: a dead one is told nothing. */
  getLivingWerewolves() {
    return this.getWerewolfList().filter((werewolf) => werewolf.isAlive);
  }

  /** Neither side may have anyone left while queued deaths wait for dawn. */
  canWerewolvesHunt() {
    return (
      this.getLivingWerewolves().length > 0 &&
      this.getAlivePlayers().some((player) => player.role !== 'WEREWOLF')
    );
  }

  /**
   * Who the werewolves agreed on tonight, until healed or processed at
   * dawn. Unlike `getWerewolfTarget` it does not depend on the werewolves
   * staying connected or alive after their vote.
   */
  getWerewolfVictimSid() {
    return this.deathManager
      .getPendingDeaths()
      .find((death) => death.cause === 'WEREWOLVES')?.playerId;
  }

  isInDeathQueue(sid: string) {
    return this.deathManager.isInDeathQueue(sid);
  }

  setPlayerTeams(player: Player) {
    if (player.getRole() === 'WEREWOLF') {
      this.deathManager.addTeamWerewolf(player);

      return;
    }

    this.deathManager.addTeamVillager(player);
  }

  isOneOfLoversInDeathQueue() {
    return this.lovers.isAnyInDeathQueue((sid) =>
      this.deathManager.isInDeathQueue(sid)
    );
  }

  /**
   * Whether the night killed someone besides the couple. A lover about to die
   * of grief may not be queued yet: the couple counts whole either way.
   */
  hasDeathsBesidesCouple() {
    return [...this.deathManager.getDeathsToTell()].some(
      (sid) => !this.lovers.hasPartner(sid)
    );
  }

  /**
   * Everyone this night takes: the queued deaths, whoever left for good, and
   * those about to die of grief for one of them.
   */
  getNightDead(): Player[] {
    const dead = new Set<Player>();

    for (const { playerId } of [
      ...this.deathManager.getNightDepartures(),
      ...this.deathManager.getPendingDeaths(),
    ]) {
      const player = this.players.get(playerId);

      if (player) {
        dead.add(player);
      }
    }

    for (const player of dead) {
      const partner = this.lovers.isLover(player)
        ? this.lovers.getPartner(player)
        : undefined;

      if (partner?.isAlive) {
        dead.add(partner);
      }
    }

    return [...dead];
  }

  hasPartner(playerSid: string) {
    return this.lovers.hasPartner(playerSid);
  }

  setLovers(selectedPlayers: string[]) {
    const lovers: Player[] = [];

    for (const sid of selectedPlayers) {
      const player = this.players.get(sid);

      if (!player) {
        throw new Error(`Player with sid ${sid} not found`);
      }

      lovers.push(player);
    }

    this.lovers.set(lovers);
    this.record.note('lovers', lovers.map(withRole));
  }

  getLovers() {
    return this.lovers.get();
  }

  getPlayerBySocketId(socketId: string) {
    return this.players.get(socketId);
  }

  isWerewolf(socketId: string) {
    const player = this.players.get(socketId);

    return player?.getRole() === 'WEREWOLF';
  }

  isValidTarget(targetSid: string) {
    const target = this.players.get(targetSid);

    return target?.getRole() !== 'WEREWOLF';
  }

  handleWerewolfVote(voterSid: string, targetSid: string) {
    // Validate voter is werewolf
    if (!this.isWerewolf(voterSid)) {
      throw new Error(
        `Player ${voterSid} is not a werewolf and cannot vote during werewolf phase`
      );
    }

    // Store vote (overwrites previous vote if any)
    this.werewolfVotes.setVote(voterSid, targetSid);
    console.log(`Werewolf ${voterSid} voted for ${targetSid}`);

    // Broadcast updated votes to all werewolves
    this.broadcastWerewolfVotes();
  }

  handleDayVote(voterSid: string, targetSid: string) {
    // Store vote (overwrites previous vote if any)
    this.dayVotes.setVote(voterSid, targetSid);
    console.log(`Player ${voterSid} voted to eliminate ${targetSid}`);
  }

  handleWerewolfUpdateVote(
    voterSid: string,
    newTargetSid: string,
    oldTargetSid: string
  ) {
    // Validate voter is werewolf
    if (!this.isWerewolf(voterSid)) {
      throw new Error(
        `Player ${voterSid} is not a werewolf and cannot update vote during werewolf phase`
      );
    }

    // Validate new target is not werewolf
    if (!this.isValidTarget(newTargetSid)) {
      throw new Error(
        `Target ${newTargetSid} is not a valid target (cannot vote for werewolves)`
      );
    }

    // Validate old vote exists
    const currentVote = this.werewolfVotes.getVote(voterSid);

    if (currentVote !== oldTargetSid) {
      throw new Error(
        `Vote mismatch: expected ${oldTargetSid}, but current vote is ${currentVote}`
      );
    }

    // Update vote
    this.werewolfVotes.setVote(voterSid, newTargetSid);
    console.log(
      `Werewolf ${voterSid} changed vote from ${oldTargetSid} to ${newTargetSid}`
    );

    // Broadcast updated votes to all werewolves
    this.broadcastWerewolfVotes();
  }

  handleAllWerewolvesAgree() {
    const victim = this.getWerewolfTarget();
    console.log('victim is', victim);

    if (!victim) {
      throw new Error('The victim does not exist, this is not normal');
    }

    console.log('calling add pending death');
    this.addPendingDeath(victim, 'WEREWOLVES');
    this.alertAllWerewolvesOfVotes();
  }

  alertAllWerewolvesOfVotes() {
    for (const werewolf of this.getLivingWerewolves()) {
      this.io.to(werewolf.getSocketId()).emit('werewolf:voting-complete');
    }
  }

  calculateWerewolfVoteTallies() {
    return this.werewolfVotes.tallies(
      this.getRequiredWerewolfVotes().requiredSids
    );
  }

  getWerewolfVoteTallies(): WerewolvesVoteState {
    return this.calculateWerewolfVoteTallies();
  }

  /** The names behind the tallies, for the werewolves only. */
  private getWerewolfVoters(): WerewolvesVoters {
    const voters = this.werewolfVotes.votersByTarget(
      this.getRequiredWerewolfVotes().requiredSids
    );

    return Object.fromEntries(
      Object.entries(voters).map(([targetSid, voterSids]) => [
        targetSid,
        voterSids.map((sid) => this.players.get(sid)?.getName() ?? '?'),
      ])
    );
  }

  /** Tells the living werewolves, and nobody else, who votes for whom. */
  broadcastWerewolfVotes() {
    const voteTallies = this.getWerewolfVoteTallies();
    const voters = this.getWerewolfVoters();

    for (const werewolf of this.getLivingWerewolves()) {
      this.io
        .to(werewolf.getSocketId())
        .emit('werewolf:current-votes', voteTallies, voters);
    }
  }

  isPlayerHunter(player: Player) {
    return player.getRole() === 'HUNTER';
  }

  /**
   * The votes that count: those of living, connected werewolves. A wolf in
   * their disconnect grace period neither blocks agreement nor has their
   * stale vote counted — reconnecting makes them required again.
   */
  private getRequiredWerewolfVotes() {
    const requiredSids = this.getLivingWerewolves()
      .filter((werewolf) => werewolf.isConnected)
      .map((werewolf) => werewolf.getSocketId());

    return {
      requiredSids,
      votes: requiredSids.flatMap((sid) => {
        const vote = this.werewolfVotes.getVote(sid);

        return vote === undefined ? [] : [vote];
      }),
    };
  }

  hasAllWerewolvesAgreed() {
    const { requiredSids, votes } = this.getRequiredWerewolfVotes();

    if (requiredSids.length === 0 || votes.length !== requiredSids.length) {
      return false;
    }

    // Check if they all agree (all votes are for the same target)
    const firstVote = votes[0];

    return votes.every((vote) => vote === firstVote);
  }

  updateHunterPlayerList() {
    for (const player of this.deathManager.getPendingDeaths()) {
      this.io.emit('lobby:player-died', player.playerId);
    }
  }

  getPlayersLover(player: Player) {
    const lover = this.lovers.getPartner(player);

    if (!lover) {
      throw new Error(`lover for ${player.getName()} not found`);
    }

    return lover;
  }

  hunterIsInDeathQueue() {
    const hunterSid = this.getSpecialRolePlayer('HUNTER')?.getSocketId();

    if (!hunterSid) {
      return false;
    }

    return this.deathManager.isInDeathQueue(hunterSid);
  }

  isPartnerHunter() {
    const survivingPartner = this.lovers.findSurvivor((sid) =>
      this.deathManager.isInDeathQueue(sid)
    );

    return (
      survivingPartner?.isAlive === true &&
      survivingPartner.getRole() === 'HUNTER'
    );
  }

  processPendingDeaths() {
    // PASS 1: Identify cascade deaths and add them to the queue
    const initialDeaths = this.deathManager.getPendingDeaths();

    for (const pendingDeath of initialDeaths) {
      const player = this.players.get(pendingDeath.playerId);

      if (!player) {
        throw new Error('error: player not found in processPendingDeaths');
      }

      // Handle partner suicide if one lover dies
      if (
        this.lovers.isLover(player) &&
        pendingDeath.cause !== 'PARTNER_SUICIDE'
      ) {
        const partner = this.lovers.getPartner(player);

        if (
          partner?.isAlive &&
          !this.deathManager.isInDeathQueue(partner.getSocketId())
        ) {
          this.deathManager.addPartnerSuicide(
            partner.getSocketId(),
            pendingDeath.playerId
          );
        }
      }
    }

    // PASS 2: Process ALL deaths (original + cascaded)
    const allDeaths = this.deathManager.getPendingDeaths();

    // Whoever left during the night is part of the dawn's news; a queued
    // death of theirs tells the better story
    const deathInfos = this.deathManager
      .takeNightDepartures()
      .filter(({ playerId }) => !this.deathManager.isInDeathQueue(playerId));

    for (const pendingDeath of allDeaths) {
      const player = this.players.get(pendingDeath.playerId);

      if (!player) {
        throw new Error('error: player not found in processPendingDeaths');
      }

      // Create DeathInfo from PendingDeath
      const deathInfo = this.describeDeath(player, pendingDeath.cause);

      if (pendingDeath.metadata) {
        deathInfo.metadata = pendingDeath.metadata;
      }

      deathInfos.push(deathInfo);

      if (!player.isAlive) {
        this.deathManager.removePendingDeath(pendingDeath.playerId);
        continue;
      }

      // Use new unified death handling
      this.handlePlayerDeath(player);

      // Remove the death from the queue as it's been processed
      this.deathManager.removePendingDeath(pendingDeath.playerId);
    }

    return deathInfos;
  }

  getAlivePlayers() {
    return Array.from(this.players.values()).filter((player) => player.isAlive);
  }

  isPlayerLover(player: Player) {
    return this.lovers.isLover(player);
  }

  getPartner(player: Player) {
    return this.lovers.getPartner(player);
  }

  getWerewolves() {
    return Array.from(this.players.values()).filter(
      (player) => player.getRole() === 'WEREWOLF'
    );
  }

  /**
   * @deprecated Use handlePlayerDeath() instead which calls player.kill()
   * This method is kept for backward compatibility but should not be used in new code
   */
  alertPlayerOfDeath(socketId: string) {
    this.io.to(socketId).emit('alert:player-is-dead');
    console.log('alerted player of death');
    this.io.emit('lobby:player-died', socketId);
  }

  private describeDeath(player: Player, cause: DeathCause): DeathInfo {
    return {
      playerId: player.getSocketId(),
      playerName: player.getName(),
      cause,
      timestamp: new Date(),
    };
  }

  /**
   * A new dawn: starts the news over with the night's deaths. Only the dead
   * learn how, each about themself.
   */
  announceDawn(nightDeaths: DeathInfo[]) {
    this.news = { ...noNews(), nightDeaths };
    this.record.note(
      'dawn, dead',
      nightDeaths.map(({ playerName, cause, metadata }) => ({
        player: playerName,
        cause,
        ...metadata,
      }))
    );
    this.recordLiving('dawn');
    this.io.emit('night:deaths-announced', nightDeaths.map(withoutCause));

    for (const { playerId } of nightDeaths) {
      const player = this.players.get(playerId);

      if (player) {
        this.io
          .to(playerId)
          .emit('night:deaths-announced', this.nightDeathsFor(player));
      }
    }

    this.announceVoteLimit();
  }

  private nightDeathsFor(player: Player) {
    return (this.news ?? noNews()).nightDeaths.map((death) =>
      // By name: the ID may be the one they had before reconnecting
      death.playerName === player.getName() ? death : withoutCause(death)
    );
  }

  /** A new night: the day's news is over. */
  clearNews() {
    this.news = null;
  }

  /** Someone died during the day: tells everyone, and who else has today. */
  announceDayDeath(player: Player, cause: DeathCause) {
    this.record.note('dies by day', { player: withRole(player), cause });
    const { tieCaptainName, ...news } = this.news ?? noNews();
    news.dayDeaths = [...news.dayDeaths, this.describeDeath(player, cause)];
    // The vote has its victim: the captain has settled the tie, if any
    const isDeciding = tieCaptainName !== undefined && cause !== 'DAY_VOTE';
    this.news = isDeciding ? { ...news, tieCaptainName } : news;
    this.io.emit('day:deaths-announced', news.dayDeaths);
    // They may be one of the few who may vote
    this.announceVoteLimit();
  }

  /**
   * The vote ended in a tie, which the captain settles; everyone is told who
   * they are. Without one, nobody dies of it.
   */
  announceDayVoteTie(tiedPlayers: readonly Player[], captain: Player | null) {
    const { tieCaptainName: _, ...news } = this.news ?? noNews();
    const dayVoteTie = tiedPlayers.map((player) => player.getName());

    if (!captain) {
      this.news = { ...news, dayVoteTie };
      this.io.emit('day:vote-tie', dayVoteTie);

      return;
    }

    this.news = { ...news, dayVoteTie, tieCaptainName: captain.getName() };
    this.io.emit('day:vote-tie', dayVoteTie, captain.getName());
  }

  /**
   * The vote ended in a tie, which the scapegoat pays for: everyone is told
   * who they are.
   */
  announceScapegoat(tiedPlayers: readonly Player[], scapegoat: Player) {
    const dayVoteTie = tiedPlayers.map((player) => player.getName());
    const tieScapegoatName = scapegoat.getName();
    this.news = { ...(this.news ?? noNews()), dayVoteTie, tieScapegoatName };
    this.io.emit('day:scapegoat-pays', dayVoteTie, tieScapegoatName);
  }

  /**
   * The village condemned its idiot: everyone is told who they are. They live
   * on, but no longer vote, can't be voted for and are never captain again.
   */
  pardonIdiot(player: Player) {
    player.isPardoned = true;
    const { tieCaptainName: _, ...news } = this.news ?? noNews();
    this.news = { ...news, pardonedIdiotName: player.getName() };
    this.io.emit('day:idiot-pardoned', player.getName());

    if (this.captain === player) {
      this.renewCaptain();
    }
  }

  /** The village idiot, once everyone knows them. */
  getPardonedIdiot() {
    const idiot = this.getSpecialRolePlayer('VILLAGE_IDIOT');

    return idiot?.isPardoned ? idiot : null;
  }

  /** The day's news as `player` may read it. */
  getNewsFor(player: Player): VillageNews | null {
    return (
      this.news && { ...this.news, nightDeaths: this.nightDeathsFor(player) }
    );
  }

  /**
   * Whether the villagers have lost their powers, for the rest of the game:
   * the village, the witch or the hunter killed the Ancien. Every villager's
   * power must ask this before it is used. The werewolves keep theirs.
   */
  arePowersLost() {
    return this.fallenElder !== null;
  }

  /**
   * The night is over: settles what it did to the Ancien, before anything is
   * told. The werewolves' first attack is forgotten, unless the witch healed
   * it already. Her poison costs the villagers their powers from now on, so
   * the hunter doesn't shoot at this dawn either.
   */
  settleElderNight() {
    const elder = this.getSpecialRolePlayer('ELDER');
    const sid = elder?.getSocketId();

    const cause = this.deathManager
      .getPendingDeaths()
      .find((death) => death.playerId === sid)?.cause;

    if (!elder || !sid || !cause) {
      return;
    }

    if (cause === 'WEREWOLVES' && this.elderHasSpareLife) {
      this.elderHasSpareLife = false;
      this.record.note(
        'the attack kills nobody, the Ancien uses their spare life',
        elder.getName()
      );
      this.deathManager.removePendingDeath(sid);
      // They survive the bite, not the loss of a lover who left tonight
      this.queueGrief();
    }

    this.losePowersIfElder(elder, cause);
  }

  /**
   * The dawn is told: the Ancien, if they are still alive, learns once that
   * the werewolves took their spare life. Nobody else ever does.
   */
  tellElderOfSpareLifeLoss() {
    const elder = this.getSpecialRolePlayer('ELDER');

    if (this.elderHasSpareLife || this.isSpareLifeLossTold || !elder?.isAlive) {
      return;
    }

    this.isSpareLifeLossTold = true;
    this.io.to(elder.getSocketId()).emit('elder:spare-life-lost');
  }

  /**
   * Whether `player` is the living Ancien, and was told their spare life is
   * gone.
   */
  knowsSpareLifeIsLost(player: Player) {
    return (
      this.isSpareLifeLossTold &&
      player.isAlive &&
      this.getSpecialRolePlayer('ELDER') === player
    );
  }

  /** `player` dies of `cause`: do the villagers lose their powers of it? */
  losePowersIfElder(player: Player, cause: DeathCause) {
    if (player.role === 'ELDER' && COSTS_POWERS[cause] && !this.fallenElder) {
      this.fallenElder = player;
      this.record.note('the villagers lose their powers', {
        elder: player.getName(),
        cause,
      });
    }
  }

  /**
   * Tells everyone that the villagers lost their powers, and who the Ancien
   * was. Returns whether there was anything new to tell.
   */
  announcePowerLoss() {
    if (!this.fallenElder || this.isPowerLossAnnounced) {
      return false;
    }

    this.isPowerLossAnnounced = true;
    const fallenElderName = this.fallenElder.getName();
    this.news = { ...(this.news ?? noNews()), fallenElderName };
    this.io.emit('elder:powers-lost', fallenElderName);

    return true;
  }

  /** Whether the players know about it, unlike right after the poisoning. */
  isPowerLossKnown() {
    return this.isPowerLossAnnounced;
  }

  /** Someone left for good at night: the next dawn tells the village. */
  recordNightDeparture(player: Player) {
    this.record.note('left for good at night', withRole(player));
    this.deathManager.recordNightDeparture(
      this.describeDeath(player, 'LEFT_GAME')
    );
  }

  /** Forgets a queued death (it was carried out another way). */
  removePendingDeath(sid: string) {
    this.deathManager.removePendingDeath(sid);
  }

  /**
   * Drops the votes cast against a player who just died; returns the
   * living voters, who must choose again, unless nobody else is left.
   */
  removeVotesAgainst(sid: string) {
    const werewolfSids = this.werewolfVotes.removeVotesAgainst(sid);
    const dayVoterSids = this.dayVotes.removeVotesAgainst(sid);

    const voterSids = [
      ...werewolfSids,
      ...(this.isVotePointless() ? [] : dayVoterSids),
    ];

    return this.getAlivePlayers().length > 1
      ? voterSids.filter((voterSid) => this.players.get(voterSid)?.isAlive)
      : [];
  }

  handlePlayerDeath(player: Player) {
    player.kill();
    this.werewolfVotes.removeVote(player.getSocketId());
    this.dayVotes.removeVote(player.getSocketId());

    if (player.getRole() === 'WITCH') {
      this.witchHasHealPotion = false;
      this.witchHasPoisonPotion = false;
    }
  }

  /**
   * A player's socket dropped. Treat it as a death (not removal) so the
   * game stays completable: alive counts and win checks keep working, and
   * the leaver's role stays registered so e.g. a disconnected hunter still
   * triggers the dawn revenge flow. Stale vote entries are cleared so the
   * werewolf/day phases don't deadlock waiting on a vote that will never
   * arrive. A disconnected lover's partner gets a PARTNER_SUICIDE queued,
   * flushed by the next dayAction()/dawn run.
   */
  handleDisconnect(socketId: string) {
    const player = this.players.get(socketId);

    if (!player) {
      return; // unknown socket (never joined as a player)
    }

    // Idempotent: a player who already died (in the game, or of an earlier
    // expired grace) must not die twice
    if (!player.isAlive) {
      return;
    }

    console.log(
      `Player ${player.getName()} (${socketId}) disconnected — treating as death`
    );

    player.hasLeft = true;
    this.handlePlayerDeath(player);

    if (this.lovers.isLover(player)) {
      this.queueGrief();
    }
  }

  /** Dooms the lover whose partner is dead, unless they already are. */
  private queueGrief() {
    const lovers = this.lovers.get();
    const dead = lovers.find((lover) => !lover.isAlive);
    const survivor = lovers.find((lover) => lover.isAlive);

    if (
      dead &&
      survivor &&
      !this.deathManager.isInDeathQueue(survivor.getSocketId())
    ) {
      this.deathManager.addPartnerSuicide(
        survivor.getSocketId(),
        dead.getSocketId()
      );
    }
  }

  /** Who the hunter may shoot: everyone else alive and not already doomed. */
  getHunterTargets(): PlayerListItem[] {
    return this.getAlivePlayers()
      .filter(
        (player) =>
          player.role !== 'HUNTER' &&
          !this.deathManager.isInDeathQueue(player.getSocketId())
      )
      .map((player) => player.getPlayerForClient());
  }

  killHunterRevenge(sid: string) {
    const player = this.players.get(sid);
    const hunterSid = this.getSpecialRolePlayer('HUNTER')?.getSocketId();

    if (!player) {
      throw new Error(`Player with sid ${sid} not found, can't be killed`);
    }

    if (!hunterSid) {
      throw new Error(
        'Tried to kill hunter target but hunter player not found'
      );
    }

    // Track hunter revenge for death cause
    this.deathManager.addHunterRevenge(sid, hunterSid);

    // Kill player immediately (not pending death)
    this.record.note('the hunter shoots', withRole(player));
    this.losePowersIfElder(player, 'HUNTER_REVENGE');
    this.handlePlayerDeath(player);
  }

  /**
   * Who the guard may protect tonight: the living, themself included, but not
   * the same player two nights running.
   */
  getGuardTargets(): PlayerListItem[] {
    return this.getAlivePlayers()
      .filter((player) => player !== this.lastProtectedPlayer)
      .map((player) => player.getPlayerForClient());
  }

  protectPlayer(player: Player) {
    this.protectedPlayer = player;
  }

  /**
   * The night is over, and the protection with it. A night without one leaves
   * the guard free to protect anybody the next.
   */
  endProtection() {
    this.lastProtectedPlayer = this.protectedPlayer;
    this.protectedPlayer = null;
  }

  addPendingDeath(sid: string, cause: DeathCause) {
    const player = this.players.get(sid);

    if (!player) {
      throw new Error(
        `Player with sid ${sid} not found, can't add to pending deaths`
      );
    }

    // Nobody is told, the guard and the witch included
    if (cause === 'WEREWOLVES' && player === this.protectedPlayer) {
      this.record.note(
        'the attack kills nobody, the Salvateur protects',
        withRole(player)
      );

      return;
    }

    this.record.note('doomed', { player: withRole(player), cause });

    this.deathManager.addPendingDeath(player, cause);
  }

  getWerewolfTarget() {
    if (!this.hasAllWerewolvesAgreed()) {
      return;
    }

    const tallies = this.calculateWerewolfVoteTallies();

    let maxVotes = 0;
    let targetSid: string | null = null;

    for (const [playerName, votes] of Object.entries(tallies)) {
      if (votes > maxVotes) {
        maxVotes = votes;
        targetSid = playerName;
      }
    }

    return targetSid;
  }

  healWerewolfVictim() {
    this.record.note(
      'the attack kills nobody, the witch heals',
      this.getWerewolfVictimSid()
    );
    this.deathManager.healWerewolvesVictim();
    // The potion cures the bite, not the loss of a lover who left tonight
    this.queueGrief();
    this.witchHasHealPotion = false;
  }

  addPartnerSuicide(loverSid: string, partnerSid: string) {
    this.deathManager.addPartnerSuicide(partnerSid, loverSid);
  }

  witchKill(playerSid: string) {
    this.record.note('the witch poisons', playerSid);
    this.deathManager.addWitchPoison(playerSid);
    this.witchHasPoisonPotion = false;
    console.log('the witch doesnt have any poisong left');
  }

  canWitchHeal() {
    return this.witchHasHealPotion && !this.arePowersLost();
  }

  canWitchPoison() {
    return this.witchHasPoisonPotion && !this.arePowersLost();
  }

  calculateDayVoteTallies() {
    return this.dayVotes.tallies();
  }

  hasAllPlayersVoted() {
    // A player in their disconnect grace period is not waited on; when they
    // reconnect they become required again (and get re-prompted).
    const expectedVoters = this.getVoters().filter(
      (player) => player.isConnected
    );

    return (
      expectedVoters.length > 0 &&
      expectedVoters.every((player) =>
        this.dayVotes.hasVote(player.getSocketId())
      )
    );
  }

  /**
   * Nobody is left to wait for, not even those in their grace period: the
   * last one without a vote is gone.
   */
  isDayVoteComplete() {
    return this.getVoters().every((player) =>
      this.dayVotes.hasVote(player.getSocketId())
    );
  }

  hasAnyDayVote() {
    return this.dayVotes.size() > 0;
  }

  hasPlayerDayVoted(socketId: string) {
    return this.dayVotes.hasVote(socketId);
  }

  getWerewolfVoteOf(socketId: string) {
    return this.werewolfVotes.getVote(socketId);
  }

  getDayVoteResult(): DayVoteResult {
    const tallies = this.calculateDayVoteTallies();
    this.record.note('day vote closed, voters by target', {
      votes: this.dayVotes.votersByTarget([...this.players.keys()]),
      didNotVote: this.getVoters().flatMap((player) =>
        this.dayVotes.hasVote(player.getSocketId()) ? [] : [player.getName()]
      ),
    });
    console.log('day vote tallies', tallies);

    const maxVotes = Math.max(0, ...Object.values(tallies));

    const leadingSids = Object.entries(tallies)
      .filter(([, votes]) => votes === maxVotes)
      .map(([sid]) => sid);

    if (maxVotes === 0 || leadingSids.length === 0) {
      throw new Error('No valid target found in day vote');
    }

    if (leadingSids.length > 1) {
      const tiedPlayers = leadingSids.flatMap(
        (sid) => this.players.get(sid) ?? []
      );

      return { kind: 'tie', tiedPlayers };
    }

    const player = this.players.get(leadingSids[0]);

    if (!player) {
      throw new Error(`Player with sid ${leadingSids[0]} not found`);
    }

    return { kind: 'elimination', player };
  }

  /** The day vote as it stands, by name, for the narrator to show. */
  getVoteBoard(): VoteBoard {
    const votes = this.dayVotes.entries().flatMap(([voterSid, targetSid]) => {
      const voter = this.players.get(voterSid);
      const target = this.players.get(targetSid);

      return voter && target
        ? [{ voterName: voter.getName(), targetName: target.getName() }]
        : [];
    });

    const awaited = this.isVotePointless()
      ? []
      : this.getVoters().filter(
          (player) =>
            player.isConnected && !this.dayVotes.hasVote(player.getSocketId())
        );

    return { votes, awaitedNames: awaited.map((player) => player.getName()) };
  }

  clearDayVotes() {
    this.dayVotes.clear();
  }

  clearWerewolfVotes() {
    this.werewolfVotes.clear();
  }

  /**
   * The reveal payload sent with the game-end events. Only built once a
   * winner exists — roles are secret until the game is finished.
   */
  buildGameEndResult(winner: WinningFaction): GameEndResult {
    return {
      winningFaction: winner,
      players: Array.from(this.players.values()).map((player) => ({
        name: player.getName(),
        socketId: player.getSocketId(),
        role: player.role,
        isAlive: player.isAlive,
      })),
    };
  }

  getLastGameResult() {
    return this.lastGameResult;
  }

  /** Whether `player` is on the winning side, dead or alive. */
  hasWon(player: Player) {
    return this.lastGameResult
      ? this.getWinners(this.lastGameResult.winningFaction).includes(player)
      : false;
  }

  private getWinners(winner: WinningFaction): readonly Player[] {
    switch (winner) {
      case 'villagers':
        return this.withoutMixedCouple(this.deathManager.getTeamVillagers());
      case 'werewolves':
        return this.withoutMixedCouple(this.deathManager.getTeamWerewolves());
      case 'lovers':
        return this.lovers.get();
      default:
        throw new Error(`Unknown faction: ${winner satisfies never}`);
    }
  }

  /** A werewolf and a villager in love left their camps: no win there. */
  private withoutMixedCouple(team: readonly Player[]) {
    return this.lovers.isMixedCouple()
      ? team.filter((player) => !this.lovers.isLover(player))
      : team;
  }

  alertWinnersAndLosers(winner: WinningFaction) {
    const result = this.buildGameEndResult(winner);
    this.lastGameResult = result;
    this.record.note('GAME OVER', {
      winner,
      winners: this.getWinners(winner).map(withRole),
    });
    this.recordLiving('at the end');

    for (const player of this.players.values()) {
      this.io
        .to(player.getSocketId())
        .emit(
          this.hasWon(player) ? 'alert:player-won' : 'alert:player-lost',
          result
        );
    }
  }

  checkIfWinner() {
    const villagers = this.deathManager
      .getTeamVillagers()
      .filter((p) => p.isAlive);

    const werewolves = this.deathManager
      .getTeamWerewolves()
      .filter((p) => p.isAlive);

    return checkWinner({
      totalPlayers: this.players.size,
      pendingDeathCount: this.deathManager.getPendingDeaths().length,
      livingVillagerCount: villagers.length,
      livingWerewolfCount: werewolves.length,
      mixedCoupleAlive: this.lovers.isMixedCoupleAlive(),
    });
  }
}
