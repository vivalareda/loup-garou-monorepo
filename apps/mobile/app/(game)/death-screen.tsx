import { type DeathCause, type DeathInfo, isGamePlayer } from '@repo/types';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { BLOOD, FateHeading } from '@/components/fate-heading';
import { CARD_COLORS } from '@/components/role-card-art';
import { FallenRoleIcon } from '@/components/role-icons';
import { Backdrop } from '@/components/ui';
import { VillageNotice } from '@/components/village-notice';
import { useGameStore } from '@/hooks/use-game-store';
import { usePlayerStore } from '@/hooks/use-player-store';
import { describeNews } from '@/lib/day-news';
import { DEATH_LINES } from '@/lib/game-labels';

/**
 * Where the dead wait out the rest of the game: their fallen role, how they
 * died, and what the day changes for the village.
 */
export default function DeathScreen() {
  const { player } = usePlayerStore();
  const { news } = useGameStore();
  const notices = describeNews(news);
  const role = player && isGamePlayer(player) ? player.role : null;

  const ownDeath = [
    ...(news?.nightDeaths ?? []),
    ...(news?.dayDeaths ?? []),
  ].find(
    (death: DeathInfo) =>
      death.playerId === player?.socketId || death.playerName === player?.name
  );

  // The news starts over each night, so the cause is kept once it is known
  const [cause, setCause] = useState<DeathCause | null>(
    () => ownDeath?.cause ?? null
  );

  if (ownDeath?.cause && cause === null) {
    setCause(ownDeath.cause);
  }

  return (
    <Backdrop variant="moonlit">
      <View style={styles.screen}>
        <View style={styles.center}>
          <FateHeading
            art={role && <FallenRoleIcon name={role} size={180} />}
            line={cause && DEATH_LINES[cause]}
            title="Vous êtes mort"
            titleColor={BLOOD}
          />
        </View>
        {notices.length > 0 && (
          <View style={styles.notice}>
            <VillageNotice lines={notices} />
          </View>
        )}
        <Text style={styles.hint}>Les morts ne parlent pas</Text>
      </View>
    </Backdrop>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingBottom: 32 },
  center: { flex: 1, justifyContent: 'center' },
  notice: { paddingHorizontal: 24, paddingVertical: 16 },
  hint: {
    fontFamily: 'BebasNeue_400Regular',
    fontSize: 18,
    letterSpacing: 2.5,
    color: CARD_COLORS.lilac,
    textAlign: 'center',
  },
});
