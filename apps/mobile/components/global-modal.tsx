import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { CaptainBadge } from '@/components/captain-badge';
import { EbonyButton, GhostButton } from '@/components/ebony-button';
import { CARD_COLORS } from '@/components/role-card-art';
import { RoleIcon } from '@/components/role-icons';
import { SheetFrame } from '@/components/sheet-frame';
import { useGameStore } from '@/hooks/use-game-store';
import {
  type ModalData,
  type ModalState,
  useModalStore,
} from '@/hooks/use-modal-store';
import { usePlayerStore } from '@/hooks/use-player-store';
import { packPick, togglePick } from '@/lib/picks';
import { socket } from '@/utils/sockets';

/**
 * The game's prompts (pick a player, yes or no, acknowledge news) as a
 * sheet rising from the bottom of the screen, over the night card.
 *
 * GlobalModal follows the modal store; PromptSheet is one prompt on screen.
 * The store closes a prompt at once, but the sheet still has to slide down,
 * so GlobalModal holds on to the last prompt until the sheet has left.
 */

const BADGE = 96;
const CELL_GAP = 10;

// Rising in takes a beat; leaving is quicker, the player is done with it
const ENTER = { duration: 300, easing: Easing.bezier(0.32, 0.72, 0, 1) };
const EXIT = { duration: 220, easing: Easing.bezier(0.32, 0.72, 0, 1) };

type ShownPrompt = {
  data: ModalData;
  state: ModalState;
  /** Counts prompts, so each new one mounts a fresh sheet. */
  id: number;
};

export function GlobalModal() {
  const { isOpen, modalData, modalState } = useModalStore();
  const [shown, setShown] = useState<ShownPrompt | null>(null);

  // Only the sheet that slid out clears: a newer prompt may have replaced
  // it while it was leaving
  const clearShown = useCallback(
    (id: number) =>
      setShown((current) => (current?.id === id ? null : current)),
    []
  );

  // Follow the store during render: a new prompt replaces the shown one,
  // and new data under the same prompt (the roster changed) updates it
  // without replaying the entrance
  if (isOpen && modalData && shown?.data !== modalData) {
    const isSamePrompt = shown?.state === modalState;

    setShown({
      data: modalData,
      state: modalState,
      id: isSamePrompt ? shown.id : (shown?.id ?? 0) + 1,
    });
  }

  if (!shown) {
    return null;
  }

  return (
    <Modal
      animationType="none"
      // Android's back button: the game waits on this answer, so it stays
      onRequestClose={() => undefined}
      statusBarTranslucent
      transparent
      visible
    >
      <PromptSheet
        data={shown.data}
        id={shown.id}
        isClosing={!isOpen}
        key={shown.id}
        onExited={clearShown}
      />
    </Modal>
  );
}

/** Seconds left before a delayed confirm button unlocks; 0 once it has. */
function useCountdown(ms: number) {
  const [left, setLeft] = useState(ms);

  useEffect(() => {
    if (left <= 0) {
      return;
    }

    const timer = setTimeout(() => setLeft((value) => value - 1000), 1000);

    return () => clearTimeout(timer);
  }, [left]);

  return Math.max(0, Math.ceil(left / 1000));
}

