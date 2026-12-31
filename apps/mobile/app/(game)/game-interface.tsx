import { isGamePlayer } from '@repo/types';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { NightWait } from '@/components/night-wait';
import { RoleCard } from '@/components/role-card';
import { Backdrop, Banner } from '@/components/ui';
import { VillageNotice } from '@/components/village-notice';
import { useGameStore } from '@/hooks/use-game-store';
import { usePlayerStore } from '@/hooks/use-player-store';
import { describeNews } from '@/lib/day-news';
import { palette } from '@/lib/palette';
import { socket } from '@/utils/sockets';

/**
 * The screen a living player keeps through the game: their role card, what the
 * day changes for the village and, once it is over, the button that lets the
 * night fall. Prompts, the vote included, open above it.
 */
export default function GameInterface() {
  const { player, isAlive } = usePlayerStore();

  const {
    actionError,
    setActionError,
    loverPartnerName,
    isCaptain,
    arePowersLost,
    isSpareLifeLost,
    pardonedIdiotName,
    isRoleUnseen,
    markRoleSeen,
    news,
    nightWaitsFor,
  } = useGameStore();

  /** The height the news leaves to the card, once measured. */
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

  const isPardonedIdiot = player.name === pardonedIdiotName;

  const notices = describeNews(
    news,
    isAlive ? { name: player.name, isPardonedIdiot } : undefined
  );

  const isNightWaiting = nightWaitsFor !== null && nightWaitsFor.length > 0;

  return (
    <Backdrop variant="moonlit">
      <View
        className="flex-1 items-center justify-center px-6"
        onLayout={(event) => setCardRoom(event.nativeEvent.layout.height)}
      >
        <RoleCard
          arePowersLost={arePowersLost}
          availableHeight={cardRoom}
          isCaptain={isCaptain}
          isPardonedIdiot={isPardonedIdiot}
          isSpareLifeLost={isSpareLifeLost}
          isUnseen={isRoleUnseen}
          loverPartnerName={loverPartnerName}
          onSeen={markRoleSeen}
          role={player.role}
        />
      </View>

      {(actionError || notices.length > 0 || isNightWaiting) && (
        <View className="gap-3 px-6 pb-4">
          {actionError && <Banner tone="error">{actionError}</Banner>}
          {notices.length > 0 && <VillageNotice lines={notices} />}
          {isNightWaiting && (
            <NightWait
              onReady={() => socket.emit('day:ready-for-night')}
              ownName={player.name}
              waitsFor={nightWaitsFor}
            />
          )}
        </View>
      )}
    </Backdrop>
  );
}
