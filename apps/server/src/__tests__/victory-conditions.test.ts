import type { Role } from '@repo/types';
import { describe, expect, it, vi } from 'vitest';
import { DeathManager } from '@/core/death-manager';
import { Game } from '@/core/game';
import type { Broadcaster } from '@/server/broadcaster';

/**
 * Table-driven matrix for checkIfWinner: each side wins once the other has
 * nobody left alive, however outnumbered it was before that.
 */

type Scenario = {
  name: string;
  /** Living players on the villager team (roles). */
  villagers: Role[];
  /** Living werewolf count. */
  werewolves: number;
  /** Dead players to register on each team (still on the team lists). */
  deadVillagers?: Role[];
  deadWerewolves?: number;
  expected: 'villagers' | 'werewolves' | null;
};

const scenarios: Scenario[] = [
  {
    name: 'no werewolves left → villagers win',
    villagers: ['VILLAGER', 'WITCH'],
    werewolves: 0,
    deadWerewolves: 2,
    expected: 'villagers',
  },
  {
    name: 'no villagers left → werewolves win',
    villagers: [],
    werewolves: 2,
    deadVillagers: ['VILLAGER', 'VILLAGER'],
    expected: 'werewolves',
  },
  {
    name: 'wolves outnumbered (1 wolf vs 3 villagers) → game continues',
    villagers: ['VILLAGER', 'VILLAGER', 'CUPID'],
    werewolves: 1,
    expected: null,
  },
  {
    name: 'as many wolves as villagers → game continues',
    villagers: ['VILLAGER', 'HUNTER', 'CUPID'],
    werewolves: 3,
    expected: null,
  },
  {
    name: '2 wolves vs 1 villager → game continues',
    villagers: ['VILLAGER'],
    werewolves: 2,
    deadVillagers: ['WITCH'],
    expected: null,
  },
  {
    name: '1 wolf vs 1 villager → game continues',
    villagers: ['VILLAGER'],
    werewolves: 1,
    expected: null,
  },
];

function buildGame(scenario: Scenario) {
  const mockIo = {
    to: vi.fn().mockReturnThis(),
    emit: vi.fn(),
  } satisfies Broadcaster;

  const deathManager = new DeathManager();
  const game = new Game(mockIo, deathManager);
  let sidCounter = 0;

  const add = (role: Role, alive: boolean, team: 'V' | 'W') => {
    const player = game.addPlayer(`P${sidCounter}`, `sid-${sidCounter}`);
    sidCounter++;
    player.setRole(role);
    game.setPlayerTeams(player);

    if (team === 'V' && role !== 'VILLAGER') {
      game.setSpecialRolePlayer(player);
    }

    if (!alive) {
      player.setIsAlive(false);
    }
  };

  for (const role of scenario.villagers) {
    add(role, true, 'V');
  }

  for (const role of scenario.deadVillagers ?? []) {
    add(role, false, 'V');
  }

  for (let i = 0; i < scenario.werewolves; i++) {
    add('WEREWOLF', true, 'W');
  }

  for (let i = 0; i < (scenario.deadWerewolves ?? 0); i++) {
    add('WEREWOLF', false, 'W');
  }

  return game;
}

describe('checkIfWinner victory matrix', () => {
  it.each(scenarios)('$name', (scenario) => {
    const game = buildGame(scenario);
    expect(game.checkIfWinner()).toBe(scenario.expected);
  });

  it('an empty game reports no winner (empty lobby cannot be a village victory)', () => {
    const mockIo = {
      to: vi.fn().mockReturnThis(),
      emit: vi.fn(),
    } satisfies Broadcaster;

    const game = new Game(mockIo, new DeathManager());
    expect(game.checkIfWinner()).toBeNull();
  });
});
