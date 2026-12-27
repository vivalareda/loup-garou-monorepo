/**
 * Every clip the game plays, as paths without extension under the
 * dashboard's `public/audio/`. In development the server refuses to run
 * without one of these files.
 */
export const CLIPS = [
  'Intro',
  'Cupidon/Cupidon-1',
  'Cupidon/Cupidon-2',
  'Lovers/combined_lover',
  'Lovers/Lover-3',
  'Seer/Seer-1',
  'Seer/Seer-2',
  'Werewolves/Werewolves-1',
  'Werewolves/Werewolves-2',
  'Witch/Witch-1',
  'Witch/Witch-poison',
  'Witch/Witch-end',
  'Night-end/Wake-up-everyone',
  'Night-end/Deaths',
  'Night-end/one-death',
  'Night-end/No-deaths',
  'Night-end/hunter-killed-lover',
  'Hunter/Hunter',
  'Pre-day-vote/Second-lover-hunter',
  'Special-death/pre-day-vote-lover-2',
  'Special-scenarios/hunter-is-lover',
  'day-vote-start',
  'day-vote-start-universal',
  'Day-vote/Vote-Death',
  'Day-vote/Lover',
  'Day-vote/Hunter',
  'End-game/Villagers-won',
  'End-game/Werewolves-won',
] as const;

export type Clip = (typeof CLIPS)[number];
