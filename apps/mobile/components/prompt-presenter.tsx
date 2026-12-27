import { isGamePlayer, type PlayerListItem, type Role } from '@repo/types';
import { ImpactFeedbackStyle, impactAsync } from 'expo-haptics';
import LottieView from 'lottie-react-native';
import { useEffect } from 'react';
import { Text, View } from 'react-native';
import { Eyebrow } from '@/components/ui';
import { isPromptAllowed, type PromptType } from '@/hooks/prompt-rules';
import { useGameStore } from '@/hooks/use-game-store';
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
    <View className="w-full items-center gap-4">
      <View className="w-full items-center rounded-2xl border border-blood/50 bg-blood/15 p-5">
        <Eyebrow className="text-blood-300">Victime des loups-garous</Eyebrow>
        <Text className="mt-2 text-2xl font-bold text-moon-100">
          {name ?? 'Personne cette nuit'}
        </Text>
      </View>
      <Text className="text-center text-sm text-ink-300">
        🧪 Votre potion de guérison ne sert qu'une fois.
      </Text>
    </View>
  );
}

function SeerVision({
  vision,
}: {
  vision: { playerName: string; role: Role };
}) {
  const role = ROLES[vision.role];

  return (
    <View className="items-center gap-2">
      <Text className="text-6xl">{role.emblem}</Text>
      <Text className="mt-2 text-lg text-ink-200">{vision.playerName} est</Text>
      <Text className="text-3xl font-bold text-moon">{role.label}</Text>
    </View>
  );
}

function LoverReveal({ partnerName }: { partnerName: string | null }) {
  return (
    <View className="my-5 items-center justify-center">
      <View className="h-48 w-48 items-center justify-center">
        <LottieView
          autoPlay
          loop
          source={require('../assets/cupid-animation.json')}
          style={{ width: 192, height: 192 }}
        />
      </View>
      {partnerName && (
        <Text className="mt-2 text-center text-lg text-ink-200">
          Vous aimez <Text className="font-bold text-rose">{partnerName}</Text>
          {'\n'}Si l'un de vous meurt, l'autre meurt aussi.
        </Text>
      )}
    </View>
  );
}

type PromptContext = {
  /** The other living players, who most prompts choose among. */
  others: PlayerListItem[];
  villagers: PlayerListItem[];
  hunterTargets: PlayerListItem[];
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
        title: 'Choisissez les amoureux',
        data: socketIds(context.others), // Cupid cannot pick themself
        selectionCount: 2,
        confirmLabel: 'Unir les amoureux',
        onConfirm: (picks: string[]) => socket.emit('cupid:lovers-pick', picks),
      };
    case 'SEER':
      return {
        type: 'selection',
        title: 'Qui voulez-vous sonder ?',
        data: socketIds(context.others),
        selectionCount: 1,
        confirmLabel: 'Sonder',
        onConfirm: (pick: string) => socket.emit('seer:picked-player', pick),
      };
    case 'SEER-RESULT':
      return {
        type: 'confirm',
        title: 'Votre vision',
        data: context.seerVision && <SeerVision vision={context.seerVision} />,
      };
    case 'WEREWOLVES':
      return {
        type: 'selection',
        title: 'Choisissez votre victime',
        data: socketIds(context.villagers),
        werewolfModal: true,
        hideConfirmButton: true,
      };
    case 'WITCH-HEAL':
      return {
        type: 'yes-no',
        title: 'Voulez-vous sauver la victime ?',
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
        data: socketIds(context.hunterTargets),
        selectionCount: 1,
        confirmLabel: 'Tirer',
        onConfirm: (pick: string) => socket.emit('hunter:killed-player', pick),
      };
    case 'DAY-VOTE':
      return {
        type: 'selection',
        title: 'Qui voulez-vous éliminer ?',
        data: socketIds(context.others), // No self-votes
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
    villagersList,
    hunterTargets,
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
        villagers: villagersList,
        hunterTargets,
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
    villagersList,
    hunterTargets,
    werewolvesVictim,
    seerVision,
    loverPartnerName,
    openModal,
    closeModal,
  ]);

  const isLoverAlert = modalState.open && modalState.type === 'LOVER';

  // The lovers' alert comes unannounced, so the phone calls its owner
  useEffect(() => {
    if (isLoverAlert) {
      impactAsync(ImpactFeedbackStyle.Heavy).catch((error) => {
        console.error('Error triggering haptic feedback', error);
      });
    }
  }, [isLoverAlert]);

  return null;
}
