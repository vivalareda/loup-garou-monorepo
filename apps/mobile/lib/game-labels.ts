import type { DeathCause, GamePhase, Role } from '@repo/types';

/** How each role is shown to players: its French name and an emblem. */
export const ROLES: Record<Role, { label: string; emblem: string }> = {
  WEREWOLF: { label: 'Loup-Garou', emblem: '🐺' },
  VILLAGER: { label: 'Villageois', emblem: '🧑‍🌾' },
  WITCH: { label: 'Sorcière', emblem: '🧪' },
  CUPID: { label: 'Cupidon', emblem: '💘' },
  HUNTER: { label: 'Chasseur', emblem: '🎯' },
  SEER: { label: 'Voyante', emblem: '🔮' },
};

/** How a death is told, after the name. Verbs that fit any player. */
export const DEATH_CAUSES: Record<DeathCause, string> = {
  WEREWOLVES: 'a péri sous les crocs des loups-garous',
  WITCH_POISON: 'a bu le poison de la sorcière',
  DAY_VOTE: 'a péri par le vote du village',
  HUNTER_REVENGE: 'a reçu la balle du chasseur',
  PARTNER_SUICIDE: "a succombé au chagrin d'amour",
  LEFT_GAME: 'a quitté la partie',
};

/** The current phase, as those who only watch are told it. */
export const PHASES: Record<GamePhase, string> = {
  LOBBY: 'La partie va commencer',
  CUPID: 'Cupidon choisit les amoureux',
  LOVERS: 'Les amoureux se découvrent',
  SEER: 'La voyante sonde un joueur',
  WEREWOLF: 'Les loups-garous choisissent leur victime',
  'WITCH-HEAL': 'La sorcière se réveille',
  'WITCH-POISON': 'La sorcière se réveille',
  HUNTER: 'Le chasseur vise une dernière fois',
  DAY: 'Le village débat et vote',
  FINISHED: 'La partie est terminée',
};
