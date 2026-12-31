import {
  type CountdownPhase,
  DEFAULT_LOBBY_SETTINGS,
  type GameEndResult,
  type GamePhase,
  type LobbyPlayer,
  type LobbySettings,
  type PlayerListItem,
  type Role,
  type VillageNews,
  type WerewolvesVoters,
  type WerewolvesVoteState,
} from '@repo/types';
import type { RealtimeClient } from '@repo/realtime';
import { create } from 'zustand';
import { useModalStore } from '@/hooks/use-modal-store';
import { usePlayerStore } from '@/hooks/use-player-store';

/**
 * Modal types that present a given phase's prompt. When the server
 * abandons a phase by timeout, that phase's prompt is stale — the action
 * can no longer be accepted — so the modal must close.
 */
const PHASE_PROMPT_MODALS: Partial<Record<GamePhase, string[]>> = {
  CUPID: ['CUPID'],
  LOVERS: ['LOVER'],
  SEER: ['SEER', 'SEER-RESULT'],
  GUARD: ['GUARD'],
  WEREWOLF: ['WEREWOLVES'],
  'WITCH-HEAL': ['WITCH-HEAL'],
  'WITCH-POISON': ['WITCH-POISON'],
  HUNTER: ['HUNTER'],
  DAY: ['DAY-VOTE', 'CAPTAIN', 'SCAPEGOAT'],
};

/** What the game waits for, and when it stops: null when it never does. */
export type LocalCountdown = { phase: CountdownPhase; endsAt: number | null };

/** The wait a server announced, on the phone's own clock. */
export function toLocalCountdown(
  phase: CountdownPhase,
  remainingMs: number | null
): LocalCountdown {
  return {
    phase,
    endsAt: remainingMs === null ? null : Date.now() + remainingMs,
  };
}

/** The game's data, everything `resetGame` restores. */
type GameData = {
  // Existing state
  playersList: LobbyPlayer[];
  villagersList: PlayerListItem[];
  roleAssigned: Role | null;
  /**
   * The role was just dealt and its card never turned: the first turn is the
   * reveal. Back from a disconnection, only what the phone still knows counts.
   */
  isRoleUnseen: boolean;

  // Werewolf voting state
  werewolfVotes: WerewolvesVoteState;
  /** Whose votes these are; a server older than the app never says. */
  werewolfVoters: WerewolvesVoters;
  currentPhase: GamePhase;
  /** What the village was told today: null at night. */
  news: VillageNews | null;
  /**
   * The day is over, and the night waits for these living players to be ready
   * (from the server). Null when it doesn't wait.
   */
  nightWaitsFor: string[] | null;
  /** The lobby's host, who starts the game (from the server). */
  hostSocketId: string | null;
  /** What the lobby's creator chose (from the server). */
  lobbySettings: LobbySettings;
  /**
   * Whether a narrator (the TV app) is connected. Null until the server says,
   * which one older than the app never does.
   */
  hasNarrator: boolean | null;
  /**
   * The name of the victim the witch may heal. A name, not a socket ID: the
   * victim's ID changes if their phone reconnects while she decides.
   */
  werewolvesVictim: string | null;
  /** Who the hunter may take along (from the server). */
  hunterTargets: PlayerListItem[];
  /** Who the guard may protect tonight (from the server). */
  guardTargets: PlayerListItem[];
  /** This player is the captain: only their own phone knows. */
  isCaptain: boolean;
  /** The village idiot, once everyone knows them: they no longer vote. */
  pardonedIdiotName: string | null;
  /** The tied players the captain chooses among (from the server). */
  captainTargets: PlayerListItem[];
  /** The villagers lost their powers for good (the Ancien was killed). */
  arePowersLost: boolean;
  /** This player is the Ancien, and has no spare life left: only they know. */
  isSpareLifeLost: boolean;
  /** Who the scapegoat may let vote tomorrow (from the server). */
  scapegoatTargets: PlayerListItem[];
  /** The Seer's latest vision (from seer:vision-result). */
  seerVision: { playerName: string; role: Role } | null;
  countdown: LocalCountdown | null;
  /** The last phase the server resolved by timeout. */
  phaseTimedOut: GamePhase | null;
  /** Death redirect deferred because a modal was open at the time. */
  pendingRedirect: boolean;
  /** End-of-game reveal: winning faction plus every player's role. */
  gameResult: GameEndResult | null;
  /** Last server rejection (alert:action-error), shown as a banner. */
  actionError: string | null;
  /** The other lover's display name (alert:player-is-lover). */
  loverPartnerName: string | null;
};

