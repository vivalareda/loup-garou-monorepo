import { isGamePlayer, type PlayerListItem, type Role } from '@repo/types';
import { ImpactFeedbackStyle, impactAsync } from 'expo-haptics';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { RoleAnimation } from '@/components/role-animation';
import { CARD_COLORS } from '@/components/role-card-art';
import { isPromptAllowed, type PromptType } from '@/hooks/prompt-rules';
import { isBuzzOnTurn, useGameStore } from '@/hooks/use-game-store';
import { type ModalData, useModalStore } from '@/hooks/use-modal-store';
import { usePlayerStore } from '@/hooks/use-player-store';
import {
  handleWitchHealChoice,
  handleWitchPoisonChoice,
  type WitchEmit,
} from '@/hooks/witch-actions';
import { ROLES } from '@/lib/game-labels';
import { socket } from '@/utils/sockets';

// The witch decisions take their emit as a parameter so they stay pure and
// unit-testable
const emitWitch: WitchEmit = socket.emit.bind(socket);

function WitchVictim({ name }: { name: string | null }) {
  return (
    <View style={body.center}>
      <Text style={body.bigName}>{name ?? 'Personne cette nuit'}</Text>
    </View>
  );
}

// Only the role is shown: the vision stays about the role, not the player
function SeerVision({ role }: { role: Role }) {
  return (
    <View style={body.center}>
      <RoleAnimation name={role} size={160} />
      <Text style={body.note}>Le joueur est</Text>
      <Text style={body.bigName}>{ROLES[role].label}</Text>
    </View>
  );
}

function LoverReveal({ partnerName }: { partnerName: string | null }) {
  return (
    <View style={body.center}>
      <RoleAnimation name="LOVER" size={160} />
      {partnerName && (
        <>
          <Text style={body.note}>Vous êtes en amour avec</Text>
          <Text style={body.bigName}>{partnerName}</Text>
        </>
      )}
    </View>
  );
}

const body = StyleSheet.create({
  center: { alignItems: 'center', gap: 8, paddingVertical: 8 },
  bigName: {
    fontFamily: 'BebasNeue_400Regular',
    fontSize: 44,
    lineHeight: 46,
    letterSpacing: 1.5,
    color: CARD_COLORS.cream,
    textAlign: 'center',
  },
  note: {
    fontSize: 15,
    lineHeight: 21,
    color: CARD_COLORS.lilac,
    textAlign: 'center',
  },
});

type PromptContext = {
  /** The other living players, who most prompts choose among. */
  others: PlayerListItem[];
  /** The village idiot, once pardoned: can't be voted for. */
  pardonedIdiotName: string | null;
  villagers: PlayerListItem[];
  hunterTargets: PlayerListItem[];
  guardTargets: PlayerListItem[];
  captainTargets: PlayerListItem[];
  scapegoatTargets: PlayerListItem[];
  werewolvesVictim: string | null;
  seerVision: { playerName: string; role: Role } | null;
  loverPartnerName: string | null;
  closeModal: () => void;
};

const socketIds = (players: PlayerListItem[]) =>
  players.map((player) => player.socketId);

