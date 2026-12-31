import type { VillageNews } from '@repo/types';

/** "Ann, Bob et Carl" */
export function listNames(names: readonly string[]) {
  return names.length < 2
    ? names.join()
    : `${names.slice(0, -1).join(', ')} et ${names.at(-1)}`;
}

/**
 * What a phone says of the day's tied vote, as a game may have no narrator to
 * say it; null when there was no tie, or once it is settled: whoever was
 * eliminated tells the table themself, and `describeNews` tells of a pardon.
 * The captain is only named until then.
 */
export function describeTie({
  dayVoteTie,
  dayDeaths,
  tieCaptainName,
  pardonedIdiotName,
}: VillageNews) {
  const hasVictim = dayDeaths.some((death) => death.cause === 'DAY_VOTE');

  if (dayVoteTie.length === 0 || hasVictim || pardonedIdiotName) {
    return null;
  }

  const tie = `Égalité entre ${listNames(dayVoteTie)}`;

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
