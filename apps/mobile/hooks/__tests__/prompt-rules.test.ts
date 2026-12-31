import { describe, expect, it } from 'vitest';
import { isPromptAllowed } from '@/hooks/prompt-rules';

describe('isPromptAllowed', () => {
  it('shows a role prompt to that role only', () => {
    expect(isPromptAllowed('SEER', 'SEER', true)).toBe(true);
    expect(isPromptAllowed('SEER', 'VILLAGER', true)).toBe(false);
    expect(isPromptAllowed('WEREWOLVES', 'WITCH', true)).toBe(false);
    expect(isPromptAllowed('GUARD', 'GUARD', true)).toBe(true);
    expect(isPromptAllowed('GUARD', 'GUARD', false)).toBe(false);
    expect(isPromptAllowed('GUARD', 'SEER', true)).toBe(false);
  });

  it('asks a living captain to settle a tie, whatever their role', () => {
    expect(isPromptAllowed('CAPTAIN', 'WEREWOLF', true)).toBe(true);
    expect(isPromptAllowed('CAPTAIN', 'VILLAGER', true)).toBe(true);
    expect(isPromptAllowed('CAPTAIN', 'VILLAGER', false)).toBe(false);
  });

  it('asks the scapegoat, still alive, who may vote tomorrow', () => {
    expect(isPromptAllowed('SCAPEGOAT', 'SCAPEGOAT', true)).toBe(true);
    expect(isPromptAllowed('SCAPEGOAT', 'VILLAGER', true)).toBe(false);
    expect(isPromptAllowed('SCAPEGOAT', 'SCAPEGOAT', false)).toBe(false);
  });

  it('shows the dead only the hunter his last shot', () => {
    expect(isPromptAllowed('HUNTER', 'HUNTER', false)).toBe(true);
    expect(isPromptAllowed('HUNTER', 'VILLAGER', false)).toBe(false);
    expect(isPromptAllowed('DAY-VOTE', 'HUNTER', false)).toBe(false);
    expect(isPromptAllowed('WITCH-POISON', 'WITCH', false)).toBe(false);
  });
});
