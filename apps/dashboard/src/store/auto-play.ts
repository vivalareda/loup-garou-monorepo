import type { PlayerListItem } from '@repo/types';
import type { MockPlayer, MockPlayerStore } from '@/store/mock-players';

/** What a mock player was asked; a new object each time they are asked. */
export type MockPrompt = {
  kind:
    | 'CUPID'
    | 'LOVER'
    | 'SEER'
    | 'GUARD'
    | 'WEREWOLF'
    | 'WITCH-HEAL'
    | 'WITCH-POISON'
    | 'HUNTER'
    | 'CAPTAIN'
    | 'SCAPEGOAT'
    | 'DAY-VOTE';
};

/** Seconds a person might take, so the game stays watchable. */
const thinkingTimeMs = () => 1500 + Math.random() * 2500;

/**
 * How long a debate without a time limit is left to the people at the table,
 * a few seconds apart so that one mock player opens the vote and not all.
 */
const debateTimeMs = () => 120_000 + Math.random() * 20_000;

const HEAL_CHANCE = 0.5;
const POISON_CHANCE = 0.25;

function pickOne(players: readonly PlayerListItem[]) {
  return players[Math.floor(Math.random() * players.length)]?.socketId;
}

/**
 * The target the rest of the pack leans towards (a human wolf's choice
 * included), or else any villager. Undefined when the vote already matches.
 */
function chooseWerewolfTarget(player: MockPlayer) {
  const packVotes = Object.entries(player.werewolfVotes)
    .map(([target, count]) => ({
      target,
      count: target === player.werewolfVote ? count - 1 : count,
    }))
    .filter(({ count }) => count > 0);

  const favourite = packVotes.reduce<(typeof packVotes)[number] | null>(
    (best, vote) => (best && best.count >= vote.count ? best : vote),
    null
  );

  if (favourite) {
    return favourite.target === player.werewolfVote
      ? undefined
      : favourite.target;
  }

  return player.werewolfVote ? undefined : pickOne(player.villagersList);
}

function answer(player: MockPlayer, store: MockPlayerStore) {
  const { id, prompt } = player;

  if (!prompt) {
    return;
  }

  const others = player.playersList.filter(({ name }) => name !== player.name);

  switch (prompt.kind) {
    case 'CUPID': {
      const first = pickOne(others);
      const second = pickOne(others.filter((p) => p.socketId !== first));

      if (first && second) {
        player.socket.emit('cupid:lovers-pick', [first, second]);
        store.updatePlayerData(id, { canSelectLovers: false });
      }

      break;
    }

    case 'LOVER':
      player.socket.emit('alert:lover-closed-alert');
      store.updatePlayerData(id, { canCloseLoverAlert: false });
      break;
    case 'SEER': {
      const target = pickOne(others);

      if (target) {
        store.pickSeerTarget(id, target);
      }

      break;
    }

    case 'GUARD': {
      const target = pickOne(player.guardTargets);

      if (target) {
        store.protectAsGuard(id, target);
      }

      break;
    }

    case 'WEREWOLF': {
      const target = chooseWerewolfTarget(player);

      if (target) {
        store.voteWerewolf(id, target);
      }

      break;
    }

    case 'WITCH-HEAL':
      if (Math.random() < HEAL_CHANCE) {
        store.healPlayer(id);
      } else {
        store.skipHeal(id);
      }

      break;
    case 'WITCH-POISON': {
      const target = pickOne(others);

      if (target && Math.random() < POISON_CHANCE) {
        store.poisonPlayer(id, target);
      } else {
        store.skipPoison(id);
      }

      break;
    }

    case 'HUNTER': {
      const target = pickOne(player.hunterTargets);

      if (target) {
        store.killPlayerAsHunter(id, target);
      }

      break;
    }

    case 'CAPTAIN': {
      const target = pickOne(player.captainTargets);

      if (target) {
        store.settleTieAsCaptain(id, target);
      }

      break;
    }

    case 'SCAPEGOAT': {
      const voters = player.scapegoatTargets.filter(() => Math.random() < 0.5);
      const fallback = pickOne(player.scapegoatTargets);

      if (fallback) {
        store.chooseTomorrowsVoters(
          id,
          voters.length > 0 ? voters.map((p) => p.socketId) : [fallback]
        );
      }

      break;
    }

    case 'DAY-VOTE': {
      const target = pickOne(
        others.filter(({ name }) => name !== player.pardonedIdiotName)
      );

      if (target) {
        store.voteDayPlayer(id, target);
      }

      break;
    }

    default:
      throw new Error(`Unknown prompt: ${prompt.kind satisfies never}`);
  }
}

/**
 * Opens the vote for player `id`, if auto-play is on and the debate they are
 * in would otherwise never end.
 */
export function autoEndDebate(id: string, getState: () => MockPlayerStore) {
  const debate = getState().players.get(id)?.debate;

  if (!debate?.isOpenEnded || !getState().autoPlay) {
    return;
  }

  setTimeout(() => {
    const store = getState();
    const player = store.players.get(id);

    if (store.autoPlay && player?.isConnected && player.debate === debate) {
      store.startDayVote(id);
    }
  }, debateTimeMs());
}

/**
 * Answers player `id`'s open prompt after a moment, if auto-play is on (and
 * still is by then) and they have not been asked something else meanwhile.
 */
export function autoAnswer(id: string, getState: () => MockPlayerStore) {
  const asked = getState().players.get(id)?.prompt;

  if (!asked || !getState().autoPlay) {
    return;
  }

  setTimeout(() => {
    const store = getState();
    const player = store.players.get(id);

    if (!store.autoPlay || !player?.isConnected || player.prompt !== asked) {
      return;
    }

    store.updatePlayerData(id, { prompt: null });
    answer(player, store);
  }, thinkingTimeMs());
}
