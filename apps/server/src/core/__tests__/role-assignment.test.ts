import { maxWerewolfCount } from '@repo/types';
import { describe, expect, it } from 'vitest';
import { buildRolesList } from '@/core/role-assignment';

describe('buildRolesList', () => {
  it('deals only villagers below 4 players', () => {
    expect(buildRolesList(3)).toEqual(['VILLAGER', 'VILLAGER', 'VILLAGER']);
  });

  it('leaves no slot for the Seer at 4 players', () => {
    expect(buildRolesList(4)).toEqual(['WEREWOLF', 'CUPID', 'WITCH', 'HUNTER']);
  });

  it('adds the Seer from 5 players up', () => {
    expect(buildRolesList(5)).toEqual([
      'WEREWOLF',
      'CUPID',
      'WITCH',
      'HUNTER',
      'SEER',
    ]);
  });

  it('scales werewolves to a third and fills the rest with villagers', () => {
    const roles = buildRolesList(9);

    expect(roles).toHaveLength(9);
    expect(roles.filter((r) => r === 'WEREWOLF')).toHaveLength(3);
    expect(roles.filter((r) => r === 'VILLAGER')).toHaveLength(2);
  });

  it('deals the chosen number of werewolves, villagers making up for it', () => {
    const roles = buildRolesList(15, 4);

    expect(roles).toHaveLength(15);
    expect(roles.filter((r) => r === 'WEREWOLF')).toHaveLength(4);
    expect(roles.filter((r) => r === 'VILLAGER')).toHaveLength(7);
  });

  it('never lets the werewolves outnumber the others or take a special seat', () => {
    for (let players = 5; players <= 32; players++) {
      const roles = buildRolesList(players, 32);
      const werewolves = roles.filter((r) => r === 'WEREWOLF').length;

      expect(roles).toHaveLength(players);
      expect(roles).toContain('SEER');
      expect(werewolves).toBe(maxWerewolfCount(players));
      expect(werewolves).toBeLessThan(players - werewolves);
    }
  });
});
