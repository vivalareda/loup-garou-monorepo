import { isGamePlayer } from '@repo/types';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { RoleCard } from '@/components/role-card';
import { TieNotice } from '@/components/tie-notice';
import { Backdrop, Banner } from '@/components/ui';
import { useGameStore } from '@/hooks/use-game-store';
import { usePlayerStore } from '@/hooks/use-player-store';
import { palette } from '@/lib/palette';
import { describeTie } from '@/lib/tie-line';
import { socket } from '@/utils/sockets';

/**
 * The screen a living player keeps through the game: their role card, and how
 * a tied vote ends. Prompts, the vote included, open above it.
 */
export default function GameInterface() {
  const { player } = usePlayerStore();

  const {
    actionError,
    setActionError,
    loverPartnerName,
    isCaptain,
    isRoleUnseen,
    markRoleSeen,
    news,
  } = useGameStore();

  /** The height the tie leaves to the card, once measured. */
  const [cardRoom, setCardRoom] = useState<number>();

  // Socket listeners (game events + store listeners) are mounted once in
  // app/(game)/_layout.tsx so they outlive this screen; refresh the roster
  // when the interface appears
  useEffect(() => {
    socket.emit('lobby:get-players-list');
  }, []);

  useEffect(() => {
    if (!actionError) {
      return;
    }

    const timer = setTimeout(() => setActionError(null), 6000);

    return () => clearTimeout(timer);
  }, [actionError, setActionError]);

  if (!player) {
    return (
      <Backdrop variant="moonlit">
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={palette.moon.DEFAULT} />
        </View>
      </Backdrop>
    );
  }

  if (!isGamePlayer(player)) {
    return null;
  }

  const tie = news && describeTie(news);

  return (
    <Backdrop variant="moonlit">
      <View
        className="flex-1 items-center justify-center px-6"
        onLayout={(event) => setCardRoom(event.nativeEvent.layout.height)}
      >
        <RoleCard
          availableHeight={cardRoom}
          isCaptain={isCaptain}
          isUnseen={isRoleUnseen}
          loverPartnerName={loverPartnerName}
          onSeen={markRoleSeen}
          role={player.role}
        />
      </View>

      {(actionError || tie) && (
        <View className="gap-3 px-6 pb-4">
          {actionError && <Banner tone="error">{actionError}</Banner>}
          {tie && <TieNotice tie={tie} />}
        </View>
      )}
    </Backdrop>
  );
}