type GameState = GameData & {
  // Existing actions
  setRoleAssigned: (role: Role) => void;
  markRoleSeen: () => void;
  setPlayersList: (players: LobbyPlayer[]) => void;
  addPlayer: (player: PlayerListItem) => void;
  setVillagersList: (villagers: PlayerListItem[]) => void;

  // Werewolf voting actions
  setWerewolfVotes: (
    votes: WerewolvesVoteState,
    voters?: WerewolvesVoters
  ) => void;
  setCurrentPhase: (phase: GamePhase) => void;
  setNews: (news: VillageNews | null) => void;
  setNightWaitsFor: (playerNames: string[] | null) => void;
  setWerewolvesVictim: (victimName: string | null) => void;
  setHunterTargets: (targets: PlayerListItem[]) => void;
  setGuardTargets: (targets: PlayerListItem[]) => void;
  setIsCaptain: (isCaptain: boolean) => void;
  setPardonedIdiotName: (name: string | null) => void;
  setCaptainTargets: (targets: PlayerListItem[]) => void;
  setArePowersLost: (arePowersLost: boolean) => void;
  setIsSpareLifeLost: (isSpareLifeLost: boolean) => void;
  setScapegoatTargets: (targets: PlayerListItem[]) => void;
  setSeerVision: (vision: { playerName: string; role: Role } | null) => void;
  setCountdown: (countdown: LocalCountdown | null) => void;
  setLobbySettings: (settings: LobbySettings) => void;
  setPhaseTimedOut: (phase: GamePhase | null) => void;
  setPendingRedirect: (pending: boolean) => void;
  setGameResult: (result: GameEndResult | null) => void;
  setActionError: (message: string | null) => void;
  setLoverPartnerName: (name: string | null) => void;
  /** Full reset back to the lobby (server emitted game:restarted). */
  resetGame: () => void;

  // Helper functions
  getPlayerNameFromSid: (socketId: string) => string;

  // Socket management (the app's socket; tests pass one over a fake server)
  initializeSocketListeners: (socket: RealtimeClient) => void;
  cleanupSocketListeners: (socket: RealtimeClient) => void;
};

const NO_NEWS: VillageNews = { nightDeaths: [], dayDeaths: [], dayVoteTie: [] };

/** Fresh copies every call so a reset never shares array references. */
const createInitialGameState = (): GameData => ({
  playersList: [],
  villagersList: [],
  roleAssigned: null,
  isRoleUnseen: false,
  werewolfVotes: {},
  werewolfVoters: {},
  currentPhase: 'LOBBY',
  news: null,
  nightWaitsFor: null,
  hostSocketId: null,
  lobbySettings: DEFAULT_LOBBY_SETTINGS,
  hasNarrator: null,
  werewolvesVictim: null,
  hunterTargets: [],
  guardTargets: [],
  isCaptain: false,
  pardonedIdiotName: null,
  captainTargets: [],
  arePowersLost: false,
  isSpareLifeLost: false,
  scapegoatTargets: [],
  seerVision: null,
  countdown: null,
  phaseTimedOut: null,
  pendingRedirect: false,
  gameResult: null,
  actionError: null,
  loverPartnerName: null,
});

