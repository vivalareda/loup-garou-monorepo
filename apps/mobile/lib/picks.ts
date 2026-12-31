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
