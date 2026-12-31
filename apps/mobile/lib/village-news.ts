import type { DayVote } from '@repo/types';

/** One accused player, and everyone who voted for them. */
export type VoteTally = { targetName: string; voterNames: string[] };

/** The closed vote, by accused player: the most voted first. */
export function tallyVotes(votes: readonly DayVote[]): VoteTally[] {
  const votersOf = new Map<string, string[]>();

  for (const { voterName, targetName } of votes) {
    votersOf.set(targetName, [...(votersOf.get(targetName) ?? []), voterName]);
  }

  const tallies = Array.from(votersOf, ([targetName, voterNames]) => ({
    targetName,
    voterNames,
  }));

  // oxlint-disable-next-line unicorn/no-array-sort -- sorts the fresh array built above; Hermes, the phones' engine, has no toSorted(): calling it crashes the app
  return tallies.sort((a, b) => b.voterNames.length - a.voterNames.length);
}

/** "Mort cette nuit", "Morts aujourd’hui"… above their names. */
export function deathsTitle(deathCount: number, when: 'night' | 'day') {
  const time = when === 'night' ? 'cette nuit' : 'aujourd’hui';

  return deathCount === 0
    ? `Personne n’est mort ${time}`
    : `${deathCount > 1 ? 'Morts' : 'Mort'} ${time}`;
}
