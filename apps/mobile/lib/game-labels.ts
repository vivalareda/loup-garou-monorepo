import { type DeathCause, OPTIONAL_ROLES, type Role } from '@repo/types';

/** How each role is shown to players: its French name. */
export const ROLES: Record<Role, { label: string }> = {
  WEREWOLF: { label: 'Loup-Garou' },
  VILLAGER: { label: 'Villageois' },
  WITCH: { label: 'Sorcière' },
  CUPID: { label: 'Cupidon' },
  HUNTER: { label: 'Chasseur' },
  SEER: { label: 'Voyante' },
  ELDER: { label: 'Ancien' },
  GUARD: { label: 'Salvateur' },
  SCAPEGOAT: { label: 'Bouc émissaire' },
  VILLAGE_IDIOT: { label: 'Idiot du village' },
};

/**
 * What the Ancien's card adds under their rules, in italics: the promise of a
 * buzz, then where they stand once it came.
 */
export const ELDER_NOTES = {
  spareLife:
    'Quand vous aurez perdu votre première vie, votre téléphone vibrera.',
  lastLife:
    'Vous êtes sur votre deuxième vie : la prochaine attaque vous sera fatale.',
};

const isOptional = (role: Role) =>
  OPTIONAL_ROLES.some((optional) => optional.role === role);

// SAFETY: ROLES is a Record<Role, …> literal, so its keys are the roles
const everyRole = Object.keys(ROLES) as Role[];

/** Every role, for the guide: the usual ones, then those a game may add. */
export const GUIDE_ROLES = {
  usual: everyRole.filter((role) => !isOptional(role)),
  optional: everyRole.filter(isOptional),
};

/** "Sans limite", "5 min", "1 min 30", "45 s". */
export function formatTimeLimit(seconds: number | null) {
  if (seconds === null) {
    return 'Sans limite';
  }

  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;

  if (minutes === 0) {
    return `${rest} s`;
  }

  return rest === 0 ? `${minutes} min` : `${minutes} min ${rest}`;
}

/** How a dead player is told what killed them. */
export const DEATH_LINES: Record<DeathCause, string> = {
  WEREWOLVES: 'Dévoré par les loups-garous',
  WITCH_POISON: 'Empoisonné par la sorcière',
  DAY_VOTE: 'Éliminé par le village',
  SCAPEGOAT: 'Sacrifié à cause d’une égalité',
  HUNTER_REVENGE: 'Abattu par le chasseur',
  PARTNER_SUICIDE: 'Mort de chagrin',
  LEFT_GAME: 'Parti du village',
};
