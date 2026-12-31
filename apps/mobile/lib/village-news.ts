import type { DayVote } from '@repo/types';

/** One accused player, and everyone who voted for them. */
export type VoteTally = { targetName: string; voterNames: string[] };

/** The closed vote, by accused player: the most voted first. */
export function tallyVotes(votes: readonly DayVote[]): VoteTally[] {
  const votersOf = new Map<string, string[]>();

  for (const { voterName, targetName } of votes) {
    votersOf.set(targetName, [...(votersOf.get(targetName) ?? []), voterName]);
  }

  return Array.from(votersOf, ([targetName, voterNames]) => ({
    targetName,
    voterNames,
  })).toSorted((a, b) => b.voterNames.length - a.voterNames.length);
}

/** "Mort cette nuit", "Morts aujourd’hui"… above their names. */
export function deathsTitle(deathCount: number, when: 'night' | 'day') {
  const time = when === 'night' ? 'cette nuit' : 'aujourd’hui';

  return deathCount === 0
    ? `Personne n’est mort ${time}`
    : `${deathCount > 1 ? 'Morts' : 'Mort'} ${time}`;
}

/** Told once the Ancien was killed by their own side. */
export const describePowerLoss = (elderName: string) =>
  `${elderName} était l’Ancien. Les villageois perdent leurs pouvoirs.`;
