type Prompt = {
  /** The socket IDs that can be picked now. */
  choices: readonly string[];
  /** How many can be picked at once; as many as wanted without it. */
  limit?: number | undefined;
};

/**
 * The picks once `item` is tapped. A picked player who left or reconnected is
 * no longer among the choices under that ID: they must not count, or a prompt
 * for one player would ignore every other tap.
 */
export function togglePick(
  picked: readonly string[],
  item: string,
  { choices, limit }: Prompt
) {
  const current = picked.filter((other) => choices.includes(other));

  if (current.includes(item)) {
    return current.filter((other) => other !== item);
  }

  const isAtLimit = limit !== undefined && current.length >= limit;

  return isAtLimit ? current : [...current, item];
}

type PackVote = {
  choices: readonly string[];
  /** Whose votes the server counts, by target. */
  voters: Partial<Record<string, readonly string[]>>;
  ownName: string | undefined;
};

/**
 * Whom a werewolf votes for: their last tap, which the server has yet to
 * confirm, else the vote it holds. The tap is lost when this phone, or its
 * target's, reconnects; the vote is not.
 */
export function packPick(
  picked: readonly string[],
  { choices, voters, ownName }: PackVote
) {
  const tapped = picked.filter((item) => choices.includes(item));

  return tapped.length > 0 || ownName === undefined
    ? tapped
    : choices.filter((item) => voters[item]?.includes(ownName));
}
