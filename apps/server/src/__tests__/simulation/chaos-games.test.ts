import {
  MAX_PLAYER_COUNT,
  OPTIONAL_ROLES,
  type Role,
  type ServerToClientEvents,
} from '@repo/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game } from '@/core/game';
import { buildRolesList } from '@/core/role-assignment';
import { type Phone, seatTable, type Table } from '../helpers/table';

/**
 * Whole games played by careless humans: they answer late, twice or never,
 * their phones lock mid-turn and come back seconds or minutes later (or
 * never), while the narrator talks. Whatever they do, the game must reach
 * an end and tell every phone the truth. A failure names its seed: rerun
 * that one with `it.each([{ seed, playerCount }])`.
 */
const SEEDS = Array.from({ length: 60 }, (_, index) => index + 1);

const NO_OPTIONAL_ROLES: Role[] = [];
const EVERY_OPTIONAL_ROLE = OPTIONAL_ROLES.map(({ role }) => role);

/**
 * Small games, a few with every seat taken, some with a scapegoat, and more
 * with every optional role that there is a seat for. In a split village, the
 * votes often tie.
 */
const GAMES = [
  ...SEEDS.map((seed) => ({
    seed,
    playerCount: 4 + (seed % 9),
    optionalRoles: NO_OPTIONAL_ROLES,
    isVillageSplit: false,
  })),
  ...SEEDS.slice(0, 4).map((seed) => ({
    seed,
    playerCount: MAX_PLAYER_COUNT,
    optionalRoles: NO_OPTIONAL_ROLES,
    isVillageSplit: false,
  })),
  ...SEEDS.map((seed) => ({
    seed: 100 + seed,
    playerCount: 9 + (seed % 6),
    optionalRoles: ['SCAPEGOAT'] satisfies Role[],
    isVillageSplit: true,
  })),
  ...SEEDS.map((seed) => ({
    seed: 200 + seed,
    playerCount: 7 + (seed % 6),
    optionalRoles: ['VILLAGE_IDIOT'] satisfies Role[],
    isVillageSplit: false,
  })),
  ...SEEDS.map((seed) => ({
    seed: 1000 + seed,
    playerCount: 6 + (seed % 9),
    optionalRoles: EVERY_OPTIONAL_ROLE,
    isVillageSplit: false,
  })),
  ...SEEDS.map((seed) => ({
    seed: 2000 + seed,
    playerCount: 10 + (seed % 7),
    optionalRoles: EVERY_OPTIONAL_ROLE,
    isVillageSplit: true,
  })),
];

const STEP_MS = 1000;
const MAX_STEPS = 4 * 60 * 60;

