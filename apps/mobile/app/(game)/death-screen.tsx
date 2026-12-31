import { type DeathCause, type DeathInfo, isGamePlayer } from '@repo/types';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { BLOOD, FateHeading } from '@/components/fate-heading';
import { CARD_COLORS } from '@/components/role-card-art';
import { FallenRoleIcon } from '@/components/role-icons';
import { Backdrop, Banner } from '@/components/ui';
import { useGameStore } from '@/hooks/use-game-store';
import { usePlayerStore } from '@/hooks/use-player-store';
import { DEATH_LINES } from '@/lib/game-labels';
import { describeTie } from '@/lib/tie-line';

/** Where the dead wait out the rest of the game: their fallen role, how they died. */
export default function DeathScreen() {
  const { player } = usePlayerStore();
  const { news } = useGameStore();
  const tie = news && describeTie(news);
  const role = player && isGamePlayer(player) ? player.role : null;

  const ownDeath = [
    ...(news?.nightDeaths ?? []),
    ...(news?.dayDeaths ?? []),
  ].find(
    (death: DeathInfo) =>
      death.playerId === player?.socketId || death.playerName === player?.name
  );

  // The news starts over each dawn, so the cause is kept once it is known
  const [cause, setCause] = useState<DeathCause | null>(
    () => ownDeath?.cause ?? null
  );

  if (ownDeath && cause === null) {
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
        {tie && (
          <Banner className="mx-6 mb-6" tone="info">
            {tie}
          </Banner>
        )}
        <Text style={styles.hint}>Les morts ne parlent pas</Text>
      </View>
    </Backdrop>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingBottom: 32 },
  center: { flex: 1, justifyContent: 'center' },
  hint: {
    fontFamily: 'BebasNeue_400Regular',
    fontSize: 18,
    letterSpacing: 2.5,
    color: CARD_COLORS.lilac,
    textAlign: 'center',
  },
});
