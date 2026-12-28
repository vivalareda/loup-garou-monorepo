import type { DeathCause, Role } from '@repo/types';

/** How each role is shown to players: its French name. */
export const ROLES: Record<Role, { label: string }> = {
  WEREWOLF: { label: 'Loup-Garou' },
  VILLAGER: { label: 'Villageois' },
  WITCH: { label: 'Sorcière' },
  CUPID: { label: 'Cupidon' },
  HUNTER: { label: 'Chasseur' },
  SEER: { label: 'Voyante' },
};

/** How a dead player is told what killed them. */
export const DEATH_LINES: Record<DeathCause, string> = {
  WEREWOLVES: 'Dévoré par les loups-garous',
  WITCH_POISON: 'Empoisonné par la sorcière',
  DAY_VOTE: 'Éliminé par le village',
  HUNTER_REVENGE: 'Abattu par le chasseur',
  PARTNER_SUICIDE: 'Mort de chagrin',
  LEFT_GAME: 'Parti du village',
};
