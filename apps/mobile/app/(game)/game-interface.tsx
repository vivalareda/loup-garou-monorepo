import { isGamePlayer } from '@repo/types';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { RoleCard } from '@/components/role-card';
import { Backdrop, Banner, Button } from '@/components/ui';
import { useGameStore } from '@/hooks/use-game-store';
import { usePlayerStore } from '@/hooks/use-player-store';
import { palette } from '@/lib/palette';
import { describeTie } from '@/lib/tie-line';
import { socket } from '@/utils/sockets';

/**
 * The screen a living player keeps through the game: their role card, and
 * the vote button while the village debates. Everything else (prompts,
 * deaths) reaches them through modals and the narrator, except a tied vote:
 * it is also written, for the games without a narrator.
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
  const tie = news && describeTie(news);

  return (
    <Backdrop variant="moonlit">
      <View className="flex-1 items-center justify-center px-6">
        <RoleCard
          isCaptain={isCaptain}
          loverPartnerName={loverPartnerName}
          role={player.role}
        />
      </View>

      {(actionError || canStartVote || tie) && (
        <View className="gap-3 px-6 pb-4">
          {actionError && <Banner tone="error">{actionError}</Banner>}
          {tie && <Banner tone="info">{tie}</Banner>}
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
