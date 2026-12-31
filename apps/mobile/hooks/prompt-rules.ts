import type { GamePlayer } from '@repo/types';
import type { ModalState } from '@/hooks/use-modal-store';

export type PromptType = Extract<ModalState, { open: true }>['type'];

/**
 * What a dead player may still have on screen: the hunter's last shot, or
 * something they are reading. Everything else is for the living.
 */
export function canAnswerWhenDead(type: PromptType) {
  return type === 'HUNTER' || type === 'LOVER' || type === 'SEER-RESULT';
}

/**
 * Only the player a prompt is meant for may see it: a stale or misdirected
 * event must not open another player's action modal.
 */
export function isPromptAllowed(
  type: PromptType,
  role: GamePlayer['role'],
  isAlive: boolean
) {
  if (!isAlive && !canAnswerWhenDead(type)) {
    return false;
  }

  switch (type) {
    case 'LOVER':
    case 'DAY-VOTE':
    case 'CAPTAIN':
      return true;
    case 'CUPID':
      return role === 'CUPID';
    case 'SEER':
    case 'SEER-RESULT':
      return role === 'SEER';
    case 'GUARD':
      return role === 'GUARD';
    case 'WEREWOLVES':
      return role === 'WEREWOLF';
    case 'WITCH-HEAL':
    case 'WITCH-POISON':
      return role === 'WITCH';
    case 'HUNTER':
      return role === 'HUNTER';
    case 'SCAPEGOAT':
      return role === 'SCAPEGOAT';
    default:
      throw new Error(`Unknown modal type: ${type satisfies never}`);
  }
}
