import { createRealtimeClient, type RealtimeClient } from '@repo/realtime';
import type {
  PendingPrompt,
  Player,
  PlayerListItem,
  Role,
  WerewolvesVoteState,
} from '@repo/types';
import { isGamePlayer } from '@repo/types';
import { create } from 'zustand';
import { autoAnswer, autoEndDebate, type MockPrompt } from '@/store/auto-play';
import { roomSocketUrl } from '@/utils/room-url';

export type MockPlayer = {
  id: string;
  name: string;
  socket: RealtimeClient;
  player: Player | null;
  playersList: PlayerListItem[];
  isConnected: boolean;
  status: 'disconnected' | 'waiting' | 'in-game';
  isLover: boolean;
  loverName: string | null;
  canCloseLoverAlert: boolean;
  isCupid: boolean;
  canSelectLovers: boolean;
  selectedLovers: string[];
  // Witch state
  showHealModal: boolean;
  showPoisonModal: boolean;
  werewolfVictimId: string | null;
  // Day vote state
  /** The debate this living player may cut short; null outside of one. */
  debate: { isOpenEnded: boolean } | null;
  showDayVoteModal: boolean;
  dayVoteTarget: string | null;
  canVote: boolean;
  /** The village idiot, once pardoned: no longer votes nor is voted for. */
  pardonedIdiotName: string | null;
  // Hunter state
  showHunterModal: boolean;
  hunterTargets: PlayerListItem[];
  // Captain state
  isCaptain: boolean;
  /** The tied players this captain must choose among; empty when not asked. */
  captainTargets: PlayerListItem[];
  // Guard state
  /** Who this guard may protect tonight; empty when not asked. */
  guardTargets: PlayerListItem[];

  /** Who this scapegoat may let vote tomorrow; empty when not asked. */
  scapegoatTargets: PlayerListItem[];
  // Seer state
  canPickSeerTarget: boolean;
  seerVision: { playerName: string; role: Role } | null;
  // Werewolf state
  werewolfVotes: WerewolvesVoteState;
  werewolfVote: string | null;
  villagersList: PlayerListItem[];
  /** The prompt this player was last asked and has not answered. */
  prompt: MockPrompt | null;
};

type MockPlayerState = {
  players: Map<string, MockPlayer>;
  activePlayerId: string | null;
  /** Mock players answer their prompts by themselves. */
  autoPlay: boolean;
};

export type MockPlayerStore = MockPlayerState & {
  setAutoPlay: (autoPlay: boolean) => void;
  askPlayer: (id: string, prompt: MockPrompt['kind']) => void;
  addPlayer: (name: string) => void;
  removePlayer: (id: string) => void;
  setActivePlayer: (id: string) => void;
  updatePlayerData: (id: string, updates: Partial<MockPlayer>) => void;
  connectPlayer: (id: string) => void;
  disconnectPlayer: (id: string) => void;
  sendLoverClosedAlert: (id: string) => void;
  toggleLoverSelection: (playerId: string, loverName: string) => void;
  sendLoverSelection: (playerId: string) => void;
  simulateAllWerewolfVotes: (targetPlayerName: string) => void;
  assignWerewolfRole: (playerId: string) => void;
  assignWitchRole: (playerId: string) => void;
  // Witch actions
  healPlayer: (playerId: string) => void;
  skipHeal: (playerId: string) => void;
  poisonPlayer: (playerId: string, targetPlayerId: string) => void;
  skipPoison: (playerId: string) => void;
  closeHealModal: (playerId: string) => void;
  closePoisonModal: (playerId: string) => void;
  // Day vote actions
  startDebate: (playerId: string, remainingMs: number | null) => void;
  startDayVote: (playerId: string) => void;
  voteDayPlayer: (playerId: string, targetPlayerId: string) => void;
  closeDayVoteModal: (playerId: string) => void;
  simulateAllDayVotes: (targetPlayerName: string) => void;
  // Hunter actions
  killPlayerAsHunter: (playerId: string, targetPlayerId: string) => void;
  closeHunterModal: (playerId: string) => void;
  // Captain action
  settleTieAsCaptain: (playerId: string, targetPlayerId: string) => void;
  // Guard action
  protectAsGuard: (playerId: string, targetPlayerId: string) => void;

  // Scapegoat action
  chooseTomorrowsVoters: (playerId: string, voterIds: string[]) => void;
  // Seer and werewolf actions
  pickSeerTarget: (playerId: string, targetPlayerId: string) => void;
  voteWerewolf: (playerId: string, targetPlayerId: string) => void;
};