export const useGameStore = create<GameState>((set, get) => ({
  ...createInitialGameState(),

  // Existing actions
  setRoleAssigned: (role: Role) =>
    set(() => ({
      roleAssigned: role,
    })),
  markRoleSeen: () => set({ isRoleUnseen: false }),
  setPlayersList: (players: LobbyPlayer[]) =>
    set(() => ({
      playersList: players,
    })),
  addPlayer: (player: PlayerListItem) =>
    set((state) => ({
      playersList: [...state.playersList, player],
    })),
  setVillagersList: (villagers: PlayerListItem[]) =>
    set(() => ({
      villagersList: villagers,
    })),

  // Werewolf voting actions
  setWerewolfVotes: (votes, voters = {}) =>
    set({ werewolfVotes: votes, werewolfVoters: voters }),
  setCurrentPhase: (phase) => set({ currentPhase: phase }),
  setNews: (news) => set({ news }),
  setNightWaitsFor: (playerNames) => set({ nightWaitsFor: playerNames }),
  setWerewolvesVictim: (victimName) => set({ werewolvesVictim: victimName }),
  setHunterTargets: (targets) => set({ hunterTargets: targets }),
  setGuardTargets: (targets) => set({ guardTargets: targets }),
  setIsCaptain: (isCaptain) => set({ isCaptain }),
  setPardonedIdiotName: (name) => set({ pardonedIdiotName: name }),
  setCaptainTargets: (targets) => set({ captainTargets: targets }),
  setArePowersLost: (arePowersLost) => set({ arePowersLost }),
  setIsSpareLifeLost: (isSpareLifeLost) => set({ isSpareLifeLost }),
  setScapegoatTargets: (targets) => set({ scapegoatTargets: targets }),
  setSeerVision: (vision) => set({ seerVision: vision }),
  setCountdown: (countdown) => set({ countdown }),
  setLobbySettings: (lobbySettings) => set({ lobbySettings }),
  setPhaseTimedOut: (phase) => set({ phaseTimedOut: phase }),
  setPendingRedirect: (pending) => set({ pendingRedirect: pending }),
  setGameResult: (result) => set({ gameResult: result }),
  setActionError: (message) => set({ actionError: message }),
  setLoverPartnerName: (name) => set({ loverPartnerName: name }),

  resetGame: () => set(createInitialGameState()),

  // Socket management
  initializeSocketListeners: (socket) => {
    // Existing socket listeners
    socket.on(
      'lobby:players-list',
      (players, hostSocketId, lobbySettings, hasNarrator) => {
        set(() => {
          const { player } = usePlayerStore.getState();

          return {
            playersList: players.filter((p) => p.socketId !== player?.socketId),
            hostSocketId,
            lobbySettings,
            hasNarrator: hasNarrator ?? null,
          };
        });
      }
    );

    socket.on('lobby:update-players-list', (newPlayer) => {
      // The full list may have carried them already
      set((state) => ({
        playersList: [
          ...state.playersList.filter((p) => p.socketId !== newPlayer.socketId),
          newPlayer,
        ],
      }));
    });

    socket.on('lobby:player-died', (playerSid) => {
      set((state) => ({
        playersList: state.playersList.filter((p) => p.socketId !== playerSid),
        villagersList: state.villagersList.filter(
          (p) => p.socketId !== playerSid
        ),
      }));
    });

    socket.on('player:role-assigned', (role) => {
      set({ roleAssigned: role, isRoleUnseen: true });
      // Update player store with the assigned role
      usePlayerStore.getState().setRole(role);
    });

    socket.on('lobby:villagers-list', (villagers) => {
      set({ villagersList: villagers });
    });

    // Werewolf voting listeners
    socket.on('werewolf:current-votes', (votes, voters) => {
      get().setWerewolfVotes(votes, voters);
    });

    socket.on('werewolf:voting-complete', () => {
      get().setWerewolfVotes({});
      const { modalState, closeModal } = useModalStore.getState();

      if (modalState.open && modalState.type === 'WEREWOLVES') {
        closeModal();
      }
    });

    // The night, or the next dawn, starts the news over
    socket.on('game:phase-changed', (phase) => {
      set({
        currentPhase: phase,
        countdown: null,
        news: null,
        nightWaitsFor: null,
      });
    });

    socket.on('day:night-waits-for', (nightWaitsFor) => {
      set({ nightWaitsFor });
    });

    socket.on('game:countdown', (phase, remainingMs) => {
      set({ countdown: toLocalCountdown(phase, remainingMs) });
    });

    socket.on('game:phase-timed-out', (phase) => {
      set({ phaseTimedOut: phase });
      // The server already applied the fallback: this phase's prompt can no
      // longer be answered, so don't leave its modal actionable on screen.
      const { modalState, closeModal } = useModalStore.getState();

      if (
        modalState.open &&
        PHASE_PROMPT_MODALS[phase]?.includes(modalState.type)
      ) {
        closeModal();
      }
    });

    // The dead get a second one, with what killed them
    socket.on('night:deaths-announced', (deaths) => {
      set({ news: { nightDeaths: deaths, dayDeaths: [], dayVoteTie: [] } });
    });

    socket.on('day:deaths-announced', (deaths) => {
      set((state) => ({
        news: { ...(state.news ?? NO_NEWS), dayDeaths: deaths },
      }));
    });

    // Without a captain's name, it also takes back the one given before
    socket.on('day:vote-tie', (dayVoteTie, tieCaptainName) => {
      set((state) => ({
        news: { ...(state.news ?? NO_NEWS), dayVoteTie, tieCaptainName },
      }));

      // Every tied player left before the captain chose one
      const { modalState, closeModal } = useModalStore.getState();

      if (!tieCaptainName && modalState.open && modalState.type === 'CAPTAIN') {
        closeModal();
      }
    });

    socket.on('day:scapegoat-pays', (dayVoteTie, tieScapegoatName) => {
      set((state) => ({
        news: { ...(state.news ?? NO_NEWS), dayVoteTie, tieScapegoatName },
      }));
    });

    socket.on('day:vote-limited', (voteLimit) => {
      set((state) => ({ news: { ...(state.news ?? NO_NEWS), voteLimit } }));
    });

    // The outcome of the vote, and of the captain's choice if there was a tie
    socket.on('day:idiot-pardoned', (pardonedIdiotName) => {
      set((state) => ({
        pardonedIdiotName,
        news: {
          ...(state.news ?? NO_NEWS),
          pardonedIdiotName,
          tieCaptainName: undefined,
        },
      }));
    });

    socket.on('captain:badge-changed', (isCaptain) => {
      set({ isCaptain });
    });

    socket.on('elder:powers-lost', (fallenElderName) => {
      set((state) => ({
        arePowersLost: true,
        news: { ...(state.news ?? NO_NEWS), fallenElderName },
      }));
    });

    // The phone buzzes (`buzzOnSpareLifeLost`), and only the hidden face of
    // their card says why: a popup would give the Ancien away
    socket.on('elder:spare-life-lost', () => {
      set({ isSpareLifeLost: true });
    });
  },

  cleanupSocketListeners: (socket) => {
    socket.off('lobby:players-list');
    socket.off('lobby:update-players-list');
    socket.off('lobby:player-died');
    socket.off('player:role-assigned');
    socket.off('lobby:villagers-list');
    socket.off('werewolf:current-votes');
    socket.off('werewolf:voting-complete');
    socket.off('game:phase-changed');
    socket.off('day:night-waits-for');
    socket.off('game:countdown');
    socket.off('game:phase-timed-out');
    socket.off('night:deaths-announced');
    socket.off('day:deaths-announced');
    socket.off('day:vote-tie');
    socket.off('day:scapegoat-pays');
    socket.off('day:vote-limited');
    socket.off('day:idiot-pardoned');
    socket.off('captain:badge-changed');
    socket.off('elder:powers-lost');
    socket.off('elder:spare-life-lost');
  },

  getPlayerNameFromSid: (socketId: string) => {
    const { playersList } = get();
    const self = usePlayerStore.getState().player;

    // The roster leaves this player out, but the guard may protect themself
    if (self?.socketId === socketId) {
      return self.name;
    }

    const foundPlayer = playersList.find((p) => p.socketId === socketId);

    if (!foundPlayer) {
      // Called from render paths: a dead player pruned from the roster may
      // still be referenced by an open modal, and a throw here unmounts the
      // whole app. Show a placeholder instead.
      return 'Joueur inconnu';
    }

    return foundPlayer.name;
  },
}));

/** Whether the night waits for the living player `name` to be ready. */
export const isNightWaitingFor = (
  { nightWaitsFor }: GameData,
  name: string | undefined
) => name !== undefined && (nightWaitsFor?.includes(name) ?? false);

/** On unless the creator turned it off. */
export const isBuzzOnTurn = ({ lobbySettings }: GameData) =>
  lobbySettings.buzzOnTurn !== false;
