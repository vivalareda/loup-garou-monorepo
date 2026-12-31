import { isGamePlayer } from '@repo/types';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { RoleCard } from '@/components/role-card';
import { VillageNewsPanel } from '@/components/village-news';
import { Backdrop, Banner, Button } from '@/components/ui';
import { useGameStore } from '@/hooks/use-game-store';
import { usePlayerStore } from '@/hooks/use-player-store';
import { palette } from '@/lib/palette';
import { socket } from '@/utils/sockets';

/**
 * The screen a living player keeps through the game: their role card, what
 * the village was told today, and the vote button while it debates. Prompts
 * open above it. From the end of the vote until nightfall, who voted for whom
 * takes the card's place.
 */
export default function GameInterface() {
  const { player, isAlive } = usePlayerStore();

  const {
    countdown,
    actionError,
    setActionError,
    loverPartnerName,
    isCaptain,
    arePowersLost,
    pardonedIdiotName,
    news,
  } = useGameStore();

  /** The height the news and the button leave to the card, once measured. */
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

  const canStartVote = isAlive && countdown?.phase === 'DAY-DISCUSSION';
  const hasVoted = news?.dayVotes !== undefined;

  return (
    <Backdrop variant="moonlit">
      {news && hasVoted ? (
        <View className="flex-1 justify-center px-6 py-4">
          <VillageNewsPanel news={news} />
        </View>
      ) : (
        <View
          className="flex-1 items-center justify-center px-6"
          onLayout={(event) => setCardRoom(event.nativeEvent.layout.height)}
        >
          <RoleCard
            arePowersLost={arePowersLost}
            availableHeight={cardRoom}
            isCaptain={isCaptain}
            isPardonedIdiot={player.name === pardonedIdiotName}
            loverPartnerName={loverPartnerName}
            role={player.role}
          />
        </View>
      )}

      {(actionError || canStartVote || (news && !hasVoted)) && (
        <View className="gap-3 px-6 pb-4">
          {actionError && <Banner tone="error">{actionError}</Banner>}
          {news && !hasVoted && (
            <VillageNewsPanel
              news={news}
              // The pardoned idiot, who never votes, is told so already
              readerName={
                isAlive && player.name !== pardonedIdiotName
                  ? player.name
                  : undefined
              }
            />
          )}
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
