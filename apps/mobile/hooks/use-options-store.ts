import { DEFAULT_LOBBY_SETTINGS, type LobbySettings } from '@repo/types';
import { create } from 'zustand';

type OptionsStore = {
  /** What the creator chose for the room they are about to enter. */
  settings: Required<LobbySettings>;
  save: (settings: Required<LobbySettings>) => void;
  reset: () => void;
};

/**
 * The options of a room its creator has not joined yet: sent with their name,
 * and back to the defaults for the next room.
 */
export const useOptionsStore = create<OptionsStore>((set) => ({
  settings: DEFAULT_LOBBY_SETTINGS,
  save: (settings) => set({ settings }),
  reset: () => set({ settings: DEFAULT_LOBBY_SETTINGS }),
}));
