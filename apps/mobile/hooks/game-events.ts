import type { RealtimeClient } from '@repo/realtime';
import { canAnswerWhenDead } from '@/hooks/prompt-rules';
import { clearLocalGame } from '@/hooks/room';
import { useGameStore } from '@/hooks/use-game-store';
import { useModalStore } from '@/hooks/use-modal-store';
import { usePlayerStore } from '@/hooks/use-player-store';
import type { SessionTokens } from '@/utils/session';

/** Server rejection reasons (alert:action-error), translated for the banner. */
const ACTION_ERROR_MESSAGES = new Map([
  [
    'Captain pick is not allowed now',
    'Le capitaine ne peut pas décider maintenant.',
  ],
  ['Cannot start the vote now', 'Impossible de lancer le vote maintenant.'],
  ['Cupid action is not allowed now', 'Cupidon ne peut pas agir maintenant.'],
  ['Day vote is not allowed now', 'Le vote du village est fermé.'],
  ['Game already started', 'La partie a déjà commencé.'],
  ['Game is finished', 'La partie est terminée.'],
  ['Game is not finished', "La partie n'est pas terminée."],
  ['A player is reconnecting', 'Un joueur est en train de se reconnecter.'],
  ['No narrator connected', 'Aucun narrateur connecté.'],
  [
    'Not one of the chosen voters',
    'Vous n’avez pas le droit de vote aujourd’hui.',
  ],
  ['Not enough players', "Il n'y a pas assez de joueurs."],
  ['Only the host can start the game', "Seul l'hôte peut lancer la partie."],
  [
    'Guard action is not allowed now',
    'Le salvateur ne peut pas agir maintenant.',
  ],
  [
    'Hunter pick is not allowed now',
    'Le chasseur ne peut pas tirer maintenant.',
  ],
  ['Invalid Captain target', 'Choisissez un des joueurs à égalité.'],
  ['Invalid Cupid selection', 'Sélection de Cupidon invalide.'],
  ['Invalid Guard target', 'Choisissez un autre joueur à protéger.'],
  ['Invalid Hunter target', 'Cible du chasseur invalide.'],
  ['Invalid Scapegoat pick', 'Choisissez au moins un joueur en vie.'],
  ['Invalid Seer target', 'Cible de la voyante invalide.'],
  ['Invalid vote target', 'Vote invalide : choisissez un joueur en vie.'],
  ['Invalid Witch target', 'Cible de la sorcière invalide.'],
  ['Invalid werewolf target', 'Cible des loups-garous invalide.'],
  ['Lover acknowledgement is not allowed now', 'Action impossible maintenant.'],
  [
    'Scapegoat pick is not allowed now',
    'Le bouc émissaire ne peut pas choisir maintenant.',
  ],
  ['Seer action is not allowed now', 'La voyante ne peut pas agir maintenant.'],
  ['Vote is out of date', 'Ce vote est obsolète.'],
  ['Werewolf vote is not allowed now', 'Le vote des loups-garous est fermé.'],
  [
    'Witch heal is not allowed now',
    'La sorcière ne peut pas soigner maintenant.',
  ],
  [
    'Witch poison is not allowed now',
    'La sorcière ne peut pas empoisonner maintenant.',
  ],
]);

export function translateActionError(message: string) {
  return ACTION_ERROR_MESSAGES.get(message) ?? message;
}

/** The only routes these listeners ever navigate to. */
export type GameEventRoute =
  | '/join'
  | '/death-screen'
  | '/winner-screen'
  | '/loser-screen';

export type GameEventRouter = {
  replace: (path: GameEventRoute) => void;
};

/**
 * Registers every game-level socket listener and returns the cleanup that
 * removes them. Extracted from the hook so it is unit-testable without
 * rendering React (mobile tests run in a plain node environment).
 *
 * Mounted ONCE at the app root (`use-game-events.ts`), above every screen:
 * a player who dies must keep receiving winner/loser routing, and the last
 * one to join gets their role before any game screen is up.
 */