/** A small seeded generator (mulberry32), so a failing game replays. */
function seededRandom(seed: number) {
  let state = seed;

  return () => {
    state = Math.trunc(state + 0x6d2b79f5);
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);

    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

type Random = ReturnType<typeof seededRandom>;

const pickFrom = <T>(items: readonly T[], random: Random) =>
  items[Math.floor(random() * items.length)];

/** The events that ask a player to act, and what the app answers with. */
const PROMPTS = {
  'cupid:pick-required': 'cupid:lovers-pick',
  'alert:player-is-lover': 'alert:lover-closed-alert',
  'seer:pick-required': 'seer:picked-player',
  'guard:pick-required': 'guard:picked-player',
  'werewolf:pick-required': 'werewolf:player-voted',
  'witch:can-heal': 'witch:healed-player',
  'witch:pick-poison-player': 'witch:poisoned-player',
  'hunter:pick-required': 'hunter:killed-player',
  'captain:pick-required': 'captain:picked-player',
  'scapegoat:pick-required': 'scapegoat:picked-voters',
  'day:voting-phase-start': 'day:player-voted',
} satisfies Partial<Record<keyof ServerToClientEvents, string>>;

type Prompt = keyof typeof PROMPTS;

const isPrompt = (event: string): event is Prompt => event in PROMPTS;

const PROMPT_OF_KIND = {
  CUPID: 'cupid:pick-required',
  LOVERS: 'alert:player-is-lover',
  SEER: 'seer:pick-required',
  GUARD: 'guard:pick-required',
  WEREWOLF: 'werewolf:pick-required',
  'WITCH-HEAL': 'witch:can-heal',
  'WITCH-POISON': 'witch:pick-poison-player',
  HUNTER: 'hunter:pick-required',
  CAPTAIN: 'captain:pick-required',
  SCAPEGOAT: 'scapegoat:pick-required',
  'DAY-VOTE': 'day:voting-phase-start',
} as const;

/** A player who only knows what their phone was sent. */
class CarelessPlayer {
  readonly phone: Phone;
  readonly role: Role;
  private readonly random: Random;
  private read = 0;
  private prompt: Prompt | null = null;
  private answerInSteps = 0;
  private backInSteps = 0;
  private roster = new Map<string, string>();
  private hunterTargets: string[] = [];
  private guardTargets: string[] = [];
  private captainTargets: string[] = [];
  private scapegoatTargets: string[] = [];
  /** Prompts that left them nobody to choose. */
  readonly emptyPrompts: Prompt[] = [];
  /** Whom the werewolves lean towards, from the votes they are shown. */
  private packTarget: string | undefined;

  /** Whether the village only suspects two players, so that votes often tie. */
  private readonly isVillageSplit: boolean;

  constructor(
    phone: Phone,
    role: Role,
    random: Random,
    isVillageSplit: boolean
  ) {
    this.phone = phone;
    this.role = role;
    this.random = random;
    this.isVillageSplit = isVillageSplit;
    // As the app does when its game screen mounts
    phone.send('lobby:get-players-list');
  }

  get livingNames() {
    return [...this.roster.values()].toSorted();
  }

  step() {
    if (!this.phone.isOnline) {
      this.backInSteps -= 1;

      if (this.backInSteps <= 0) {
        this.phone.rejoin();
      }

      return;
    }

    this.readPhone();

    if (this.random() < 0.004) {
      this.phone.drop();
      // Mostly a locked phone, sometimes gone past the grace period
      this.backInSteps = Math.ceil(this.random() ** 3 * 600);

      return;
    }

    this.answerInSteps -= 1;

    if (this.prompt && this.answerInSteps <= 0) {
      this.answer(this.prompt);
    }
  }

  readPhone() {
    for (const { event, args } of this.phone.received.slice(this.read)) {
      this.follow(event, args);
    }

    this.read = this.phone.received.length;
  }

  private follow(event: string, args: unknown[]) {
    if (isPrompt(event)) {
      this.ask(event);
    }

    // Half of them never close it, or have an app from before that
    if (event === 'seer:vision-result' && this.random() < 0.5) {
      this.phone.send('seer:closed-vision');
    }

    if (event === 'werewolf:current-votes') {
      this.hearPack();
    }

    if (event === 'hunter:pick-required') {
      const [targets] = this.phone.last('hunter:pick-required');
      this.hunterTargets = targets.map((target) => target.socketId);
    }

    if (event === 'guard:pick-required') {
      const [targets] = this.phone.last('guard:pick-required');
      this.guardTargets = targets.map((target) => target.socketId);
    }

    if (event === 'captain:pick-required') {
      const [targets] = this.phone.last('captain:pick-required');
      this.captainTargets = targets.map((target) => target.socketId);
    }

    if (event === 'scapegoat:pick-required') {
      const [targets] = this.phone.last('scapegoat:pick-required');
      this.scapegoatTargets = targets.map((target) => target.socketId);
    }

    if (event === 'lobby:player-died') {
      this.roster.delete(String(args[0]));
    }

    if (event === 'lobby:players-list') {
      // SAFETY: the args of a frame sent as this event
      const [players] = args as Parameters<
        ServerToClientEvents['lobby:players-list']
      >;

      this.roster = new Map(players.map((p) => [p.socketId, p.name]));
    }

    if (event === 'game:snapshot') {
      // SAFETY: the args of a frame sent as this event
      const [snapshot] = args as Parameters<
        ServerToClientEvents['game:snapshot']
      >;

      const { pendingPrompt } = snapshot;
      this.prompt = null;

      if (pendingPrompt) {
        this.ask(PROMPT_OF_KIND[pendingPrompt.kind]);
      }

      if (pendingPrompt?.kind === 'HUNTER') {
        this.hunterTargets = pendingPrompt.targets.map((t) => t.socketId);
      }

      if (pendingPrompt?.kind === 'GUARD') {
        this.guardTargets = pendingPrompt.targets.map((t) => t.socketId);
      }

      if (pendingPrompt?.kind === 'CAPTAIN') {
        this.captainTargets = pendingPrompt.targets.map((t) => t.socketId);
      }

      if (pendingPrompt?.kind === 'SCAPEGOAT') {
        this.scapegoatTargets = pendingPrompt.targets.map((t) => t.socketId);
      }
    }
  }

  /** Another werewolf voted: whoever disagrees thinks again. */
  private hearPack() {
    const [, voters = {}] = this.phone.last('werewolf:current-votes');

    // The most wanted, or the first of them, so that every wolf reads the same
    const [favourite] = Object.keys(voters)
      .filter((sid) => this.roster.has(sid))
      .toSorted()
      .toSorted((a, b) => (voters[b]?.length ?? 0) - (voters[a]?.length ?? 0));

    this.packTarget = favourite;

    const hasVoted = Object.values(voters).some((names) =>
      names.includes(this.phone.name)
    );

    if (
      hasVoted &&
      favourite &&
      !voters[favourite]?.includes(this.phone.name)
    ) {
      this.ask('werewolf:pick-required');
    }
  }

  private ask(prompt: Prompt) {
    this.prompt = prompt;
    const neverAnswers = this.random() < 0.1;
    const answerInSteps = Math.ceil(this.random() * 15);

    // One in ten never answers: the deadline has to. The hunter, the captain
    // and the scapegoat have none, so they only take very long
    const hasNoDeadline =
      prompt === 'hunter:pick-required' ||
      prompt === 'captain:pick-required' ||
      prompt === 'scapegoat:pick-required';

    this.answerInSteps =
      neverAnswers && hasNoDeadline
        ? answerInSteps * 20
        : neverAnswers
          ? Infinity
          : answerInSteps;
  }

  private answer(prompt: Prompt) {
    this.prompt = null;

    const others = [...this.roster.keys()].filter(
      (sid) => sid !== this.phone.sid
    );

    const target = pickFrom(others, this.random);
    const answer = PROMPTS[prompt];

    const args: Record<Prompt, unknown[]> = {
      'cupid:pick-required': [
        others.toSorted(() => this.random() - 0.5).slice(0, 2),
      ],
      'alert:player-is-lover': [],
      'seer:pick-required': [target],
      'guard:pick-required': [pickFrom(this.guardTargets, this.random)],
      // They follow the pack, or could never agree by chance
      'werewolf:pick-required': [this.agreedVictim()],
      'witch:can-heal': [],
      'witch:pick-poison-player': [target],
      'hunter:pick-required': [pickFrom(this.hunterTargets, this.random)],
      'captain:pick-required': [pickFrom(this.captainTargets, this.random)],
      'scapegoat:pick-required': [
        this.scapegoatTargets
          .toSorted(() => this.random() - 0.5)
          .slice(0, Math.ceil(this.random() * 3)),
      ],
      'day:voting-phase-start': [
        this.isVillageSplit
          ? pickFrom(others.toSorted().slice(0, 2), this.random)
          : target,
      ],
    };

    if (prompt === 'witch:can-heal' && this.random() < 0.5) {
      this.phone.send('witch:skipped-heal');

      return;
    }

    if (prompt === 'witch:pick-poison-player' && this.random() < 0.7) {
      this.phone.send('witch:skipped-poison');

      return;
    }

    if (args[prompt].flat().includes(undefined)) {
      this.emptyPrompts.push(prompt);
    }

    this.phone.send(answer, ...args[prompt]);

    // A nervous second tap, on something else
    if (this.random() < 0.2) {
      this.phone.send(answer, pickFrom(others, this.random));
    }
  }

  private agreedVictim() {
    // Only the werewolves are told who they may devour
    if (this.phone.count('lobby:villagers-list') === 0) {
      return;
    }

    const [targets] = this.phone.last('lobby:villagers-list');

    const living = targets
      .map((villager) => villager.socketId)
      .filter((sid) => this.roster.has(sid));

    return (
      living.find((sid) => sid === this.packTarget) ?? living.toSorted()[0]
    );
  }
}

/**
 * What went wrong at the table, judged once the game is over. Empty when
 * the result fits who is alive, every phone still here knows it, and each
 * death was told exactly once.
 */
function referee(table: Table, players: CarelessPlayer[], watcher: Phone) {
  const { game } = table.runtime;
  const winner = game.getLastGameResult()?.winningFaction;
  const living = table.livingNames().toSorted();
  const faults: string[] = [];

  const check = (isRight: boolean, fault: string) => {
    if (!isRight) {
      faults.push(fault);
    }
  };

  const wolvesLive = game.getLivingWerewolves().length > 0;
  check(wolvesLive === (winner !== 'villagers'), `${winner} won wrongly`);

  const isWolf = new Map(
    players.map(({ phone, role }) => [phone.name, role === 'WEREWOLF'])
  );

  check(
    winner !== 'werewolves' || living.every((name) => isWolf.get(name)),
    'the werewolves won before the last villager died'
  );

  const lovers = game.getLovers().map((lover) => lover.getName());

  check(
    winner !== 'lovers' || isSameList(lovers.toSorted(), living),
    'the lovers won in company'
  );

  check(
    new Set(game.getLovers().map((lover) => lover.isAlive)).size < 2,
    'a lover outlived the other'
  );

  // A werewolf and a villager in love win together or not at all
  const isMixedCouple =
    game.getLovers().filter((lover) => lover.role === 'WEREWOLF').length === 1;

  check(
    table.overlaps.length === 0,
    `the narrator talked over himself: ${table.overlaps.join()}`
  );

  const nights = table.clips.filter((clip) =>
    clip.startsWith('night/village-falls-asleep')
  ).length;

  for (const player of players) {
    player.readPhone();
    const { phone, role } = player;

    check(
      player.emptyPrompts.length === 0,
      `${phone.name} had nobody to choose: ${player.emptyPrompts.join()}`
    );

    if (!phone.isOnline) {
      continue;
    }

    check(
      isSameList(player.livingNames, living),
      `${phone.name} lists ${player.livingNames.join()}, not ${living.join()}`
    );
    check(
      phone.count('seer:vision-result') <= nights,
      `${phone.name} had more visions than nights`
    );

    // The app is relaunched: it must land on the right end screen
    phone.drop();
    const { phase, didWin, gameResult } = phone.rejoin();

    const isLover = lovers.includes(phone.name);

    const shouldWin =
      winner === 'lovers'
        ? isLover
        : !(isMixedCouple && isLover) &&
          (role === 'WEREWOLF') === (winner === 'werewolves');

    check(
      phase === 'FINISHED' && gameResult?.winningFaction === winner,
      `${phone.name} was not told the result`
    );
    check(didWin === shouldWin, `${phone.name} was told the wrong fate`);
    check(
      !usedLostPower(phone),
      `${phone.name} was asked to use a power the village had lost`
    );
  }

  const wolves = players.filter(({ role }) => role === 'WEREWOLF');
  const wolfNames = wolves.map(({ phone }) => phone.name);

  for (const { phone } of players) {
    const votes = phone.received.filter(
      ({ event }) => event === 'werewolf:current-votes'
    );

    check(
      votes.length === 0 || wolfNames.includes(phone.name),
      `${phone.name} was told the werewolves' votes`
    );

    for (const { args } of votes) {
      // SAFETY: the args of a frame sent as this event
      const [tallies, voters = {}] = args as Parameters<
        ServerToClientEvents['werewolf:current-votes']
      >;

      const counted = Object.fromEntries(
        Object.entries(voters).map(([sid, names]) => [sid, names.length])
      );

      check(
        JSON.stringify(counted) === JSON.stringify(tallies),
        `the votes don't add up: ${JSON.stringify(args)}`
      );
      check(
        Object.values(voters)
          .flat()
          .every((name) => wolfNames.includes(name)),
        `not a werewolf's vote: ${JSON.stringify(voters)}`
      );
    }
  }

  check(
    watcher.count('werewolf:current-votes') === 0,
    "the watcher was told the werewolves' votes"
  );

  const told = toldDeaths(watcher);
  check(new Set(told).size === told.length, `told twice: ${told.join()}`);

  // Leaving for good at night may end the game: no dawn follows to tell it
  const untold = [...game.getPlayerList().values()].filter(
    (player) =>
      !player.isAlive && !player.hasLeft && !told.includes(player.getName())
  );

  check(
    untold.length === 0,
    `never told: ${untold.map((player) => player.getName()).join()}`
  );

  return faults;
}

/** The seer, the witch or the hunter had a turn after the Ancien's fall. */
function usedLostPower({ received }: Phone) {
  const events = received.map(({ event }) => event);
  const lossAt = events.indexOf('elder:powers-lost');

  return (
    lossAt !== -1 &&
    events
      .slice(lossAt)
      .some((event) =>
        [
          'seer:pick-required',
          'witch:can-heal',
          'witch:pick-poison-player',
          'hunter:pick-required',
        ].includes(event)
      )
  );
}

const isSameList = (left: readonly string[], right: readonly string[]) =>
  left.join() === right.join();

/** Who a phone was told died, dawn after dawn and day after day. */
function toldDeaths(watcher: Phone) {
  const told: string[] = [];
  // Resent whole on each death of the day, so only its last version counts
  let today: string[] = [];

  for (const { event, args } of watcher.received) {
    if (
      event !== 'night:deaths-announced' &&
      event !== 'day:deaths-announced'
    ) {
      continue;
    }

    // SAFETY: the args of a frame sent as either event
    const [deaths] = args as Parameters<ServerToClientEvents[typeof event]>;
    const names = deaths.map((death) => death.playerName);

    if (event === 'night:deaths-announced') {
      told.push(...today, ...names);
      today = [];
    } else {
      today = names;
    }
  }

  return [...told, ...today];
}

const errors = vi.fn();
const unhandled = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv('DAY_DISCUSSION_MS', '20000');
  // Phones also lock, leave and tap during the night's silences
  vi.stubEnv('NIGHTFALL_PAUSE_MS', '4000');
  vi.stubEnv('SLEEP_PAUSE_MS', '3000');
  vi.stubEnv('SEER_VISION_MS', '10000');
  errors.mockReset();
  unhandled.mockReset();
  process.on('unhandledRejection', unhandled);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(errors);
});