function buildPrompt(type: PromptType, context: PromptContext): ModalData {
  switch (type) {
    case 'LOVER':
      return {
        type: 'confirm',
        title: 'Vous êtes amoureux !',
        data: <LoverReveal partnerName={context.loverPartnerName} />,
        // Long enough that nobody can tell the lovers by a quick tap
        buttonDelay: 7000,
        confirmLabel: 'Compris',
        onConfirm: () => socket.emit('alert:lover-closed-alert'),
      };
    case 'CUPID':
      return {
        type: 'selection',
        title: 'Choisissez deux amoureux',
        icon: 'CUPID',
        data: socketIds(context.others), // Cupid cannot pick themself
        selectionCount: 2,
        confirmLabel: 'Unir les amoureux',
        onConfirm: (picks: string[]) => socket.emit('cupid:lovers-pick', picks),
      };
    case 'SEER':
      return {
        type: 'selection',
        title: 'Qui voulez-vous sonder ?',
        icon: 'SEER',
        data: socketIds(context.others),
        selectionCount: 1,
        confirmLabel: 'Sonder',
        onConfirm: (pick: string) => socket.emit('seer:picked-player', pick),
      };
    case 'SEER-RESULT':
      return {
        type: 'confirm',
        icon: 'SEER',
        data: context.seerVision && (
          <SeerVision role={context.seerVision.role} />
        ),
        confirmLabel: 'Compris',
        // The night waits for it, for a few seconds
        onConfirm: () => socket.emit('seer:closed-vision'),
      };
    case 'GUARD':
      return {
        type: 'selection',
        title: 'Qui voulez-vous protéger ?',
        icon: 'GUARD',
        // Themself included, but not last night's
        data: socketIds(context.guardTargets),
        selectionCount: 1,
        confirmLabel: 'Protéger',
        onConfirm: (pick: string) => socket.emit('guard:picked-player', pick),
      };
    case 'WEREWOLVES':
      return {
        type: 'selection',
        title: 'Choisissez votre victime',
        icon: 'WEREWOLF',
        data: socketIds(context.villagers),
        werewolfModal: true,
        hideConfirmButton: true,
      };
    case 'WITCH-HEAL':
      return {
        type: 'yes-no',
        title: 'Voulez-vous sauver la victime ?',
        icon: 'WITCH',
        data: <WitchVictim name={context.werewolvesVictim} />,
        confirmLabel: 'Sauver',
        declineLabel: 'Laisser mourir',
        // GlobalModal passes the scalar "yes" / "no" for a yes-no modal,
        // not a string[] — sendWitchHeal compares the whole string
        onConfirm: (choice: string) =>
          handleWitchHealChoice(emitWitch, context.closeModal, choice),
      };
    case 'WITCH-POISON':
      return {
        type: 'selection',
        title: 'Choisissez une victime à empoisonner',
        icon: 'WITCH',
        data: socketIds(context.others), // The witch cannot poison herself
        selectionCount: 1,
        confirmLabel: 'Empoisonner',
        onConfirm: (pick: string) =>
          handleWitchPoisonChoice(emitWitch, context.closeModal, pick),
        onSkip: () =>
          handleWitchPoisonChoice(emitWitch, context.closeModal, null),
        skipLabel: 'Ne pas empoisonner',
      };
    case 'HUNTER':
      return {
        type: 'selection',
        title: 'Emportez quelqu’un avec vous',
        icon: 'HUNTER',
        data: socketIds(context.hunterTargets),
        selectionCount: 1,
        confirmLabel: 'Tirer',
        onConfirm: (pick: string) => socket.emit('hunter:killed-player', pick),
      };
    case 'CAPTAIN':
      return {
        type: 'selection',
        title: 'Égalité ! Capitaine, qui éliminez-vous ?',
        icon: 'CAPTAIN',
        data: socketIds(context.captainTargets),
        selectionCount: 1,
        confirmLabel: 'Trancher',
        onConfirm: (pick: string) => socket.emit('captain:picked-player', pick),
      };
    case 'SCAPEGOAT':
      return {
        type: 'selection',
        title: 'Choisissez ceux qui voteront demain',
        icon: 'SCAPEGOAT',
        // As many as they like
        data: socketIds(context.scapegoatTargets),
        disableButtonCondition: (picks: string[]) => picks.length === 0,
        confirmLabel: 'Désigner',
        onConfirm: (picks: string[]) =>
          socket.emit('scapegoat:picked-voters', picks),
      };
    case 'DAY-VOTE':
      return {
        type: 'selection',
        title: 'Qui voulez-vous éliminer ?',
        icon: 'VILLAGER',
        // No self-votes
        data: socketIds(
          context.others.filter(
            ({ name }) => name !== context.pardonedIdiotName
          )
        ),
        selectionCount: 1,
        confirmLabel: 'Voter',
        onConfirm: (pick: string) => socket.emit('day:player-voted', pick),
      };
    default:
      throw new Error(`Unknown modal type: ${type satisfies never}`);
  }
}

/**
 * Turns the prompt this player owes the game (`modalState`) into the modal
 * on screen, and keeps its list current while it is open. Mounted once in
 * the (game) layout, above every game screen: a hunter who was voted out is
 * already on the death screen when his last shot is asked of him.
 */
export function PromptPresenter() {
  const { player, isAlive } = usePlayerStore();
  const { modalState, openModal, closeModal } = useModalStore();

  const {
    playersList,
    pardonedIdiotName,
    villagersList,
    hunterTargets,
    guardTargets,
    captainTargets,
    scapegoatTargets,
    werewolvesVictim,
    seerVision,
    loverPartnerName,
  } = useGameStore();

  const role = player && isGamePlayer(player) ? player.role : null;

  useEffect(() => {
    if (!modalState.open || !role) {
      return;
    }

    if (!isPromptAllowed(modalState.type, role, isAlive)) {
      closeModal();

      return;
    }

    openModal(
      buildPrompt(modalState.type, {
        others: playersList,
        pardonedIdiotName,
        villagers: villagersList,
        hunterTargets,
        guardTargets,
        captainTargets,
        scapegoatTargets,
        werewolvesVictim,
        seerVision,
        loverPartnerName,
        closeModal,
      })
    );
  }, [
    modalState,
    role,
    isAlive,
    playersList,
    pardonedIdiotName,
    villagersList,
    hunterTargets,
    guardTargets,
    captainTargets,
    scapegoatTargets,
    werewolvesVictim,
    seerVision,
    loverPartnerName,
    openModal,
    closeModal,
  ]);

  const isLoverAlert = modalState.open && modalState.type === 'LOVER';

  // The lovers' alert comes unannounced, so the phone calls its owner even
  // where turns don't buzz
  useEffect(() => {
    if (isLoverAlert && !isBuzzOnTurn(useGameStore.getState())) {
      impactAsync(ImpactFeedbackStyle.Heavy).catch((error) => {
        console.error('Error triggering haptic feedback', error);
      });
    }
  }, [isLoverAlert]);

  return null;
}