export function registerGameEventListeners(
  router: GameEventRouter,
  socket: RealtimeClient,
  sessions: SessionTokens
) {
  const { setModalState } = useModalStore.getState();

  socket.on('cupid:pick-required', () => {
    setModalState({
      type: 'CUPID',
      open: true,
    });
  });

  socket.on('alert:player-is-lover', (partnerName) => {
    useGameStore.getState().setLoverPartnerName(partnerName);
    setModalState({
      type: 'LOVER',
      open: true,
    });
  });

  socket.on('seer:pick-required', () => {
    setModalState({
      type: 'SEER',
      open: true,
    });
  });

  socket.on('seer:vision-result', (playerName, role) => {
    useGameStore.getState().setSeerVision({ playerName, role });
    setModalState({
      type: 'SEER-RESULT',
      open: true,
    });
  });

  socket.on('guard:pick-required', (targets) => {
    useGameStore.getState().setGuardTargets(targets);
    const { modalState } = useModalStore.getState();

    // Sent again when one of them leaves or reconnects: the open prompt
    // follows the new targets
    if (!(modalState.open && modalState.type === 'GUARD')) {
      setModalState({ type: 'GUARD', open: true });
    }
  });

  socket.on('werewolf:pick-required', () => {
    // A new vote: last night's tallies mean nothing any more
    useGameStore.getState().setWerewolfVotes({});
    setModalState({
      type: 'WEREWOLVES',
      open: true,
    });
  });

  socket.on('witch:can-heal', (victimSid: string) => {
    const { getPlayerNameFromSid, setWerewolvesVictim } =
      useGameStore.getState();

    const self = usePlayerStore.getState().player;

    // The werewolves may target the witch, whom the roster leaves out
    setWerewolvesVictim(
      self?.socketId === victimSid ? self.name : getPlayerNameFromSid(victimSid)
    );
    setModalState({
      type: 'WITCH-HEAL',
      open: true,
    });
  });

  socket.on('witch:pick-poison-player', () => {
    setModalState({
      type: 'WITCH-POISON',
      open: true,
    });
  });

  socket.on('hunter:pick-required', (targets) => {
    useGameStore.getState().setHunterTargets(targets);
    setModalState({
      type: 'HUNTER',
      open: true,
    });
  });

  socket.on('captain:pick-required', (targets) => {
    useGameStore.getState().setCaptainTargets(targets);
    const { modalState } = useModalStore.getState();

    // Sent again when a tied player leaves or reconnects: the open prompt
    // follows the new targets
    if (!(modalState.open && modalState.type === 'CAPTAIN')) {
      setModalState({ type: 'CAPTAIN', open: true });
    }
  });

  socket.on('scapegoat:pick-required', (targets) => {
    useGameStore.getState().setScapegoatTargets(targets);
    const { modalState } = useModalStore.getState();

    // Sent again when a player leaves or reconnects: what they already picked
    // in the open prompt stays
    if (!(modalState.open && modalState.type === 'SCAPEGOAT')) {
      setModalState({ type: 'SCAPEGOAT', open: true });
    }
  });

  socket.on('day:voting-phase-start', () => {
    // Announced to the whole room, even to those on the join screen; the
    // dead only watch, as does the idiot the village pardoned
    const { player, isAlive } = usePlayerStore.getState();
    const { pardonedIdiotName } = useGameStore.getState();

    if (player && isAlive && player.name !== pardonedIdiotName) {
      setModalState({ type: 'DAY-VOTE', open: true });
    }
  });

  socket.on('alert:player-is-dead', () => {
    usePlayerStore.getState().playerIsDead();
    const { modalState, closeModal } = useModalStore.getState();

    // The dead have nothing to answer any more (a vote open when their
    // lover died, say), except a hunter his last shot
    if (modalState.open && !canAnswerWhenDead(modalState.type)) {
      closeModal();
      router.replace('/death-screen');
    } else if (modalState.open) {
      // Defer the redirect so what they are reading isn't ripped out from
      // under them; the (game) layout finishes it when the modal closes
      useGameStore.getState().setPendingRedirect(true);
    } else {
      router.replace('/death-screen');
    }
  });

  socket.on('alert:player-won', (result) => {
    useGameStore.getState().setGameResult(result);
    // The game is over: any still-open prompt (e.g. a hunter pick that
    // timed out) can no longer be answered, and a death redirect deferred
    // behind that modal must not clobber the end screen.
    useGameStore.getState().setPendingRedirect(false);
    useModalStore.getState().closeModal();
    router.replace('/winner-screen');
  });

  socket.on('alert:player-lost', (result) => {
    useGameStore.getState().setGameResult(result);
    useGameStore.getState().setPendingRedirect(false);
    useModalStore.getState().closeModal();
    router.replace('/loser-screen');
  });

  socket.on('alert:action-error', (message) => {
    useGameStore.getState().setActionError(translateActionError(message));
  });

  socket.on('game:restarted', () => {
    console.log('Server restarted the game — back to the join screen');
    clearLocalGame();
    // The server dropped all players; the old token can never rejoin. The
    // room is the same: everyone joins it again under a name
    sessions.clear().catch((error) => {
      console.error('Failed to clear session token', error);
    });
    router.replace('/join');
  });

  return () => {
    socket.off('cupid:pick-required');
    socket.off('alert:player-is-lover');
    socket.off('seer:pick-required');
    socket.off('seer:vision-result');
    socket.off('guard:pick-required');
    socket.off('werewolf:pick-required');
    socket.off('witch:can-heal');
    socket.off('witch:pick-poison-player');
    socket.off('hunter:pick-required');
    socket.off('captain:pick-required');
    socket.off('scapegoat:pick-required');
    socket.off('day:voting-phase-start');
    socket.off('alert:player-is-dead');
    socket.off('alert:player-won');
    socket.off('alert:player-lost');
    socket.off('alert:action-error');
    socket.off('game:restarted');
  };
}
