import type { VillageNews } from '@repo/types';

/** "Ann, Bob et Carl" */
export function listNames(names: readonly string[]) {
  return names.length < 2
    ? names.join()
    : `${names.slice(0, -1).join(', ')} et ${names.at(-1)}`;
}

/**
 * What a phone says of the day's tied vote, as a game may have no narrator to
 * say it; null when there was no tie. The captain is only named until the tie
 * is settled. The scapegoat, who pays for the tie instead, stays named.
 */
export function describeTie({
  dayVoteTie,
  dayDeaths,
  tieCaptainName,
  tieScapegoatName,
  pardonedIdiotName,
}: VillageNews) {
  if (dayVoteTie.length === 0) {
    return null;
  }

  const tie = `Égalité entre ${listNames(dayVoteTie)}`;

  if (tieScapegoatName !== undefined) {
    const hasPaid = dayDeaths.some(
      (death) => death.playerName === tieScapegoatName
    );

    return hasPaid
      ? `${tie}. ${tieScapegoatName}, le bouc émissaire, a payé pour tout le monde.`
      : `${tie}. ${tieScapegoatName}, le bouc émissaire, paie pour tout le monde et choisit qui votera demain.`;
  }

  const victim = dayDeaths.find((death) => death.cause === 'DAY_VOTE');

  if (victim) {
    return `${tie} : ${victim.playerName} est éliminé.`;
  }

  // What becomes of them is told below it
  if (pardonedIdiotName !== undefined) {
    return `${tie} : ${pardonedIdiotName} est désigné.`;
  }

  if (tieCaptainName === undefined) {
    return `${tie} : personne n’est éliminé.`;
  }

  if (!dayVoteTie.includes(tieCaptainName)) {
    return `${tie}. ${tieCaptainName}, le capitaine, décide.`;
  }

  // Of only two, the other one is eliminated without the captain choosing
  return dayVoteTie.length === 2
    ? `${tie}. ${tieCaptainName}, le capitaine, est épargné.`
    : `${tie}. ${tieCaptainName}, le capitaine, est épargné et décide.`;
}
