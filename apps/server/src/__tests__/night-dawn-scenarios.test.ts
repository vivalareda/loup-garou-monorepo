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
import { SEGMENT_ORDER, SegmentsManager } from '@/segments/segments-manager';
import { EventsActions } from '@/server/events-actions';
import type { Broadcaster } from '@/server/broadcaster';

const tick = () => new Promise((resolve) => setImmediate(resolve));

describe('Night dawn death scenarios', () => {
  let mockIo: Broadcaster;
  let emitSpy: ReturnType<typeof vi.fn>;
  let game: Game;
  let deathManager: DeathManager;
  let audioManager: AudioManager;
  let segmentsManager: SegmentsManager;
  let eventsActions: EventsActions;
  let playAudioSpy: MockInstance;

  beforeEach(() => {
    emitSpy = vi.fn();
    mockIo = {
      to: vi.fn().mockReturnThis(),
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

  const jumpToDay = () => {
    const daySegmentIndex = SEGMENT_ORDER.indexOf('DAY');

    segmentsManager.currentSegment = daySegmentIndex;
  };

  const playedAudio = () => playAudioSpy.mock.calls.map((call) => call[0]);

  it('plain night death (Branch D + queue cascade)', async () => {
    const victim = addPlayer('VillagerA', 'a-id', 'VILLAGER');
    const villagerB = addPlayer('VillagerB', 'b-id', 'VILLAGER');
    addPlayer('VillagerC', 'c-id', 'VILLAGER');
    addPlayer('Werewolf', 'w-id', 'WEREWOLF');
    game.addPendingDeath('a-id', 'WEREWOLVES');

    jumpToDay();
    segmentsManager.playSegment();
    await tick();

    expect(victim.isAlive).toBe(false);
    expect(villagerB.isAlive).toBe(true);
    expect(game.getDeathQueue()).toHaveLength(0);
    expect(playedAudio()).toEqual([
      'dawn/village-wakes-up',
      'dawn/someone-died',
      'day/debate-begins',
    ]);
  });

  /** p0 to p6, the last two of them in love, against a werewolf. */
  const seatVillage = ({ hunter }: { hunter: boolean }) => {
    addPlayer('p0', 'p0', hunter ? 'HUNTER' : 'VILLAGER');

    for (let seat = 1; seat < 7; seat++) {
      addPlayer(`p${seat}`, `p${seat}`, 'VILLAGER');
    }

    addPlayer('Werewolf', 'w-id', 'WEREWOLF');
    game.setLovers(['p5', 'p6']);
  };

  it.each([
    { dead: ['p1'], told: ['dawn/someone-died'] },
    { dead: ['p1', 'p2'], told: ['dawn/two-died'] },
    { dead: ['p1', 'p2', 'p3'], told: ['dawn/many-died'] },
    // Hit once or both, the couple are the same two deaths
    { dead: ['p5'], told: ['dawn/victim-had-a-lover'] },
    { dead: ['p5', 'p6'], told: ['dawn/victim-had-a-lover'] },
    {
      dead: ['p5', 'p1'],
      told: ['dawn/victim-had-a-lover', 'dawn/someone-else-died'],
    },
  ])('tells how many died: $dead', async ({ dead, told }) => {
    seatVillage({ hunter: false });

    for (const sid of dead) {
      game.addPendingDeath(sid, 'WEREWOLVES');
    }

    jumpToDay();
    segmentsManager.playSegment();
    await tick();

    expect(playedAudio()).toEqual([
      'dawn/village-wakes-up',
      ...told,
      'day/debate-begins',
    ]);
  });

  it.each([
    { dead: ['p0', 'p1'], told: ['dawn/two-died'] },
    {
      dead: ['p0', 'p5'],
      told: ['dawn/victim-had-a-lover', 'dawn/someone-else-died'],
    },
  ])('tells how many died with the hunter: $dead', async ({ dead, told }) => {
    seatVillage({ hunter: true });

    for (const sid of dead) {
      game.addPendingDeath(sid, 'WEREWOLVES');
    }

    jumpToDay();
    segmentsManager.playSegment();
    await tick();

    expect(playedAudio()).toEqual([
      'dawn/village-wakes-up',
      ...told,
      'dawn/hunter-takes-last-shot',
    ]);
  });

  it.each([
    { dead: ['p0'], told: 'dawn/hunter-shot-a-lover' },
    // That line counts three deaths
    { dead: ['p0', 'p1'], told: 'day/victim-had-a-lover' },
  ])(
    'never tells a wrong count when the hunter shoots a lover: $dead',
    async ({ dead, told }) => {
      seatVillage({ hunter: true });

      for (const sid of dead) {
        game.addPendingDeath(sid, 'WEREWOLVES');
      }

      jumpToDay();
      segmentsManager.playSegment();
      await tick();
      eventsActions.submitHunterPick('p5');
      await tick();

      expect(playedAudio().slice(-2)).toEqual([
        told,
        'day/debate-begins-after-hunter',
      ]);
    }
  );

  it('tells of another death besides the hunter and his lover', async () => {
    seatVillage({ hunter: true });
    game.setLovers(['p0', 'p2']);
    game.addPendingDeath('p0', 'WEREWOLVES');
    game.addPendingDeath('p1', 'WITCH_POISON');

    jumpToDay();
    segmentsManager.playSegment();
    await tick();

    expect(playedAudio()).toEqual([
      'dawn/village-wakes-up',
      'dawn/hunter-and-lover-died',
      'dawn/someone-else-died',
    ]);
  });

  it('tells of another death before the grieving hunter shoots', async () => {
    seatVillage({ hunter: true });
    game.setLovers(['p0', 'p2']);
    game.addPendingDeath('p2', 'WEREWOLVES');
    game.addPendingDeath('p1', 'WITCH_POISON');

    jumpToDay();
    segmentsManager.playSegment();
    await tick();

    expect(playedAudio()).toEqual([
      'dawn/village-wakes-up',
      'dawn/victim-had-a-lover',
      'dawn/someone-else-died',
      'dawn/grieving-lover-is-hunter',
    ]);
  });

  it('counts a player who left during the night', async () => {
    seatVillage({ hunter: false });
    game.addPendingDeath('p1', 'WEREWOLVES');
    const leaver = game.getPlayerBySocketId('p2');

    if (leaver) {
      game.handleDisconnect('p2');
      game.recordNightDeparture(leaver);
    }

    jumpToDay();
    segmentsManager.playSegment();
    await tick();

    expect(playedAudio()).toContain('dawn/two-died');
  });

  it('no deaths at all (Branch D)', async () => {
    addPlayer('VillagerA', 'a-id', 'VILLAGER');
    addPlayer('VillagerB', 'b-id', 'VILLAGER');
    addPlayer('VillagerC', 'c-id', 'VILLAGER');
    addPlayer('Werewolf', 'w-id', 'WEREWOLF');

    jumpToDay();
    segmentsManager.playSegment();
    await tick();

    expect(playedAudio()).toContain('dawn/nobody-died');
    expect(game.getAlivePlayers().length).toBe(4);
  });

  it('lover dies, partner not hunter (Branch C)', async () => {
    const loverA = addPlayer('LoverA', 'a-id', 'VILLAGER');
    const loverB = addPlayer('LoverB', 'b-id', 'VILLAGER');
    addPlayer('VillagerC', 'c-id', 'VILLAGER');
    addPlayer('VillagerD', 'd-id', 'VILLAGER');
    addPlayer('Werewolf', 'w-id', 'WEREWOLF');
    game.setLovers(['a-id', 'b-id']);
    game.addPendingDeath('a-id', 'WEREWOLVES');

    jumpToDay();
    segmentsManager.playSegment();
    await tick();

    expect(loverA.isAlive).toBe(false);
    expect(loverB.isAlive).toBe(false);
    expect(game.getDeathQueue()).toHaveLength(0);
    expect(playedAudio().slice(0, 2)).toEqual([
      'dawn/village-wakes-up',
      'dawn/victim-had-a-lover',
    ]);
  });

  it('hunter (not lover) dies (Branch A)', async () => {
    const hunter = addPlayer('Hunter', 'h-id', 'HUNTER');
    const victim = addPlayer('VillagerA', 'a-id', 'VILLAGER');
    addPlayer('VillagerB', 'b-id', 'VILLAGER');
    addPlayer('VillagerC', 'c-id', 'VILLAGER');
    addPlayer('Werewolf', 'w-id', 'WEREWOLF');

    game.addPendingDeath('h-id', 'WEREWOLVES');

    jumpToDay();
    segmentsManager.playSegment();
    await tick();

    expect(emitSpy.mock.calls.map((c) => c[0])).toContain(
      'hunter:pick-required'
    );
    expect(hunter.isAlive).toBe(true);
    expect(playedAudio()).toEqual([
      'dawn/village-wakes-up',
      'dawn/someone-died',
      'dawn/hunter-takes-last-shot',
    ]);

    eventsActions.submitHunterPick('a-id');
    await tick();

    expect(victim.isAlive).toBe(false);
    expect(hunter.isAlive).toBe(false);
    expect(game.getDeathQueue()).toHaveLength(0);
  });

  it('lover dies, surviving partner is the hunter (Branch B)', async () => {
    const lover = addPlayer('Lover', 'l-id', 'VILLAGER');
    const hunterPartner = addPlayer('HunterPartner', 'h-id', 'HUNTER');
    const victim = addPlayer('Victim', 'v-id', 'VILLAGER');
    addPlayer('Villager', 'x-id', 'VILLAGER');
    addPlayer('Werewolf', 'w-id', 'WEREWOLF');
    game.setLovers(['l-id', 'h-id']);
    game.addPendingDeath('l-id', 'WEREWOLVES');

    jumpToDay();
    segmentsManager.playSegment();
    await tick();

    expect(emitSpy.mock.calls.map((c) => c[0])).toContain(
      'hunter:pick-required'
    );
    expect(hunterPartner.isAlive).toBe(true);
    expect(playedAudio().slice(0, 3)).toEqual([
      'dawn/village-wakes-up',
      'dawn/victim-had-a-lover',
      'dawn/grieving-lover-is-hunter',
    ]);

    eventsActions.submitHunterPick('v-id');
    await tick();

    expect(victim.isAlive).toBe(false);
    // lover (l-id) dies — queued death processed by dayAction.
    // hunterPartner (h-id) dies of grief, after his last shot.
    expect(lover.isAlive).toBe(false);
    expect(hunterPartner.isAlive).toBe(false);
    expect(game.getDeathQueue()).toHaveLength(0);
  });

  it('pick with nothing pending returns false', () => {
    addPlayer('Villager', 'a-id', 'VILLAGER');
    addPlayer('Werewolf', 'w-id', 'WEREWOLF');
    expect(eventsActions.submitHunterPick('anyone')).toBe(false);
  });
});
