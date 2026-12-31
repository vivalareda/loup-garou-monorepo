import { isGamePlayer } from '@repo/types';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { RoleCard } from '@/components/role-card';
import { TieNotice } from '@/components/tie-notice';
import { Backdrop, Banner, Button } from '@/components/ui';
import { useGameStore } from '@/hooks/use-game-store';
import { usePlayerStore } from '@/hooks/use-player-store';
import { palette } from '@/lib/palette';
import { describeTie } from '@/lib/tie-line';
import { socket } from '@/utils/sockets';

/**
 * The screen a living player keeps through the game: their role card, the
 * vote button while the village debates, and how a tied vote ends. Prompts
 * open above it.
 */
export default function GameInterface() {
  const { player, isAlive } = usePlayerStore();

  const {
    countdown,
    actionError,
    setActionError,
    loverPartnerName,
    isCaptain,
    news,
  } = useGameStore();

  /** The height the tie and the button leave to the card, once measured. */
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
  const canStartVote = isAlive && countdown?.phase === 'DAY-DISCUSSION';

  return (
    <Backdrop variant="moonlit">
      <View
        className="flex-1 items-center justify-center px-6"
        onLayout={(event) => setCardRoom(event.nativeEvent.layout.height)}
      >
        <RoleCard
          availableHeight={cardRoom}
          isCaptain={isCaptain}
          loverPartnerName={loverPartnerName}
          role={player.role}
        />
      </View>

      {(actionError || canStartVote || tie) && (
        <View className="gap-3 px-6 pb-4">
          {actionError && <Banner tone="error">{actionError}</Banner>}
          {tie && <TieNotice tie={tie} />}
          {canStartVote && (
            <Button
              label="Passer au vote"
              onPress={() => socket.emit('day:start-vote')}
            />
          )}
        </View>
      )}
    </Backdrop>
  );
}
