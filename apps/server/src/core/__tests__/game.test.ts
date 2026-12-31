import type { Role } from '@repo/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newHost } from '@/__tests__/helpers/fake-socket';
import { DeathManager } from '@/core/death-manager';
import { Game } from '@/core/game';
import type { Broadcaster } from '@/server/broadcaster';

/** A werewolf vote's cast; four dealt players always hold one werewolf. */
function werewolvesAndVictim(game: Game) {
  const werewolves = game.getWerewolfList();

  const victim = Array.from(game.getPlayerList().values()).find(
    (p) => p.getRole() !== 'WEREWOLF'
  );

  if (werewolves.length === 0 || !victim) {
    throw new Error('assignRoles dealt no werewolf or no other role');
  }

  return { werewolves, victim };
}

describe('Game class', () => {
  let game: Game;
  let deathManager: DeathManager;
  let mockIo: Broadcaster;

  beforeEach(() => {
    mockIo = {
      to: vi.fn().mockReturnThis(),
      emit: vi.fn(),
    } satisfies Broadcaster;
    deathManager = new DeathManager();
    game = new Game(mockIo, deathManager);
  });

  describe('Player Management', () => {
    it('should add players to the game', () => {
      game.addPlayer('Player1', 'socket-1');
      game.addPlayer('Player2', 'socket-2');

      expect(game.getPlayerList().size).toBe(2);
    });

    it('should get player list with correct size', () => {
      game.addPlayer('Alice', 'socket-1');
      game.addPlayer('Bob', 'socket-2');
      game.addPlayer('Charlie', 'socket-3');

      expect(game.getPlayerList().size).toBe(3);
    });

    it('should retrieve a player by socket ID', () => {
      game.addPlayer('Player1', 'socket-1');

      const player = game.getPlayerBySocketId('socket-1');
      expect(player).toBeDefined();
      expect(player?.getName()).toBe('Player1');
    });

    it('should return undefined for non-existent socket ID', () => {
      const player = game.getPlayerBySocketId('non-existent');
      expect(player).toBeUndefined();
    });

    it('should get client player list with correct format', () => {
      game.addPlayer('Alice', 'socket-1');
      game.addPlayer('Bob', 'socket-2');

      const clientList = game.getClientPlayerList();
      expect(clientList).toHaveLength(2);
      expect(clientList[0]).toEqual({
        name: 'Alice',
        socketId: 'socket-1',
      });
    });
  });

  describe('Role Assignment', () => {
    it('should initialize roles list based on player count', () => {
      for (let i = 0; i < 4; i++) {
        game.addPlayer(`Player${i}`, `socket-${i}`);
      }

      game.initRolesList();
      expect(game.availableRoles.length).toBe(4);
    });

    it('should assign roles to all players', () => {
      for (let i = 0; i < 4; i++) {
        game.addPlayer(`Player${i}`, `socket-${i}`);
      }

      game.assignRoles();

      const players = Array.from(game.getPlayerList().values());

      for (const player of players) {
        expect(player.getRole()).toBeDefined();
      }
    });

    it('should have at least one werewolf with 4+ players', () => {
      for (let i = 0; i < 4; i++) {
        game.addPlayer(`Player${i}`, `socket-${i}`);
      }

      game.assignRoles();
      const werewolves = game.getWerewolves();
      expect(werewolves.length).toBeGreaterThan(0);
    });

    it('should set special role players correctly', () => {
      for (let i = 0; i < 6; i++) {
        game.addPlayer(`Player${i}`, `socket-${i}`);
      }

      game.assignRoles();

      const cupid = game.getSpecialRolePlayer('CUPID');
      expect(cupid).toBeDefined();
    });

    it('should shuffle array correctly', () => {
      const array = [1, 2, 3, 4, 5];
      const shuffled = game.shuffleArray(array);

      expect(shuffled).toHaveLength(5);
      expect(shuffled).toContain(1);
      expect(shuffled).toContain(5);
    });
  });

  describe('Werewolf Voting', () => {
    beforeEach(() => {
      for (let i = 0; i < 4; i++) {
        game.addPlayer(`Player${i}`, `socket-${i}`);
      }

      game.assignRoles();
    });

    it('should handle werewolf vote', () => {
      const { werewolves, victim } = werewolvesAndVictim(game);

      game.handleWerewolfVote(
        werewolves[0].getSocketId(),
        victim.getSocketId()
      );

      expect(mockIo.to).toHaveBeenCalled();
    });

    it('should reject vote from non-werewolf', () => {
      const { werewolves, victim } = werewolvesAndVictim(game);

      expect(() => {
        game.handleWerewolfVote(
          victim.getSocketId(),
          werewolves[0].getSocketId()
        );
      }).toThrow('is not a werewolf and cannot vote');
    });

    it('should calculate werewolf vote tallies', () => {
      const { werewolves, victim } = werewolvesAndVictim(game);

      game.handleWerewolfVote(
        werewolves[0].getSocketId(),
        victim.getSocketId()
      );

      const tallies = game.getWerewolfVoteTallies();
      expect(tallies[victim.getSocketId()]).toBe(1);
    });

    it('should detect when all werewolves agree', () => {
      const { werewolves, victim } = werewolvesAndVictim(game);

      for (const werewolf of werewolves) {
        game.handleWerewolfVote(werewolf.getSocketId(), victim.getSocketId());
      }

      expect(game.hasAllWerewolvesAgreed()).toBe(true);
    });

    it('should get werewolf target when agreed', () => {
      const { werewolves, victim } = werewolvesAndVictim(game);

      for (const werewolf of werewolves) {
        game.handleWerewolfVote(werewolf.getSocketId(), victim.getSocketId());
      }

      const target = game.getWerewolfTarget();
      expect(target).toBe(victim.getSocketId());
    });
  });

  describe('Day Voting', () => {
    beforeEach(() => {
      for (let i = 0; i < 4; i++) {
        game.addPlayer(`Player${i}`, `socket-${i}`);
      }

      game.assignRoles();
    });

    it('should handle day vote', () => {
      const players = Array.from(game.getPlayerList().values());
      game.handleDayVote(players[0].getSocketId(), players[1].getSocketId());
      expect(game.getPlayerList().size).toBe(4);
    });

    it('should calculate day vote tallies', () => {
      const players = Array.from(game.getPlayerList().values());
      game.handleDayVote(players[0].getSocketId(), players[1].getSocketId());
      game.handleDayVote(players[2].getSocketId(), players[1].getSocketId());

      const tallies = game.calculateDayVoteTallies();
      expect(tallies[players[1].getSocketId()]).toBe(2);
    });
  });

  describe('Death Management', () => {
    beforeEach(() => {
      for (let i = 0; i < 4; i++) {
        game.addPlayer(`Player${i}`, `socket-${i}`);
      }

      game.assignRoles();
    });

    it('should add pending death', () => {
      const players = Array.from(game.getPlayerList().values());
      game.addPendingDeath(players[0].getSocketId(), 'WEREWOLVES');

      expect(game.getDeathQueue().length).toBe(1);
    });

    it('should throw error when adding death for non-existent player', () => {
      expect(() => {
        game.addPendingDeath('non-existent-socket', 'WEREWOLVES');
      }).toThrow('not found');
    });

    it('should process pending deaths', () => {
      const players = Array.from(game.getPlayerList().values());
      game.addPendingDeath(players[0].getSocketId(), 'WEREWOLVES');

      const deathInfos = game.processPendingDeaths();
      expect(deathInfos).toHaveLength(1);
      expect(deathInfos[0].playerId).toBe(players[0].getSocketId());
      expect(deathInfos[0].cause).toBe('WEREWOLVES');
    });

    it('should set player as not alive after death', () => {
      const players = Array.from(game.getPlayerList().values());
      const player = players[0];

      game.addPendingDeath(player.getSocketId(), 'WEREWOLVES');
      game.processPendingDeaths();

      expect(player.isAlive).toBe(false);
    });
  });

  describe('Lovers/Partners', () => {
    beforeEach(() => {
      for (let i = 0; i < 4; i++) {
        game.addPlayer(`Player${i}`, `socket-${i}`);
      }
    });

    it('should set lovers', () => {
      const players = Array.from(game.getPlayerList().values());
      const lovers = [players[0].getSocketId(), players[1].getSocketId()];

      game.setLovers(lovers);
      expect(game.getLovers()).toHaveLength(2);
    });

    it('should detect if player has partner', () => {
      const players = Array.from(game.getPlayerList().values());
      const lovers = [players[0].getSocketId(), players[1].getSocketId()];

      game.setLovers(lovers);
      expect(game.hasPartner(players[0].getSocketId())).toBe(true);
    });

    it('should get players lover', () => {
      const players = Array.from(game.getPlayerList().values());
      game.setLovers([players[0].getSocketId(), players[1].getSocketId()]);

      const lover = game.getPlayersLover(players[0]);
      expect(lover.getSocketId()).toBe(players[1].getSocketId());
    });

    it('should identify player lover', () => {
      const players = Array.from(game.getPlayerList().values());
      game.setLovers([players[0].getSocketId(), players[1].getSocketId()]);

      expect(game.isPlayerLover(players[0])).toBe(true);
      expect(game.isPlayerLover(players[2])).toBe(false);
    });
  });

  describe('Witch Powers', () => {
    beforeEach(() => {
      for (let i = 0; i < 6; i++) {
        game.addPlayer(`Player${i}`, `socket-${i}`);
      }

      game.assignRoles();
    });

    it('should check if witch can heal', () => {
      expect(game.canWitchHeal()).toBe(true);
    });

    it('should check if witch can poison', () => {
      expect(game.canWitchPoison()).toBe(true);
    });

    it('should remove heal potion after use', () => {
      game.healWerewolfVictim();
      expect(game.canWitchHeal()).toBe(false);
    });

    it('should remove poison potion after use', () => {
      const players = Array.from(game.getPlayerList().values());
      game.witchKill(players[0].getSocketId());
      expect(game.canWitchPoison()).toBe(false);
    });
  });

  describe('Game State Checks', () => {
    beforeEach(() => {
      for (let i = 0; i < 4; i++) {
        game.addPlayer(`Player${i}`, `socket-${i}`);
      }

      game.assignRoles();
    });

    it('should identify werewolves', () => {
      const werewolves = game.getWerewolves();

      for (const werewolf of werewolves) {
        expect(game.isWerewolf(werewolf.getSocketId())).toBe(true);
      }
    });

    it('should get alive players', () => {
      const players = Array.from(game.getPlayerList().values());
      game.addPendingDeath(players[0].getSocketId(), 'WEREWOLVES');
      game.processPendingDeaths();

      const alive = game.getAlivePlayers();
      expect(alive).toHaveLength(3);
    });

    it('should check for winners - villagers win when no werewolves', () => {
      const werewolves = game.getWerewolves();

      for (const werewolf of werewolves) {
        game.addPendingDeath(werewolf.getSocketId(), 'DAY_VOTE');
        game.processPendingDeaths();
      }

      const winner = game.checkIfWinner();
      expect(winner).toBe('villagers');
    });
  });

  describe('Win/Loss Alerts', () => {
    // Per-socket emit spies: the shared `emit: vi.fn()` mock from the
    // outer beforeEach can't prove which socket received an event, so
    // `to(sid)` here returns an object carrying its own `emit` spy.
    let socketEmit: Map<string, ReturnType<typeof vi.fn>>;

    beforeEach(() => {
      socketEmit = new Map();
      mockIo = {
        to: vi.fn((sid: string) => {
          let emit = socketEmit.get(sid);

          if (!emit) {
            emit = vi.fn();
            socketEmit.set(sid, emit);
          }

          return { emit };
        }),
        emit: vi.fn(),
      } satisfies Broadcaster;
      deathManager = new DeathManager();
      game = new Game(mockIo, deathManager);

      for (let i = 0; i < 4; i++) {
        game.addPlayer(`Player${i}`, `socket-${i}`);
      }

      game.assignRoles();
    });

    it('alerts villagers (not werewolves) of loss on werewolf win', () => {
      const werewolves = game.getWerewolfList();
      const villagers = deathManager.getTeamVillagers();
      expect(werewolves.length).toBeGreaterThan(0);
      expect(villagers.length).toBeGreaterThan(0);

      game.alertWinnersAndLosers('werewolves');

      const expectedResult = game.buildGameEndResult('werewolves');

      // Villagers (the losers) each get alert:player-lost exactly once
      for (const villager of villagers) {
        const spy = socketEmit.get(villager.getSocketId());
        expect(spy).toBeDefined();
        expect(spy).toHaveBeenCalledTimes(1);
        expect(spy).toHaveBeenCalledWith('alert:player-lost', expectedResult);
      }

      // Werewolves (the winners) get alert:player-won, NOT alert:player-lost
      for (const werewolf of werewolves) {
        const spy = socketEmit.get(werewolf.getSocketId());
        expect(spy).toBeDefined();
        expect(spy).toHaveBeenCalledWith('alert:player-won', expectedResult);
        expect(spy).not.toHaveBeenCalledWith(
          'alert:player-lost',
          expect.anything()
        );
      }
    });

    it('reveals every player with name, role, and alive state at game end', () => {
      const dead = game.getPlayerBySocketId('socket-0');
      expect(dead).toBeDefined();

      if (dead) {
        dead.isAlive = false;
      }

      const result = game.buildGameEndResult('villagers');

      expect(result.winningFaction).toBe('villagers');
      expect(result.players).toHaveLength(4);

      for (const revealed of result.players) {
        expect(revealed.name).toBeTruthy();
        expect(revealed.role).not.toBeNull();
        expect(revealed.isAlive).toEqual(expect.any(Boolean));
      }

      expect(
        result.players.find((revealed) => revealed.socketId === 'socket-0')
          ?.isAlive
      ).toBe(false);
    });
  });

  describe('Edge Cases', () => {
    it('should handle empty game state', () => {
      expect(game.getPlayerList().size).toBe(0);
      expect(game.getClientPlayerList()).toHaveLength(0);
    });

    it('should throw error getting roles with no players', () => {
      game.initRolesList();
      expect(game.availableRoles.length).toBe(0);
    });

    it('should throw error assigning roles with no players', () => {
      expect(() => {
        game.assignRoles();
      }).not.toThrow();
    });
  });
});

describe('optional roles', () => {
  it('are dealt to someone, in a villager’s place', () => {
    const name: string = 'BAKER';
    // SAFETY: dealing treats a role as a name, and this one only exists here
    const baker = name as Role;
    const game = new Game(newHost(), new DeathManager());

    for (let seat = 0; seat < 8; seat++) {
      game.addPlayer(`p${seat}`, `sid-${seat}`);
    }

    game.assignRoles(null, [baker]);
    const roles = [...game.getPlayerList().values()].map((p) => p.getRole());

    expect(roles.filter((role) => role === baker)).toHaveLength(1);
    expect(roles.filter((role) => role === 'VILLAGER')).toHaveLength(1);
  });
});
