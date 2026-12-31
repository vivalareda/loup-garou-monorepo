import { MAX_PLAYER_COUNT, MIN_PLAYER_COUNT } from '@repo/types';
import { describe, expect, it } from 'vitest';
import { describeExtraRoles } from '@/lib/extra-roles';

const describeLobby = (
  roleCount: number,
  playerCount: number,
  {
    isOpen = false,
    werewolfCount = null,
  }: { isOpen?: boolean; werewolfCount?: number | null } = {}
) => describeExtraRoles({ roleCount, playerCount, isOpen, werewolfCount });

describe('describeExtraRoles', () => {
  it.each([
    [4, 7, 'Un seul des 4 rôles en plus sera tiré au sort.'],
    [4, 8, '2 des 4 rôles en plus seront tirés au sort.'],
    [4, 9, '2 des 4 rôles en plus seront tirés au sort.'],
    [4, 10, '3 des 4 rôles en plus seront tirés au sort.'],
    [2, 7, 'Un seul des 2 rôles en plus sera tiré au sort.'],
  ])('says how many of %s are dealt to %s players', (roles, players, line) => {
    expect(describeLobby(roles, players)).toBe(line);
    expect(describeLobby(roles, players, { isOpen: true })).toBe(line);
  });

  it('says nothing once all of them are dealt', () => {
    expect(describeLobby(4, 11)).toBeNull();
    expect(describeLobby(2, 8)).toBeNull();
    expect(describeLobby(1, 7)).toBeNull();
  });

  it('says that none is dealt to a small table', () => {
    expect(describeLobby(4, 6)).toBe('À 6 joueurs, aucun ne sera distribué.');
    expect(describeLobby(1, 6)).toBe('À 6 joueurs, il ne sera pas distribué.');
  });

  it('doesn’t conclude while the lobby fills up', () => {
    expect(describeLobby(4, 1, { isOpen: true })).toBe(
      'Aucun pour l’instant, faute de joueurs.'
    );
    expect(describeLobby(1, 6, { isOpen: true })).toBe(
      'Pas pour l’instant, faute de joueurs.'
    );
  });

  it('counts the werewolves the creator chose', () => {
    expect(describeLobby(4, 8, { werewolfCount: 1 })).toBe(
      '3 des 4 rôles en plus seront tirés au sort.'
    );
    expect(describeLobby(4, 8, { werewolfCount: 3 })).toBe(
      'Un seul des 4 rôles en plus sera tiré au sort.'
    );
  });

  it('never announces a single role as a draw', () => {
    for (let count = MIN_PLAYER_COUNT; count <= MAX_PLAYER_COUNT; count += 1) {
      expect(describeLobby(1, count) ?? '').not.toContain('tiré');
    }
  });
});