/** Everything a game leaves on a mock player: gone when it restarts. */
const createGameState = () => ({
  player: null,
  playersList: [],
  isLover: false,
  loverName: null,
  canCloseLoverAlert: false,
  isCupid: false,
  canSelectLovers: false,
  selectedLovers: [],
  showHealModal: false,
  showPoisonModal: false,
  werewolfVictimId: null,
  debate: null,
  showDayVoteModal: false,
  dayVoteTarget: null,
  canVote: false,
  pardonedIdiotName: null,
  showHunterModal: false,
  hunterTargets: [],
  isCaptain: false,
  captainTargets: [],
  guardTargets: [],
  scapegoatTargets: [],
  canPickSeerTarget: false,
  seerVision: null,
  werewolfVotes: {},
  werewolfVote: null,
  villagersList: [],
  prompt: null,
});

type RestoredPrompt = {
  updates: Partial<MockPlayer>;
  kind: MockPrompt['kind'];
};

/** What reopens the prompt a reconnected player still owes an answer to. */
function restorePrompt(prompt: PendingPrompt): RestoredPrompt {
  switch (prompt.kind) {
    case 'CUPID':
      return {
        kind: 'CUPID',
        updates: { isCupid: true, canSelectLovers: true, selectedLovers: [] },
      };
    case 'LOVERS':
      return {
        kind: 'LOVER',
        updates: {
          isLover: true,
          loverName: prompt.partnerName,
          canCloseLoverAlert: true,
        },
      };
    case 'SEER':
      return { kind: 'SEER', updates: { canPickSeerTarget: true } };
    case 'GUARD':
      return { kind: 'GUARD', updates: { guardTargets: prompt.targets } };
    case 'WEREWOLF':
      return {
        kind: 'WEREWOLF',
        updates: { villagersList: prompt.targets, werewolfVote: null },
      };
    case 'WITCH-HEAL':
      return {
        kind: 'WITCH-HEAL',
        updates: { werewolfVictimId: prompt.victimSid, showHealModal: true },
      };
    case 'WITCH-POISON':
      return { kind: 'WITCH-POISON', updates: { showPoisonModal: true } };
    case 'DAY-VOTE':
      return {
        kind: 'DAY-VOTE',
        updates: { showDayVoteModal: true, canVote: true },
      };
    case 'HUNTER':
      return {
        kind: 'HUNTER',
        updates: { showHunterModal: true, hunterTargets: prompt.targets },
      };
    case 'CAPTAIN':
      return { kind: 'CAPTAIN', updates: { captainTargets: prompt.targets } };
    case 'SCAPEGOAT':
      return {
        kind: 'SCAPEGOAT',
        updates: { scapegoatTargets: prompt.targets },
      };
    default:
      throw new Error(`Unknown prompt: ${prompt satisfies never}`);
  }
}

