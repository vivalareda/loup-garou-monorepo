import type { PendingPrompt, PlayerGameSnapshot } from '@repo/types';
import { isGamePlayer } from '@repo/types';
import { toLocalCountdown, useGameStore } from '@/hooks/use-game-store';
import { useModalStore } from '@/hooks/use-modal-store';
import { usePlayerStore } from '@/hooks/use-player-store';
import type { SessionTokens } from '@/utils/session';

export type SnapshotRoute =
  | '/'
  | '/join'
  | '/waiting-room'
  | '/(game)/game-interface'
  | '/death-screen'
  | '/winner-screen'
  | '/loser-screen';

export type SnapshotRouter = {
  replace: (path: SnapshotRoute) => void;
};

function applyPendingPrompt(prompt: PendingPrompt) {
  const { setModalState } = useModalStore.getState();

  switch (prompt.kind) {
    case 'CUPID':
      setModalState({ type: 'CUPID', open: true });
      break;
    case 'LOVERS':
      useGameStore.getState().setLoverPartnerName(prompt.partnerName);
      setModalState({ type: 'LOVER', open: true });
      break;
    case 'SEER':
      setModalState({ type: 'SEER', open: true });
      break;
    case 'GUARD':
      useGameStore.getState().setGuardTargets(prompt.targets);
      setModalState({ type: 'GUARD', open: true });
      break;
    case 'WEREWOLF':
      useGameStore.getState().setVillagersList(prompt.targets);
      setModalState({ type: 'WEREWOLVES', open: true });
      break;
    case 'WITCH-HEAL':
      useGameStore.getState().setWerewolvesVictim(prompt.victimName);
      setModalState({ type: 'WITCH-HEAL', open: true });
      break;
    case 'WITCH-POISON':
      setModalState({ type: 'WITCH-POISON', open: true });
      break;
    case 'DAY-VOTE':
      setModalState({ type: 'DAY-VOTE', open: true });
      break;
    case 'HUNTER':
      useGameStore.getState().setHunterTargets(prompt.targets);
      setModalState({ type: 'HUNTER', open: true });
      break;
    case 'CAPTAIN':
      useGameStore.getState().setCaptainTargets(prompt.targets);
      setModalState({ type: 'CAPTAIN', open: true });
      break;
    case 'SCAPEGOAT':
      useGameStore.getState().setScapegoatTargets(prompt.targets);
      setModalState({ type: 'SCAPEGOAT', open: true });
      break;
    default:
      throw new Error(`Unknown prompt: ${prompt satisfies never}`);
  }
}

/**
 * Rebuild all local game state from a server snapshot (sent after a
 * successful rejoin) and land the player on the screen matching their
 * situation: result screens when finished, the death screen when dead,
 * the waiting room in the lobby, otherwise the game — with the action
 * they still owe the current phase reopened.
 */
export function applyGameSnapshot(
  snapshot: PlayerGameSnapshot,
  router: SnapshotRouter,
  sessions: SessionTokens
) {
  const playerStore = usePlayerStore.getState();
  const gameStore = useGameStore.getState();

  // The seat may have been recovered by name (lost token, new phone):
  // persist the token from the snapshot so the NEXT reconnect is automatic
  if (snapshot.self.sessionToken) {
    sessions.save(snapshot.self.sessionToken).catch((error) => {
      console.error('Failed to save session token', error);
    });
  }

  playerStore.setPlayer(snapshot.self);

  if (isGamePlayer(snapshot.self)) {
    gameStore.setRoleAssigned(snapshot.self.role);

    if (!snapshot.self.isAlive) {
      playerStore.playerIsDead();
    }
  }

  // Match the live-events behavior: the local list holds the OTHER living
  // players (dead ones are pruned by lobby:player-died as they die)
  gameStore.setPlayersList(
    snapshot.players
      .filter((p) => p.isAlive && p.socketId !== snapshot.self.socketId)
      .map(({ name, socketId }) => ({ name, socketId }))
  );
  gameStore.setCurrentPhase(snapshot.phase);
  gameStore.setCountdown(
    snapshot.countdown
      ? toLocalCountdown(
          snapshot.countdown.phase,
          snapshot.countdown.remainingMs
        )
      : null
  );

  // Before the prompt below: they say whether the phone buzzes for it
  if (snapshot.settings) {
    gameStore.setLobbySettings(snapshot.settings);
  }

  gameStore.setNews(snapshot.news ?? null);
  gameStore.setNightWaitsFor(snapshot.nightWaitsFor ?? null);
  gameStore.setLoverPartnerName(snapshot.loverName ?? null);
  gameStore.setIsCaptain(snapshot.isCaptain ?? false);
  gameStore.setArePowersLost(snapshot.arePowersLost ?? false);
  gameStore.setIsSpareLifeLost(snapshot.isSpareLifeLost ?? false);
  gameStore.setPardonedIdiotName(snapshot.pardonedIdiotName ?? null);
  // A redirect deferred before the disconnect: this snapshot routes instead
  gameStore.setPendingRedirect(false);

  if (snapshot.gameResult) {
    gameStore.setGameResult(snapshot.gameResult);
  }

  // A modal left open from before the disconnect may belong to a phase that
  // completed while we were gone — the snapshot's prompt is the truth. The
  // Seer's vision is only shown once, though: it stays until they close it
  const { modalState, closeModal } = useModalStore.getState();

  if (!(modalState.open && modalState.type === 'SEER-RESULT')) {
    closeModal();
  }

  if (snapshot.pendingPrompt) {
    applyPendingPrompt(snapshot.pendingPrompt);
  }

  if (snapshot.phase === 'FINISHED' && snapshot.gameResult) {
    router.replace(snapshot.didWin ? '/winner-screen' : '/loser-screen');

    return;
  }

  if (isGamePlayer(snapshot.self) && !snapshot.self.isAlive) {
    router.replace('/death-screen');

    return;
  }

  if (snapshot.phase === 'LOBBY') {
    router.replace('/waiting-room');

    return;
  }

  router.replace('/(game)/game-interface');
}
