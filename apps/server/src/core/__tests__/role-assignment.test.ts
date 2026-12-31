import {
  knownOptionalRoles,
  maxWerewolfCount,
  playersNeededFor,
  type Role,
} from '@repo/types';
import { describe, expect, it } from 'vitest';
import { buildRolesList } from '@/core/role-assignment';

// SAFETY: dealing treats a role as a name, whichever it is
const madeUp = (name: string) => name as Role;

/** Optional roles that only exist here. */
const MADE_UP = [madeUp('BAKER'), madeUp('MILLER'), madeUp('SMITH')];

const dealtMadeUp = (players: number, werewolves: number | null = null) =>
  buildRolesList(players, werewolves, MADE_UP).filter((role) =>
    MADE_UP.includes(role)
  );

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

describe('optional roles', () => {
  it('each take the place of one villager', () => {
    const roles = buildRolesList(12, 3, MADE_UP);

    expect(roles).toHaveLength(12);
    expect(roles).toEqual(expect.arrayContaining(MADE_UP));
    expect(roles.filter((role) => role === 'WEREWOLF')).toHaveLength(3);
    expect(roles.filter((role) => role === 'VILLAGER')).toHaveLength(2);
    expect(roles).toEqual(
      expect.arrayContaining(['CUPID', 'WITCH', 'HUNTER', 'SEER'])
    );
  });

  it('are drawn at random when they do not all fit', () => {
    // 7 players: 2 werewolves, 4 special roles and one villager's place
    const seen = new Set<Role>();

    for (let game = 0; game < 200; game++) {
      const [role, ...others] = dealtMadeUp(7);
      expect(others).toEqual([]);

      if (role) {
        seen.add(role);
      }
    }

    expect(seen).toEqual(new Set(MADE_UP));
  });

  it('never cost a werewolf or a special role, whatever the table', () => {
    for (let players = 4; players <= 32; players++) {
      for (const werewolves of [null, 1, 3, maxWerewolfCount(players)]) {
        const without = buildRolesList(players, werewolves);
        const roles = buildRolesList(players, werewolves, MADE_UP);

        const special = (role: Role) =>
          role !== 'VILLAGER' && !MADE_UP.includes(role);

        expect(roles).toHaveLength(players);
        expect(roles.filter(special)).toEqual(without.filter(special));
      }
    }
  });

  it('are all dealt from the number of players the waiting room asks for', () => {
    for (const werewolves of [null, 1, 2, 5, 15]) {
      const needed = playersNeededFor(MADE_UP.length, werewolves);

      expect(dealtMadeUp(needed, werewolves)).toHaveLength(MADE_UP.length);
      expect(dealtMadeUp(needed - 1, werewolves).length).toBeLessThan(
        MADE_UP.length
      );
    }

    // 3 werewolves, 4 special roles, 3 optional ones
    expect(playersNeededFor(3, null)).toBe(10);
  });

  it('are only those of the known list, each once', () => {
    const known = MADE_UP.map((role) => ({ role, rule: 'Makes something.' }));

    expect(
      knownOptionalRoles(
        ['SMITH', 'WEREWOLF', 'NOBODY', 'BAKER', 'BAKER'],
        known
      )
    ).toEqual(['BAKER', 'SMITH']);
  });
});
