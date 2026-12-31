import { optionalRoleSeats, type Role, werewolfCountFor } from '@repo/types';

/** `count` of the `roles`, or all of them when there are fewer, by chance. */
function drawRoles(roles: readonly Role[], count: number) {
  const left = [...roles];
  const drawn: Role[] = [];

  while (left.length > 0 && drawn.length < count) {
    drawn.push(...left.splice(Math.floor(Math.random() * left.length), 1));
  }

  return drawn;
}

/**
 * Builds the role pool for a given player count. From 4 players: the chosen
 * number of werewolves (about a third by default), one each of Cupid, Witch
 * and Hunter, a Seer from 5 players up, then one of each of the
 * `optionalRoles`, and villagers in the remaining slots. When there are more
 * optional roles than slots, chance picks the ones dealt. Below 4, everyone
 * is a villager.
 */
export function buildRolesList(
  playerCount: number,
  chosenWerewolves: number | null = null,
  optionalRoles: readonly Role[] = []
): Role[] {
  const roles: Role[] = [];

  if (playerCount >= 4) {
    const werewolfCount = werewolfCountFor(playerCount, chosenWerewolves);

    for (let i = 0; i < werewolfCount; i++) {
      roles.push('WEREWOLF');
    }

    roles.push('CUPID');
    roles.push('WITCH');
    roles.push('HUNTER');

    // The Seer joins from 5 players up: at 4 there is no free slot left
    if (playerCount > roles.length) {
      roles.push('SEER');
    }

    roles.push(
      ...drawRoles(
        optionalRoles,
        optionalRoleSeats(playerCount, chosenWerewolves)
      )
    );

    const remainingSlots = playerCount - roles.length;

    for (let i = 0; i < remainingSlots; i++) {
      roles.push('VILLAGER');
    }
  } else {
    for (let i = 0; i < playerCount; i++) {
      roles.push('VILLAGER');
    }
  }

  return roles;
}
