export const roles = [
  'villager',
  'werewolf',
  'seer',
  'hunter',
  'cupid',
  'witch',
  'elder',
  'guard',
  'scapegoat',
  'village_idiot',
] as const;

export type Role = Uppercase<(typeof roles)[number]>;

export const roleDescriptions: Record<Role, string> = {
  VILLAGER:
    "Un simple villageois. Votre but est d'identifier et d'éliminer tous les loups-garous.",
  WEREWOLF:
    'Chaque nuit, vous dévorez un villageois avec les autres loups-garous. Éliminez tous les villageois pour gagner.',
  SEER: "Chaque nuit, vous pouvez voir le vrai rôle d'un joueur. Utilisez cette information pour aider les villageois.",
  HUNTER:
    'Si vous mourez, vous pouvez immédiatement éliminer un autre joueur avec votre dernière balle.',
  CUPID:
    'La première nuit, vous unissez deux joueurs par l’amour. Si l’un meurt, l’autre meurt aussi.',
  WITCH:
    'Vous avez deux potions : une de guérison pour sauver un joueur attaqué par un loup-garou, et une de poison pour éliminer un joueur. Utilisez-les judicieusement.',
  ELDER:
    'Vous survivez à la première attaque des loups-garous. Mais si le village, la sorcière ou le chasseur vous tue, tous les villageois perdent leurs pouvoirs.',
  GUARD:
    'Chaque nuit, avant les loups-garous, vous protégez un joueur de leurs crocs : un autre ou vous-même, mais jamais le même deux nuits de suite.',
  SCAPEGOAT:
    'Quand le village se divise, vous mourez à la place des joueurs à égalité. Le lendemain, seuls le ou les joueurs que vous désignez peuvent voter. (mimo)',
  VILLAGE_IDIOT:
    'Si le village vote contre vous, il découvre qui vous êtes et vous gracie. Vous restez en jeu et débattez encore, mais vous ne votez plus.',
};

/** A role the lobby's creator may add to the game. */
export type OptionalRole = {
  role: Role;
  /** What it does, on one line, for the options screen. */
  rule: string;
};

/**
 * Every optional role, off by default. The options screen, the waiting room,
 * the server's check of the settings and the dealing all read this list. Each
 * one that is on is dealt once and takes a villager's place.
 */
export const OPTIONAL_ROLES: readonly OptionalRole[] = [
  {
    role: 'ELDER',
    rule: 'Survit une fois aux loups-garous. S’il est tué par les siens, les villageois perdent leurs pouvoirs.',
  },
  {
    role: 'GUARD',
    rule: 'Chaque nuit, il protège un joueur des loups-garous, jamais le même deux fois de suite.',
  },
  {
    role: 'SCAPEGOAT',
    rule: 'Meurt à la place des joueurs à égalité. Le lendemain, seuls le ou les joueurs qu’il désigne peuvent voter. (mimo)',
  },
  {
    role: 'VILLAGE_IDIOT',
    rule: 'Condamné par le village, il est gracié, mais ne vote plus.',
  },
];

/** The roles left without a power once the villagers have lost theirs. */
export const POWERS_LOST_WITH_ELDER: readonly Role[] = [
  'SEER',
  'WITCH',
  'HUNTER',
  'GUARD',
  'SCAPEGOAT',
  'VILLAGE_IDIOT',
];

/** The `chosen` roles that are optional ones, each once. */
export function knownOptionalRoles(
  chosen: readonly string[],
  optionalRoles = OPTIONAL_ROLES
): Role[] {
  return optionalRoles.flatMap(({ role }) =>
    chosen.includes(role) ? [role] : []
  );
}

export function getRoleDescription(role: Role): string {
  return roleDescriptions[role];
}
