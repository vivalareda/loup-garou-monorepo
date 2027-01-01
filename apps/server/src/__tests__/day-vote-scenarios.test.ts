import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';
import { DeathManager } from '@/core/death-manager';
import { Game } from '@/core/game';
import { SpecialScenarios } from '@/core/special-scenarios';
import type { Player } from '@/core/player';
import { AudioManager } from '@/segments/audio-manager';
import { SegmentsManager } from '@/segments/segments-manager';
import { EventsActions } from '@/server/events-actions';
import type { Broadcaster } from '@/server/broadcaster';
import { endTheTalk } from './helpers/night-wait';
import { enterSegment } from './helpers/segments';

const tick = () => new Promise((resolve) => setImmediate(resolve));

describe('Post day-vote death scenarios (notes.md)', () => {
  let mockIo: Broadcaster;
  let emitSpy: ReturnType<typeof vi.fn>;
  let ioTo: ReturnType<typeof vi.fn>;
  let game: Game;
  let deathManager: DeathManager;
  let audioManager: AudioManager;
  let segmentsManager: SegmentsManager;
  let eventsActions: EventsActions;
  let playAudioSpy: MockInstance<AudioManager['playAudio']>;

  beforeEach(() => {
    emitSpy = vi.fn();
    ioTo = vi.fn().mockReturnThis();
    mockIo = {
      to: ioTo,
      emit: emitSpy,
    } satisfies Broadcaster;

    deathManager = new DeathManager();
    game = new Game(mockIo, deathManager);
    audioManager = new AudioManager(deathManager);
    segmentsManager = new SegmentsManager(
      game,
      mockIo,
      audioManager,
      new SpecialScenarios(game, audioManager)
    );
    eventsActions = new EventsActions(game, segmentsManager, mockIo);

    enterSegment(segmentsManager, 'DAY');
    segmentsManager.getGameActions().startDayVote();
    emitSpy.mockClear();

    playAudioSpy = vi.spyOn(audioManager, 'playAudio');
  });

  const addPlayer = (
    name: string,
    sid: string,
    role: Parameters<Player['setRole']>[0]
  ) => {
    const player = game.addPlayer(name, sid);
    player.setRole(role);
    game.setPlayerTeams(player);

    if (role === 'HUNTER' || role === 'WITCH' || role === 'CUPID') {
      game.setSpecialRolePlayer(player);
    }

    return player;
  };

  const targetedSockets = () => ioTo.mock.calls.map((call) => call[0]);

  const playedAudio = () => playAudioSpy.mock.calls.map((call) => call[0]);

  const shownCards = () =>
    playAudioSpy.mock.calls.flatMap(([, cards]) => (cards ? [cards] : []));

  /** Whose cards were turned over, one entry for each time. */
  const shownRoles = () =>
    shownCards().map((cards) => cards.map(({ role }) => role));

  it('village killed hunter → pauses for revenge pick, then kills the target', async () => {
    const hunter = addPlayer('Hunter', 'h-id', 'HUNTER');
    const villagerA = addPlayer('VillagerA', 'a-id', 'VILLAGER');
    const villagerB = addPlayer('VillagerB', 'b-id', 'VILLAGER');
    const werewolf = addPlayer('Werewolf', 'w-id', 'WEREWOLF');

    eventsActions.handleDayVote('a-id', 'h-id');
    eventsActions.handleDayVote('b-id', 'h-id');
    eventsActions.handleDayVote('w-id', 'h-id');
    const resolution = eventsActions.handleDayVote('h-id', 'a-id');
    await tick();

    // Hunter is dead and the flow is parked, waiting for his pick
    expect(hunter.isAlive).toBe(false);
    expect(targetedSockets()).toContain('h-id');
    expect(werewolf.isAlive).toBe(true);

    const consumed = eventsActions.submitHunterPick('w-id');
    expect(consumed).toBe(true);
    await resolution;

    expect(werewolf.isAlive).toBe(false);
    expect(villagerA.isAlive).toBe(true);
    expect(villagerB.isAlive).toBe(true);
    // Shooting the last werewolf ends the game for the villagers
    expect(playedAudio()).toEqual([
      'day/village-has-voted',
      'day/someone-is-condemned',
      'day/hunter-takes-last-shot',
      'hunter/fires',
      'reveal/hunter-and-target',
      'end/villagers-won',
    ]);
    expect(shownRoles()).toEqual([['HUNTER', 'WEREWOLF']]);
  });

  it('village killed lover → partner dies of grief', async () => {
    const loverA = addPlayer('LoverA', 'a-id', 'VILLAGER');
    const loverB = addPlayer('LoverB', 'b-id', 'VILLAGER');
    addPlayer('VillagerC', 'c-id', 'VILLAGER');
    const werewolf = addPlayer('Werewolf', 'w-id', 'WEREWOLF');
    game.setLovers(['a-id', 'b-id']);

    eventsActions.handleDayVote('b-id', 'a-id');
    eventsActions.handleDayVote('c-id', 'a-id');
    eventsActions.handleDayVote('w-id', 'a-id');
    const resolution = eventsActions.handleDayVote('a-id', 'w-id');
    await tick();
    endTheTalk(game, eventsActions);
    await resolution;

    expect(loverA.isAlive).toBe(false);
    expect(loverB.isAlive).toBe(false);
    expect(werewolf.isAlive).toBe(true);
    // One villager vs one werewolf left → the game goes on
    expect(playedAudio().slice(0, 5)).toEqual([
      'day/village-has-voted',
      'day/someone-is-condemned',
      'day/victim-had-a-lover',
      'reveal/lovers',
      'night/village-falls-asleep',
    ]);
  });

  it('village killed lover which is the hunter → partner grieves AND hunter shoots', async () => {
    const hunterLover = addPlayer('HunterLover', 'h-id', 'HUNTER');
    const partner = addPlayer('Partner', 'p-id', 'VILLAGER');
    const villager = addPlayer('Villager', 'c-id', 'VILLAGER');
    const werewolf = addPlayer('Werewolf', 'w-id', 'WEREWOLF');
    game.setLovers(['h-id', 'p-id']);

    eventsActions.handleDayVote('p-id', 'h-id');
    eventsActions.handleDayVote('c-id', 'h-id');
    eventsActions.handleDayVote('w-id', 'h-id');
    const resolution = eventsActions.handleDayVote('h-id', 'c-id');
    await tick();

    // Both lovers are dead before the hunter takes his shot
    expect(hunterLover.isAlive).toBe(false);
    expect(partner.isAlive).toBe(false);
    expect(targetedSockets()).toContain('h-id');

    eventsActions.submitHunterPick('w-id');
    await resolution;

    expect(werewolf.isAlive).toBe(false);
    expect(villager.isAlive).toBe(true);
    expect(playedAudio()).toEqual([
      'day/village-has-voted',
      'day/someone-is-condemned',
      'day/victim-had-a-lover',
      'day/hunter-takes-last-shot',
      'hunter/fires',
      'reveal/hunter-lover-and-target',
      'end/villagers-won',
    ]);
    expect(shownRoles()).toEqual([['HUNTER', 'VILLAGER', 'WEREWOLF']]);
  });

  it('village killed lover whose partner is the hunter → grieving hunter shoots', async () => {
    const lover = addPlayer('Lover', 'l-id', 'VILLAGER');
    const hunterPartner = addPlayer('HunterPartner', 'h-id', 'HUNTER');
    const villager = addPlayer('Villager', 'c-id', 'VILLAGER');
    const werewolf = addPlayer('Werewolf', 'w-id', 'WEREWOLF');
    game.setLovers(['l-id', 'h-id']);

    eventsActions.handleDayVote('h-id', 'l-id');
    eventsActions.handleDayVote('c-id', 'l-id');
    eventsActions.handleDayVote('w-id', 'l-id');
    const resolution = eventsActions.handleDayVote('l-id', 'c-id');
    await tick();

    expect(lover.isAlive).toBe(false);
    expect(hunterPartner.isAlive).toBe(false);
    expect(targetedSockets()).toContain('h-id');

    eventsActions.submitHunterPick('w-id');
    await resolution;

    expect(werewolf.isAlive).toBe(false);
    expect(villager.isAlive).toBe(true);
    expect(playedAudio()).toEqual([
      'day/village-has-voted',
      'day/someone-is-condemned',
      'day/victim-had-a-lover',
      'day/grieving-lover-is-hunter',
      'hunter/fires',
      'reveal/hunter-lover-and-target',
      'end/villagers-won',
    ]);
    // He comes first, whoever of the two died first
    expect(shownRoles()).toEqual([['HUNTER', 'VILLAGER', 'WEREWOLF']]);
  });

  it("hunter's revenge target can itself be a lover → grief cascades", async () => {
    const hunter = addPlayer('Hunter', 'h-id', 'HUNTER');
    const loverA = addPlayer('LoverA', 'a-id', 'VILLAGER');
    const loverB = addPlayer('LoverB', 'b-id', 'VILLAGER');
    const werewolf = addPlayer('Werewolf', 'w-id', 'WEREWOLF');
    game.setLovers(['a-id', 'b-id']);

    eventsActions.handleDayVote('a-id', 'h-id');
    eventsActions.handleDayVote('b-id', 'h-id');
    eventsActions.handleDayVote('w-id', 'h-id');
    const resolution = eventsActions.handleDayVote('h-id', 'a-id');
    await tick();

    eventsActions.submitHunterPick('a-id');
    await resolution;

    expect(hunter.isAlive).toBe(false);
    expect(loverA.isAlive).toBe(false);
    expect(loverB.isAlive).toBe(false);
    expect(werewolf.isAlive).toBe(true);
    expect(playedAudio().slice(2, 6)).toEqual([
      'day/hunter-takes-last-shot',
      'hunter/fires',
      'day/victim-had-a-lover',
      'reveal/hunter-target-and-lover',
    ]);
  });

  it('day vote tie → nobody dies and the game moves on', async () => {
    const villagerA = addPlayer('VillagerA', 'a-id', 'VILLAGER');
    const villagerB = addPlayer('VillagerB', 'b-id', 'VILLAGER');
    const villagerC = addPlayer('VillagerC', 'c-id', 'VILLAGER');
    const werewolf = addPlayer('Werewolf', 'w-id', 'WEREWOLF');

    eventsActions.handleDayVote('a-id', 'w-id');
    eventsActions.handleDayVote('b-id', 'w-id');
    eventsActions.handleDayVote('c-id', 'a-id');
    const resolution = eventsActions.handleDayVote('w-id', 'a-id');
    await tick();
    endTheTalk(game, eventsActions);
    await resolution;

    expect(villagerA.isAlive).toBe(true);
    expect(villagerB.isAlive).toBe(true);
    expect(villagerC.isAlive).toBe(true);
    expect(werewolf.isAlive).toBe(true);

    const tieCall = emitSpy.mock.calls.find(
      (call) => call[0] === 'day:vote-tie'
    );

    expect(tieCall?.[1]).toEqual(
      expect.arrayContaining(['VillagerA', 'Werewolf'])
    );
    expect(playedAudio()).toContain('day/nobody-is-executed');
    expect(playedAudio()).not.toContain('day/village-has-voted');
  });

  it('hunter pick with no pending day-vote resolution falls back to the night flow', () => {
    expect(eventsActions.submitHunterPick('anyone')).toBe(false);
  });

  it('waits for the hunter until the shot is given up, then nobody is shot', async () => {
    vi.useFakeTimers();

    try {
      const hunter = addPlayer('Hunter', 'h-id', 'HUNTER');
      const villagerA = addPlayer('VillagerA', 'a-id', 'VILLAGER');
      const villagerB = addPlayer('VillagerB', 'b-id', 'VILLAGER');
      const werewolf = addPlayer('Werewolf', 'w-id', 'WEREWOLF');
      vi.spyOn(segmentsManager, 'advanceSegment').mockResolvedValue(undefined);

      eventsActions.handleDayVote('a-id', 'h-id');
      eventsActions.handleDayVote('b-id', 'h-id');
      eventsActions.handleDayVote('w-id', 'h-id');
      const resolution = eventsActions.handleDayVote('h-id', 'a-id');
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(eventsActions.hasPendingHunterPick()).toBe(true);

      eventsActions.giveUpHunterPick();
      await vi.advanceTimersByTimeAsync(0);
      endTheTalk(game, eventsActions);
      await resolution;

      expect(hunter.isAlive).toBe(false);
      expect(werewolf.isAlive).toBe(true);
      expect(villagerA.isAlive).toBe(true);
      expect(villagerB.isAlive).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
