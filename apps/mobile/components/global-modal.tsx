import { clsx } from 'clsx';
import { useEffect, useState } from 'react';
import { FlatList, Modal, Pressable, Text, View } from 'react-native';
import { Avatar, Button } from '@/components/ui';
import { useGameStore } from '@/hooks/use-game-store';
import { type ModalState, useModalStore } from '@/hooks/use-modal-store';
import { socket } from '@/utils/sockets';

function renderChildren(children: React.ReactNode) {
  return (
    <View className="my-3 w-full items-center justify-center">{children}</View>
  );
}

export function GlobalModal() {
  const { isOpen, modalData, modalState, closeModal } = useModalStore();

  const {
    villagersList,
    playersList,
    getPlayerNameFromSid,
    werewolfVotes: votes,
  } = useGameStore();

  // Selection and the confirm-button delay belong to the prompt they were
  // made for. `modalState` is a new object for every prompt (and on every
  // close), while `modalData` is also replaced under an open prompt when
  // the roster changes: tagging them with the prompt keeps a pick through
  // that, and never leaks it into a later prompt.
  const [picked, setPicked] = useState<{
    prompt: ModalState | null;
    items: string[];
  }>({ prompt: null, items: [] });

  const choices = Array.isArray(modalData?.data) ? modalData.data : [];

  // A picked player may have died or left since
  const selection =
    picked.prompt === modalState
      ? picked.items.filter((item) => choices.includes(item))
      : [];

  const setSelection = (items: string[]) =>
    setPicked({ prompt: modalState, items });

  const [delayElapsedFor, setDelayElapsedFor] = useState<ModalState | null>(
    null
  );

  const buttonDelay = modalData?.buttonDelay;
  const isDelayActive = Boolean(buttonDelay) && delayElapsedFor !== modalState;

  // playersList leaves this player out
  const totalWerewolves = playersList.length - villagersList.length + 1;

  const handleModalClose = () => {
    if (modalData?.selectionCount === 1) {
      modalData.onConfirm?.(selection[0]); // Single item for single selection
    } else {
      modalData?.onConfirm?.(selection); // Full array for multi-selection
    }

    closeModal();
  };

  const handleSkip = () => {
    modalData?.onSkip?.();
    closeModal();
  };

  const handleAnswer = (answer: 'yes' | 'no') => {
    modalData?.onConfirm?.(answer);
    closeModal();
  };

  useEffect(() => {
    if (!buttonDelay) {
      return;
    }

    const timer = setTimeout(() => {
      setDelayElapsedFor(modalState);
    }, buttonDelay);

    return () => clearTimeout(timer);
  }, [buttonDelay, modalState]);

  if (!(isOpen && modalData)) {
    return null;
  }

  const isSelected = (item: string) => selection.includes(item);

  const isItemDisabled = (item: string) => {
    if (modalData.selectionCount && !isSelected(item)) {
      return selection.length >= modalData.selectionCount;
    }

    return false;
  };

  const isButtonDisabled = () => {
    if (isDelayActive) {
      return true;
    }

    if (modalData.disableButtonCondition) {
      return modalData.disableButtonCondition(selection);
    }

    if (modalData.selectionCount) {
      return selection.length < modalData.selectionCount;
    }

    return false;
  };

  const handleSelection = (item: string) => {
    // Each tap is a werewolf's vote, replacing the previous one; a vote can
    // move but not be taken back
    if (modalData.werewolfModal) {
      setSelection([item]);
      socket.emit('werewolf:player-voted', item);

      return;
    }

    setSelection(
      isSelected(item)
        ? selection.filter((i) => i !== item)
        : [...selection, item]
    );
  };

  const getVoteCount = (item: string) => {
    return votes[item] || 0;
  };

  const renderPlayerList = () => {
    if (!(modalData.data && Array.isArray(modalData.data))) {
      console.error('Modal data is not an array:', modalData.data);

      return null;
    }

    return (
      <View className="mb-2 max-h-80">
        {modalData.selectionCount && modalData.selectionCount > 1 && (
          <Text className="mb-3 text-center text-sm text-ink-300">
            {selection.length} / {modalData.selectionCount} sélectionnés
          </Text>
        )}
        <FlatList
          contentContainerClassName="gap-2"
          data={modalData.data}
          keyExtractor={(item) => item}
          renderItem={({ item }) => {
            const name = getPlayerNameFromSid(item);
            const selected = isSelected(item);

            return (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{
                  selected,
                  disabled: isItemDisabled(item),
                }}
                className={clsx(
                  'flex-row items-center gap-3 rounded-2xl border px-3 py-2.5',
                  selected
                    ? 'border-moon bg-moon/15'
                    : 'border-ink-700 bg-ink-900/70',
                  isItemDisabled(item) && 'opacity-40'
                )}
                disabled={isItemDisabled(item)}
                onPress={() => handleSelection(item)}
              >
                <Avatar name={name} size={34} />
                <Text
                  className={clsx(
                    'flex-1 text-base',
                    selected ? 'font-bold text-moon' : 'text-moon-100'
                  )}
                >
                  {name}
                </Text>
                {modalData.werewolfModal && (
                  <Text className="text-sm font-semibold text-blood-300">
                    🐺 {getVoteCount(item)}/{totalWerewolves}
                  </Text>
                )}
                {selected && <Text className="text-lg text-moon">✓</Text>}
              </Pressable>
            );
          }}
          showsVerticalScrollIndicator={false}
        />
      </View>
    );
  };

  const renderButton = () => {
    if (modalData.hideConfirmButton) {
      return null;
    }

    if (modalData.type === 'yes-no') {
      return (
        <View className="mt-4 flex-row gap-3">
          <Button
            className="flex-1"
            label={modalData.declineLabel ?? 'Non'}
            onPress={() => handleAnswer('no')}
            variant="secondary"
          />
          <Button
            className="flex-1"
            label={modalData.confirmLabel ?? 'Oui'}
            onPress={() => handleAnswer('yes')}
          />
        </View>
      );
    }

    return (
      <View className="mt-4 gap-2">
        <Button
          disabled={isButtonDisabled()}
          label={modalData.confirmLabel ?? 'Confirmer'}
          onPress={handleModalClose}
        />
        {modalData.onSkip && (
          <Button
            label={modalData.skipLabel ?? 'Passer'}
            onPress={handleSkip}
            variant="ghost"
          />
        )}
      </View>
    );
  };

  return (
    <Modal
      animationType="fade"
      // Android's back button: the game waits on this answer, so it stays
      onRequestClose={() => undefined}
      statusBarTranslucent
      transparent
      visible={isOpen}
    >
      <View className="flex-1 justify-center bg-black/70 px-5">
        <View className="rounded-[28px] border border-ink-600 bg-ink-800 p-6">
          {modalData.title && (
            <Text className="mb-4 text-center text-xl font-bold text-moon-100">
              {modalData.title}
            </Text>
          )}

          {Array.isArray(modalData.data)
            ? renderPlayerList()
            : renderChildren(modalData.data)}

          {renderButton()}
        </View>
      </View>
    </Modal>
  );
}