function createPlayerSocket(
  id: string,
  name: string,
  getState: () => MockPlayerStore
): RealtimeClient {
  const socket = createRealtimeClient(roomSocketUrl, { autoConnect: false });

  socket.on('connect', () => {
    console.log(`Player ${name} connected`);
    getState().updatePlayerData(id, {
      isConnected: true,
      status: 'waiting',
    });
    // Also after a dropped connection: the same name takes its seat back
    socket.emit('player:join', name, null, { canBeCaptain: true });
    socket.emit('lobby:get-players-list');
  });

  socket.on('game:snapshot', (snapshot) => {
    getState().updatePlayerData(id, {
      player: snapshot.self,
      status: isGamePlayer(snapshot.self) ? 'in-game' : 'waiting',
      isCaptain: snapshot.isCaptain ?? false,
      pardonedIdiotName: snapshot.pardonedIdiotName ?? null,
      captainTargets: [],
      guardTargets: [],
      scapegoatTargets: [],
      debate: null,
    });

    if (snapshot.countdown?.phase === 'DAY-DISCUSSION') {
      getState().startDebate(id, snapshot.countdown.remainingMs);
    }

    if (snapshot.pendingPrompt) {
      const { updates, kind } = restorePrompt(snapshot.pendingPrompt);
      getState().updatePlayerData(id, updates);
      getState().askPlayer(id, kind);
    }
  });

  // The hunter ran out of time: his shot no longer counts
  socket.on('game:phase-timed-out', (phase) => {
    if (phase === 'HUNTER') {
      getState().updatePlayerData(id, { showHunterModal: false, prompt: null });
    }

    if (phase === 'GUARD') {
      getState().updatePlayerData(id, { guardTargets: [] });
    }
  });

  // The next game needs a new join: offline until "Connect" is clicked, so
  // real players can take the first seat (the host's) if they want it
  socket.on('game:restarted', () => {
    socket.disconnect();
    getState().updatePlayerData(id, createGameState());
  });

  socket.on('lobby:player-died', (playerSid) => {
    const isOther = (p: PlayerListItem) => p.socketId !== playerSid;
    const player = getState().players.get(id);

    getState().updatePlayerData(id, {
      playersList: player?.playersList.filter(isOther) ?? [],
      villagersList: player?.villagersList.filter(isOther) ?? [],
    });
  });

  socket.on('lobby:villagers-list', (villagersList) => {
    getState().updatePlayerData(id, { villagersList });
  });

  socket.on('seer:pick-required', () => {
    getState().updatePlayerData(id, { canPickSeerTarget: true });
    getState().askPlayer(id, 'SEER');
  });

  socket.on('seer:vision-result', (playerName, role) => {
    getState().updatePlayerData(id, { seerVision: { playerName, role } });
    // It stays on the player's panel: the night need not wait for it
    socket.emit('seer:closed-vision');
  });

  socket.on('guard:pick-required', (guardTargets) => {
    getState().updatePlayerData(id, { guardTargets });
    getState().askPlayer(id, 'GUARD');
  });

  socket.on('werewolf:pick-required', () => {
    getState().updatePlayerData(id, { werewolfVotes: {}, werewolfVote: null });
    getState().askPlayer(id, 'WEREWOLF');
  });

  // The pack must agree: another wolf's vote is a new question
  socket.on('werewolf:current-votes', (werewolfVotes) => {
    getState().updatePlayerData(id, { werewolfVotes });
    getState().askPlayer(id, 'WEREWOLF');
  });

  socket.on('werewolf:voting-complete', () => {
    getState().updatePlayerData(id, { prompt: null });
  });

  socket.on('disconnect', () => {
    console.log(`Player ${name} disconnected`);
    getState().updatePlayerData(id, {
      isConnected: false,
      status: 'disconnected',
    });
  });

  socket.on('lobby:player-data', (playerData: Player) => {
    console.log(`Player ${name} received own player data:`, playerData);
    getState().updatePlayerData(id, { player: playerData });
  });

  socket.on('lobby:update-players-list', (newPlayer: PlayerListItem) => {
    console.log(`Player ${name} received new player:`, newPlayer);
    const currentPlayer = getState().players.get(id);
    const currentList = currentPlayer?.playersList || [];

    if (
      !currentList.some(
        (p: PlayerListItem) => p.socketId === newPlayer.socketId
      )
    ) {
      const updatedList = [...currentList, newPlayer];
      getState().updatePlayerData(id, { playersList: updatedList });
    }
  });

  socket.on('lobby:players-list', (playersList: PlayerListItem[]) => {
    console.log(`Player ${name} received full players list:`, playersList);
    getState().updatePlayerData(id, { playersList });
  });

  socket.on('player:role-assigned', (role: Role) => {
    console.log(`Player ${name} assigned role:`, role);
    const currentPlayer = getState().players.get(id);

    if (currentPlayer?.player && currentPlayer.player.type === 'waiting') {
      const gamePlayer: Player = {
        type: 'game',
        name: currentPlayer.player.name,
        socketId: currentPlayer.player.socketId,
        isAlive: true,
        role,
      };

      getState().updatePlayerData(id, {
        player: gamePlayer,
        status: 'in-game',
      });
    }
  });

  socket.on('alert:player-is-lover', (loverName: string) => {
    console.log(`Player ${name} is a lover with:`, loverName);
    getState().updatePlayerData(id, {
      isLover: true,
      loverName,
    });
    getState().askPlayer(id, 'LOVER');
  });

  socket.on('alert:lovers-can-close-alert', () => {
    console.log(`Player ${name} can close lover alert`);
    getState().updatePlayerData(id, {
      canCloseLoverAlert: true,
    });
  });

  socket.on('cupid:pick-required', () => {
    console.log(`Player ${name} (Cupid) needs to pick lovers`);
    getState().updatePlayerData(id, {
      isCupid: true,
      canSelectLovers: true,
    });
    getState().askPlayer(id, 'CUPID');
  });

  // Witch event listeners
  socket.on('witch:can-heal', (victimSid: string) => {
    console.log(
      `🧙‍♀️ [WITCH STORE] Player ${name} received witch:can-heal event`,
      { victimSid }
    );
    const currentPlayer = getState().players.get(id);

    if (
      currentPlayer?.player &&
      isGamePlayer(currentPlayer.player) &&
      currentPlayer.player.isAlive
    ) {
      getState().updatePlayerData(id, {
        werewolfVictimId: victimSid,
        showHealModal: true,
      });
      getState().askPlayer(id, 'WITCH-HEAL');
    } else {
      console.log(
        `🧙‍♀️ [WITCH STORE] Skipping heal modal for dead player ${name}`
      );
    }
  });

  socket.on('witch:pick-poison-player', () => {
    console.log(
      `🧙‍♀️ [WITCH STORE] Player ${name} received witch:pick-poison-player event`
    );
    const currentPlayer = getState().players.get(id);

    if (
      currentPlayer?.player &&
      isGamePlayer(currentPlayer.player) &&
      currentPlayer.player.isAlive
    ) {
      getState().updatePlayerData(id, {
        showPoisonModal: true,
      });
      getState().askPlayer(id, 'WITCH-POISON');
    } else {
      console.log(
        `🧙‍♀️ [WITCH STORE] Skipping poison modal for dead player ${name}`
      );
    }
  });

  // Day vote event listeners
  socket.on('game:phase-changed', () => {
    getState().updatePlayerData(id, { debate: null });
  });

  socket.on('game:countdown', (phase, remainingMs) => {
    if (phase === 'DAY-DISCUSSION') {
      getState().startDebate(id, remainingMs);
    } else {
      getState().updatePlayerData(id, { debate: null });
    }
  });

  socket.on('day:voting-phase-start', () => {
    console.log(
      `☀️ [DAY VOTE] Player ${name} received day:voting-phase-start event`
    );
    const currentPlayer = getState().players.get(id);

    if (
      currentPlayer?.player &&
      isGamePlayer(currentPlayer.player) &&
      currentPlayer.player.isAlive &&
      currentPlayer.pardonedIdiotName !== name
    ) {
      getState().updatePlayerData(id, {
        showDayVoteModal: true,
        canVote: true,
      });
      getState().askPlayer(id, 'DAY-VOTE');
    } else {
      console.log(
        `☀️ [DAY VOTE] Skipping day vote modal for dead or pardoned player ${name}`
      );
    }
  });

  socket.on('alert:player-is-dead', () => {
    console.log(
      `💀 [DEATH] Player ${name} received alert:player-is-dead event`
    );
    // Handle player death notification - update player status
    const currentPlayer = getState().players.get(id);

    if (currentPlayer?.player && isGamePlayer(currentPlayer.player)) {
      const deadPlayer = {
        ...currentPlayer.player,
        isAlive: false,
      };

      getState().updatePlayerData(id, {
        player: deadPlayer,
        showDayVoteModal: false, // Close voting if this player died
        debate: null,
      });
    }
  });

  // Hunter event listeners
  socket.on('hunter:pick-required', (hunterTargets) => {
    console.log(
      `🎯 [HUNTER] Player ${name} received hunter:pick-required event`
    );
    const currentPlayer = getState().players.get(id);

    if (
      currentPlayer?.player &&
      isGamePlayer(currentPlayer.player) &&
      currentPlayer.player.role === 'HUNTER'
    ) {
      getState().updatePlayerData(id, {
        showHunterModal: true,
        hunterTargets,
      });
      getState().askPlayer(id, 'HUNTER');
    } else {
      console.log(
        '🎯 [HUNTER] Skipping hunter modal - player is not a hunter or not found'
      );
    }
  });

  socket.on('day:idiot-pardoned', (pardonedIdiotName) => {
    getState().updatePlayerData(id, { pardonedIdiotName });
  });

  socket.on('captain:badge-changed', (isCaptain) => {
    getState().updatePlayerData(id, { isCaptain });
  });

  socket.on('captain:pick-required', (captainTargets) => {
    getState().updatePlayerData(id, { captainTargets });
    getState().askPlayer(id, 'CAPTAIN');
  });

  socket.on('scapegoat:pick-required', (scapegoatTargets) => {
    getState().updatePlayerData(id, { scapegoatTargets });
    getState().askPlayer(id, 'SCAPEGOAT');
  });

  // Nobody settles the tie (any more)
  socket.on('day:vote-tie', (_, captainName) => {
    if (!captainName) {
      getState().updatePlayerData(id, { captainTargets: [] });
    }
  });

  return socket;
}