afterEach(() => {
  process.off('unhandledRejection', unhandled);
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('games among careless players', () => {
  it.each(GAMES)(
    'seed $seed with $playerCount players and $optionalRoles ends, and every phone knows how',
    { timeout: 60_000 },
    async ({ seed, playerCount, optionalRoles, isVillageSplit }) => {
      const random = seededRandom(seed);
      vi.spyOn(Math, 'random').mockImplementation(random);

      // A single werewolf then, for the village to live long enough to tie
      const roles = buildRolesList(
        playerCount,
        isVillageSplit ? 1 : null,
        optionalRoles
      ).toSorted(() => random() - 0.5);

      const table = seatTable(roles, 13_000, {
        // One in four has an app from before the captain
        captains: roles.map((_, seat) => seat).filter(() => random() < 0.75),
      });

      vi.spyOn(Game.prototype, 'pickRandom').mockImplementation((items) =>
        pickFrom(items, random)
      );

      const players = table.phones.map(
        (phone, seat) =>
          new CarelessPlayer(
            phone,
            roles[seat] ?? 'VILLAGER',
            random,
            isVillageSplit
          )
      );

      // A dashboard: never plays, never drops, hears what everyone hears
      const watcher = table.watch();

      for (
        let step = 0;
        step < MAX_STEPS && table.phase() !== 'FINISHED';
        step++
      ) {
        for (const player of players) {
          player.step();
        }

        await vi.advanceTimersByTimeAsync(STEP_MS);
      }

      expect(table.phase()).toBe('FINISHED');
      expect(referee(table, players, watcher)).toEqual([]);
      expect(errors.mock.calls).toEqual([]);
      expect(unhandled.mock.calls).toEqual([]);
    }
  );
});
