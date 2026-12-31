import type { Role } from '@repo/types';
import type { Game } from '@/core/game';
import type { Player } from '@/core/player';
import type { Clip } from '@/segments/clips';

const ALONE = {
  VILLAGER: 'reveal/villager',
  WEREWOLF: 'reveal/werewolf',
  SEER: 'reveal/seer',
  HUNTER: 'reveal/hunter',
  CUPID: 'reveal/cupid',
  WITCH: 'reveal/witch',
  ELDER: 'reveal/elder',
  GUARD: 'reveal/guard',
  SCAPEGOAT: 'reveal/scapegoat',
  VILLAGE_IDIOT: 'reveal/village-idiot',
} satisfies Record<Role, Clip>;

export type DeathStory = {
  clip: Clip;
  /** Whose cards turn over, in the order the clip speaks of them. */
  cast: readonly Player[];
};

/**
 * How the narrator turns over the cards of `dead`, all at once and only when
 * everyone who falls has fallen: what ties them, or else just who they were.
 * `target` is whom the hunter shot, if he did.
 */
export function tellDeaths(
  game: Game,
  dead: readonly Player[],
  target: Player | null
): DeathStory | null {
  const [first, second] = dead;

  if (!first) {
    return null;
  }

  if (!second) {
    return {
      clip: first.isPardoned ? 'reveal/pardoned-idiot' : ALONE[first.getRole()],
      cast: dead,
    };
  }

  const loverOf = (player: Player) =>
    dead.find(
      (other) => game.isPlayerLover(player) && game.getPartner(player) === other
    );

  const tell = (clip: Clip, cast: readonly (Player | undefined)[]) => {
    const known = cast.filter((player) => player !== undefined);

    // Each line speaks of exactly its own dead
    return known.length === cast.length && known.length === dead.length
      ? { clip, cast: known }
      : null;
  };

  const hunter = dead.find((player) => player.getRole() === 'HUNTER');

  const story =
    hunter && target && dead.includes(target)
      ? (tell('reveal/hunter-and-target', [hunter, target]) ??
        tell('reveal/hunter-lover-and-target', [
          hunter,
          loverOf(hunter),
          target,
        ]) ??
        tell('reveal/hunter-target-and-lover', [
          hunter,
          target,
          loverOf(target),
        ]))
      : tell('reveal/lovers', [first, loverOf(first)]);

  return story ?? { clip: 'reveal/several', cast: dead };
}