function PromptSheet({
  data,
  id,
  isClosing,
  onExited,
}: {
  data: ModalData;
  id: number;
  isClosing: boolean;
  onExited: (id: number) => void;
}) {
  const closeModal = useModalStore((state) => state.closeModal);

  const {
    villagersList,
    playersList,
    getPlayerNameFromSid,
    werewolfVotes,
    werewolfVoters,
    pardonedIdiotName,
  } = useGameStore();

  const ownName = usePlayerStore((state) => state.player?.name);

  const insets = useSafeAreaInsets();
  const { height: screenHeight } = useWindowDimensions();
  const [picked, setPicked] = useState<string[]>([]);
  const lockSeconds = useCountdown(data.buttonDelay ?? 0);

  // --- Selection ---

  const choices = Array.isArray(data.data) ? data.data : null;

  // A picked player may have died or left since
  const selection = data.werewolfModal
    ? packPick(picked, {
        choices: choices ?? [],
        voters: werewolfVoters,
        ownName,
      })
    : picked.filter((item) => choices?.includes(item));

  const isFull =
    data.selectionCount !== undefined &&
    selection.length >= data.selectionCount;

  // playersList leaves this player out
  const totalWerewolves = playersList.length - villagersList.length + 1;

  const toggle = (item: string) => {
    // Each tap is a werewolf's vote, replacing the previous one; a vote can
    // move but not be taken back
    if (data.werewolfModal) {
      setPicked([item]);
      socket.emit('werewolf:player-voted', item);

      return;
    }

    // From the latest picks, so two taps in one frame both count
    setPicked((current) =>
      togglePick(current, item, {
        choices: choices ?? [],
        limit: data.selectionCount,
      })
    );
  };

  const isConfirmDisabled = () => {
    if (lockSeconds > 0) {
      return true;
    }

    if (data.disableButtonCondition) {
      return data.disableButtonCondition(selection);
    }

    return data.selectionCount !== undefined && !isFull;
  };

  // --- Answers: each one tells the game, then closes the prompt ---

  // Set on the first answer: a double tap, or both buttons at once, would
  // otherwise answer twice before the closing sheet stops taking taps
  const hasAnswered = useRef(false);

  const answerOnce = (answer: () => void) => {
    if (hasAnswered.current) {
      return;
    }

    hasAnswered.current = true;
    answer();
    closeModal();
  };

  const confirm = () =>
    answerOnce(() => {
      if (data.type === 'yes-no') {
        data.onConfirm?.('yes');
      } else if (data.selectionCount === 1) {
        data.onConfirm?.(selection[0]);
      } else {
        data.onConfirm?.(selection);
      }
    });

  const decline = () =>
    answerOnce(() => {
      if (data.type === 'yes-no') {
        data.onConfirm?.('no');
      } else {
        data.onSkip?.();
      }
    });

  // --- Motion: rise on mount, slide down once the store has closed ---

  const reduceMotion = useReducedMotion();
  const shown = useSharedValue(0);
  // The sheet's own height, so it slides fully off screen whatever its size;
  // the badge sticks out above it and has to clear the edge too
  const sheetHeight = useSharedValue(screenHeight);
  const overhang = data.icon ? BADGE / 2 : 0;

  useEffect(() => {
    if (isClosing) {
      shown.set(
        withTiming(0, EXIT, (finished) => {
          if (finished) {
            scheduleOnRN(onExited, id);
          }
        })
      );
    } else {
      shown.set(withTiming(1, ENTER));
    }
  }, [isClosing, shown, onExited, id]);

  const sheetStyle = useAnimatedStyle(() => ({
    opacity: reduceMotion ? shown.value : 1,
    transform: reduceMotion
      ? []
      : [{ translateY: (1 - shown.value) * (sheetHeight.value + overhang) }],
  }));

  const scrimStyle = useAnimatedStyle(() => ({ opacity: shown.value }));

  const confirmLabel =
    data.confirmLabel ?? (data.type === 'yes-no' ? 'Oui' : 'Confirmer');

  // The quiet second button: a yes-no's no, or a skippable prompt's skip
  const declineLabel =
    data.type === 'yes-no'
      ? (data.declineLabel ?? 'Non')
      : data.onSkip && (data.skipLabel ?? 'Passer');

  return (
    <View
      // A closing sheet takes no more taps, so nothing is answered twice
      pointerEvents={isClosing ? 'none' : 'auto'}
      style={StyleSheet.absoluteFill}
    >
      <Animated.View style={[styles.scrim, scrimStyle]} />
      <Animated.View
        onLayout={(event) => sheetHeight.set(event.nativeEvent.layout.height)}
        style={[styles.sheetBox, sheetStyle]}
      >
        <SheetFrame
          style={[
            styles.sheet,
            data.icon && styles.sheetWithBadge,
            { paddingBottom: insets.bottom + 18 },
          ]}
        >
          {data.icon && (
            <View style={styles.badge}>
              {data.icon === 'CAPTAIN' ? (
                <CaptainBadge size={BADGE} />
              ) : (
                <RoleIcon name={data.icon} size={BADGE} />
              )}
            </View>
          )}
          {data.title && <Text style={styles.title}>{data.title}</Text>}

          {choices ? (
            <ScrollView
              contentContainerStyle={styles.grid}
              style={[styles.gridBox, { maxHeight: screenHeight * 0.45 }]}
            >
              {choices.map((item) => {
                const selected = selection.includes(item);
                const locked = !(selected || data.werewolfModal) && isFull;
                const votes = werewolfVotes[item] ?? 0;
                const name = getPlayerNameFromSid(item);
                const isKnownIdiot = name === pardonedIdiotName;
                const voterNames = werewolfVoters[item]?.join(', ');

                const nameText = (
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.tileName,
                      isKnownIdiot && styles.tileNameWithRole,
                      selected && styles.tileNameSelected,
                    ]}
                  >
                    {name}
                  </Text>
                );

                return (
                  <View key={item} style={styles.cell}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected, disabled: locked }}
                      // NativeWind would drop the style: see EntryButton
                      cssInterop={false}
                      disabled={locked}
                      onPress={() => toggle(item)}
                      style={({ pressed }) => [
                        styles.tile,
                        data.werewolfModal &&
                          totalWerewolves > 2 &&
                          styles.packTile,
                        selected && styles.tileSelected,
                        locked && styles.tileLocked,
                        pressed && styles.tilePressed,
                      ]}
                    >
                      {isKnownIdiot ? (
                        <View style={styles.nameWithRole}>
                          <RoleIcon name="VILLAGE_IDIOT" size={30} />
                          {nameText}
                        </View>
                      ) : (
                        nameText
                      )}
                      {data.werewolfModal && voterNames && (
                        <Text
                          style={[
                            styles.voters,
                            selected && styles.votersSelected,
                          ]}
                        >
                          {voterNames}
                        </Text>
                      )}
                      {data.werewolfModal && votes > 0 && (
                        <View style={styles.voteBadge}>
                          <Text style={styles.voteText}>
                            {votes}/{totalWerewolves}
                          </Text>
                        </View>
                      )}
                    </Pressable>
                  </View>
                );
              })}
            </ScrollView>
          ) : (
            data.data
          )}

          {!data.hideConfirmButton && (
            <View style={styles.actions}>
              <EbonyButton
                disabled={isConfirmDisabled()}
                label={
                  lockSeconds > 0
                    ? `${confirmLabel} (${lockSeconds})`
                    : confirmLabel
                }
                onPress={confirm}
              />
              {declineLabel && (
                <GhostButton label={declineLabel} onPress={decline} />
              )}
            </View>
          )}
        </SheetFrame>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(8, 7, 20, 0.55)',
  },
  sheetBox: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  sheet: { paddingHorizontal: 20, paddingTop: 28 },
  // Room for the badge's lower half, which overlaps the sheet
  sheetWithBadge: { paddingTop: BADGE / 2 + 8 },
  badge: { position: 'absolute', top: -BADGE / 2, alignSelf: 'center' },
  title: {
    fontFamily: 'BebasNeue_400Regular',
    fontSize: 32,
    lineHeight: 34,
    letterSpacing: 1.5,
    color: CARD_COLORS.cream,
    textAlign: 'center',
  },
  // Two columns at any width: each cell is half the row, and its padding
  // makes the gutter (pulled back out at the sheet's edges)
  gridBox: { marginHorizontal: -CELL_GAP / 2, marginTop: 18 - CELL_GAP / 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '50%', padding: CELL_GAP / 2 },
  // Grows with the names of a big pack
  tile: {
    minHeight: 64,
    flexGrow: 1,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#2b2745',
    borderWidth: 1,
    borderColor: 'rgba(193, 187, 217, 0.16)',
  },
  // Room for two lines of voters, so the tiles stay put while a pack votes
  packTile: { minHeight: 80 },
  tileSelected: {
    backgroundColor: CARD_COLORS.cream,
    borderColor: CARD_COLORS.cream,
  },
  tileLocked: { opacity: 0.35 },
  tilePressed: { transform: [{ scale: 0.97 }] },
  tileName: {
    fontFamily: 'BebasNeue_400Regular',
    fontSize: 26,
    letterSpacing: 1.5,
    color: CARD_COLORS.cream,
  },
  nameWithRole: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    maxWidth: '100%',
  },
  tileNameWithRole: { flexShrink: 1 },
  tileNameSelected: { color: '#151322' },
  voters: {
    // As wide as the tile, so that a long name breaks instead of sticking out
    alignSelf: 'stretch',
    fontSize: 13,
    lineHeight: 16,
    color: CARD_COLORS.lilac,
    textAlign: 'center',
  },
  votersSelected: { color: '#4d4966' },
  // On the tile's corner, in the gutter, clear of a long name
  voteBadge: {
    position: 'absolute',
    top: -CELL_GAP / 2,
    right: -CELL_GAP / 2,
    paddingHorizontal: 6,
    borderRadius: 6,
    backgroundColor: '#ed4841',
  },
  voteText: {
    fontFamily: 'BebasNeue_400Regular',
    fontSize: 14,
    letterSpacing: 1,
    color: '#fff',
  },
  actions: { marginTop: 20, gap: 4 },
});