export const useMockPlayerStore = create<MockPlayerStore>((set, get) => ({
  players: new Map(),
  activePlayerId: null,
  autoPlay: false,

  setAutoPlay: (autoPlay) => {
    set({ autoPlay });

    for (const player of get().players.values()) {
      autoAnswer(player.id, get);
      autoEndDebate(player.id, get);
    }
  },

  askPlayer: (id, kind) => {
    get().updatePlayerData(id, { prompt: { kind } });
    autoAnswer(id, get);
  },

  addPlayer: (name: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
    const socket = createPlayerSocket(id, name, get);

    const newPlayer: MockPlayer = {
      id,
      name,
      socket,
      isConnected: false,
      status: 'disconnected',
      ...createGameState(),
    };

    set((state) => ({
      players: new Map(state.players).set(id, newPlayer),
      activePlayerId: state.activePlayerId || id,
    }));

    setTimeout(
      () => {
        get().connectPlayer(id);
      },
      Math.random() * 200 + 100
    ); // Add random delay to prevent timing issues
  },

  removePlayer: (id: string) => {
    const { players } = get();
    const player = players.get(id);

    if (player) {
      // Free the lobby seat now: a mere disconnect holds it for a while
      if (player.isConnected) {
        player.socket.emit('lobby:leave');
      }

      player.socket.disconnect();
      const newPlayers = new Map(players);
      newPlayers.delete(id);

      set((state) => {
        let newActivePlayerId: string | null;

        if (state.activePlayerId === id) {
          newActivePlayerId =
            newPlayers.size > 0 ? Array.from(newPlayers.keys())[0] : null;
        } else {
          newActivePlayerId = state.activePlayerId;
        }

        return {
          players: newPlayers,
          activePlayerId: newActivePlayerId,
        };
      });
    }
  },

  setActivePlayer: (id: string) => {
    set({ activePlayerId: id });
  },

  updatePlayerData: (id: string, updates: Partial<MockPlayer>) => {
    set((state) => {
      const updatedPlayers = new Map(state.players);
      const player = updatedPlayers.get(id);

      if (player) {
        updatedPlayers.set(id, { ...player, ...updates });
      }

      return { players: updatedPlayers };
    });
  },

  connectPlayer: (id: string) => {
    const { players } = get();
    const player = players.get(id);

    if (player && !player.isConnected) {
      player.socket.connect();
    }
  },

  disconnectPlayer: (id: string) => {
    const { players } = get();
    const player = players.get(id);

    if (player?.isConnected) {
      player.socket.disconnect();
    }
  },

  sendLoverClosedAlert: (id: string) => {
    const { players } = get();
    const player = players.get(id);

    if (player?.isConnected && player.canCloseLoverAlert) {
      player.socket.emit('alert:lover-closed-alert');
      get().updatePlayerData(id, {
        canCloseLoverAlert: false,
      });
    }
  },

  toggleLoverSelection: (playerId: string, loverName: string) => {
    const { players } = get();
    const player = players.get(playerId);

    if (player?.canSelectLovers) {
      const currentSelection = [...player.selectedLovers];
      const isSelected = currentSelection.includes(loverName);

      if (isSelected) {
        const updatedSelection = currentSelection.filter(
          (name) => name !== loverName
        );

        get().updatePlayerData(playerId, { selectedLovers: updatedSelection });
      } else if (currentSelection.length < 2) {
        get().updatePlayerData(playerId, {
          selectedLovers: [...currentSelection, loverName],
        });
      }
    }
  },

  sendLoverSelection: (playerId: string) => {
    const { players } = get();
    const player = players.get(playerId);

    if (
      player?.isConnected &&
      player.canSelectLovers &&
      player.selectedLovers.length === 2
    ) {
      // Convert names to SIDs like the mobile app does
      const loversSid = player.selectedLovers.map((name) => {
        const foundPlayer = player.playersList.find((p) => p.name === name);

        if (!foundPlayer) {
          throw new Error(`Player with name ${name} not found in players list`);
        }

        return foundPlayer.socketId;
      });

      console.log('Selected lovers (names):', player.selectedLovers);
      console.log('Selected lovers (SIDs):', loversSid);

      player.socket.emit('cupid:lovers-pick', loversSid);
      get().updatePlayerData(playerId, {
        canSelectLovers: false,
      });
    }
  },

  // Test function to manually assign werewolf role
  simulateAllWerewolfVotes: (targetPlayerName: string) => {
    const { players } = get();

    // Find the target player's socket ID
    let targetSocketId: string | null = null;

    for (const player of players.values()) {
      const playerInList = player.playersList.find(
        (p) => p.name === targetPlayerName
      );

      if (playerInList) {
        targetSocketId = playerInList.socketId;
        break;
      }
    }

    if (!targetSocketId) {
      console.error(
        `Target player ${targetPlayerName} not found in any player list`
      );

      return;
    }

    // Find all werewolf players and send votes from each
    const werewolfPlayers = Array.from(players.values()).filter(
      (player) =>
        player.isConnected &&
        player.status === 'in-game' &&
        player.player &&
        isGamePlayer(player.player) &&
        player.player.role === 'WEREWOLF'
    );

    if (werewolfPlayers.length === 0) {
      console.error('No werewolf players found to simulate votes from');

      return;
    }

    console.log(
      `Simulating votes from ${werewolfPlayers.length} werewolves targeting ${targetPlayerName} (${targetSocketId})`
    );

    // Send vote from each werewolf
    werewolfPlayers.forEach((werewolf, index) => {
      setTimeout(() => {
        werewolf.socket.emit('werewolf:player-voted', targetSocketId);
        console.log(`Werewolf ${werewolf.name} voted for ${targetPlayerName}`);
      }, index * 100); // Stagger the votes slightly to simulate real voting
    });
  },

  assignWerewolfRole: (playerId: string) => {
    const player = get().players.get(playerId);

    if (
      player?.isConnected &&
      player.status === 'in-game' &&
      player.player &&
      isGamePlayer(player.player)
    ) {
      get().updatePlayerData(playerId, {
        player: { ...player.player, role: 'WEREWOLF' },
      });
    }
  },

  assignWitchRole: (playerId: string) => {
    const player = get().players.get(playerId);

    if (
      player?.isConnected &&
      player.status === 'in-game' &&
      player.player &&
      isGamePlayer(player.player)
    ) {
      get().updatePlayerData(playerId, {
        player: { ...player.player, role: 'WITCH' },
      });
    }
  },

  // Witch actions
  healPlayer: (playerId: string) => {
    console.log(
      '🧙‍♀️ [WITCH STORE] Healing player - emitting witch:healed-player'
    );
    const player = get().players.get(playerId);

    if (player?.socket) {
      player.socket.emit('witch:healed-player');
      get().updatePlayerData(playerId, {
        showHealModal: false,
        werewolfVictimId: null,
      });
    }
  },

  skipHeal: (playerId: string) => {
    console.log('🧙‍♀️ [WITCH STORE] Skipping heal - emitting witch:skipped-heal');
    const player = get().players.get(playerId);

    if (player?.socket) {
      player.socket.emit('witch:skipped-heal');
      get().updatePlayerData(playerId, {
        showHealModal: false,
        werewolfVictimId: null,
      });
    }
  },

  poisonPlayer: (playerId: string, targetPlayerId: string) => {
    console.log(
      '🧙‍♀️ [WITCH STORE] Poisoning player - emitting witch:poisoned-player',
      { targetPlayerId }
    );
    const player = get().players.get(playerId);

    if (player?.socket) {
      player.socket.emit('witch:poisoned-player', targetPlayerId);
      get().updatePlayerData(playerId, {
        showPoisonModal: false,
      });
    }
  },

  skipPoison: (playerId: string) => {
    console.log(
      '🧙‍♀️ [WITCH STORE] Skipping poison - emitting witch:skipped-poison'
    );
    const player = get().players.get(playerId);

    if (player?.socket) {
      player.socket.emit('witch:skipped-poison');
      get().updatePlayerData(playerId, {
        showPoisonModal: false,
      });
    }
  },

  closeHealModal: (playerId: string) => {
    get().updatePlayerData(playerId, {
      showHealModal: false,
      werewolfVictimId: null,
    });
  },

  closePoisonModal: (playerId: string) => {
    get().updatePlayerData(playerId, {
      showPoisonModal: false,
    });
  },

  // Day vote actions
  startDebate: (playerId: string, remainingMs: number | null) => {
    const player = get().players.get(playerId)?.player;

    if (player && isGamePlayer(player) && player.isAlive) {
      get().updatePlayerData(playerId, {
        debate: { isOpenEnded: remainingMs === null },
      });
      autoEndDebate(playerId, get);
    }
  },

  startDayVote: (playerId: string) => {
    get().players.get(playerId)?.socket.emit('day:start-vote');
  },

  voteDayPlayer: (playerId: string, targetPlayerId: string) => {
    console.log(
      `☀️ [DAY VOTE] Player ${playerId} voting for ${targetPlayerId}`
    );
    const player = get().players.get(playerId);

    if (player?.socket) {
      player.socket.emit('day:player-voted', targetPlayerId);
      get().updatePlayerData(playerId, {
        showDayVoteModal: false,
        dayVoteTarget: targetPlayerId,
      });
    }
  },

  closeDayVoteModal: (playerId: string) => {
    get().updatePlayerData(playerId, {
      showDayVoteModal: false,
    });
  },

  simulateAllDayVotes: (targetPlayerName: string) => {
    const { players } = get();

    // Find the target player's socket ID
    let targetSocketId: string | null = null;

    for (const player of players.values()) {
      const playerInList = player.playersList.find(
        (p) => p.name === targetPlayerName
      );

      if (playerInList) {
        targetSocketId = playerInList.socketId;
        break;
      }
    }

    if (!targetSocketId) {
      console.error(
        `Target player ${targetPlayerName} not found in any player list`
      );

      return;
    }

    // Find all alive players and send votes from each
    const alivePlayers = Array.from(players.values()).filter(
      (player) =>
        player.isConnected &&
        player.status === 'in-game' &&
        player.player &&
        isGamePlayer(player.player) &&
        player.player.isAlive &&
        player.name !== player.pardonedIdiotName
    );

    if (alivePlayers.length === 0) {
      console.error('No alive players found to simulate votes from');

      return;
    }

    console.log(
      `Simulating day votes from ${alivePlayers.length} alive players targeting ${targetPlayerName} (${targetSocketId})`
    );

    // Send vote from each alive player
    alivePlayers.forEach((player, index) => {
      setTimeout(() => {
        player.socket.emit('day:player-voted', targetSocketId);
        get().updatePlayerData(player.id, {
          dayVoteTarget: targetPlayerName,
          showDayVoteModal: false,
        });
        console.log(
          `Player ${player.name} voted to eliminate ${targetPlayerName}`
        );
      }, index * 100); // Stagger the votes slightly to simulate real voting
    });
  },

  // Hunter actions
  killPlayerAsHunter: (playerId: string, targetPlayerId: string) => {
    console.log(
      `🎯 [HUNTER] Player ${playerId} killing player ${targetPlayerId} as revenge`
    );
    const player = get().players.get(playerId);

    if (player?.socket) {
      player.socket.emit('hunter:killed-player', targetPlayerId);
      get().updatePlayerData(playerId, {
        showHunterModal: false,
      });
    }
  },

  closeHunterModal: (playerId: string) => {
    get().updatePlayerData(playerId, {
      showHunterModal: false,
    });
  },

  settleTieAsCaptain: (playerId: string, targetPlayerId: string) => {
    get()
      .players.get(playerId)
      ?.socket.emit('captain:picked-player', targetPlayerId);
    get().updatePlayerData(playerId, { captainTargets: [] });
  },

  chooseTomorrowsVoters: (playerId: string, voterIds: string[]) => {
    get()
      .players.get(playerId)
      ?.socket.emit('scapegoat:picked-voters', voterIds);
    get().updatePlayerData(playerId, { scapegoatTargets: [] });
  },

  pickSeerTarget: (playerId: string, targetPlayerId: string) => {
    get()
      .players.get(playerId)
      ?.socket.emit('seer:picked-player', targetPlayerId);
    get().updatePlayerData(playerId, { canPickSeerTarget: false });
  },

  protectAsGuard: (playerId: string, targetPlayerId: string) => {
    get()
      .players.get(playerId)
      ?.socket.emit('guard:picked-player', targetPlayerId);
    get().updatePlayerData(playerId, { guardTargets: [] });
  },

  voteWerewolf: (playerId: string, targetPlayerId: string) => {
    get().updatePlayerData(playerId, { werewolfVote: targetPlayerId });
    get()
      .players.get(playerId)
      ?.socket.emit('werewolf:player-voted', targetPlayerId);
  },
}));
