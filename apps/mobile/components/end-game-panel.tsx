import type { GameEndResult, WinningFaction } from '@repo/types';
import { useRouter } from 'expo-router';
import {
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EbonyButton, GhostButton } from '@/components/ebony-button';
import { BLOOD, FateHeading } from '@/components/fate-heading';
import { RoleAnimation } from '@/components/role-animation';
import { CARD_COLORS } from '@/components/role-card-art';
import {
  FallenRoleIcon,
  RoleIcon,
  type RoleIconName,
} from '@/components/role-icons';
import { SheetFrame } from '@/components/sheet-frame';
import { Backdrop } from '@/components/ui';
import { useGameStore } from '@/hooks/use-game-store';
import { usePlayerStore } from '@/hooks/use-player-store';
import { ROLES } from '@/lib/game-labels';
import { rooms } from '@/utils/rooms';
import { socket } from '@/utils/sockets';

const FACTION_LINES: Record<WinningFaction, string> = {
  villagers: 'Le village l’emporte',
  werewolves: 'Les loups-garous l’emportent',
  lovers: 'Les amoureux l’emportent',
};

const FACTION_ANIMATIONS: Record<WinningFaction, RoleIconName> = {
  villagers: 'VILLAGER',
  werewolves: 'WEREWOLF',
  lovers: 'LOVER',
};

const ICON_SIZE = 34;

/** Every player's role, revealed once the game is over; the dead fallen. */
function RoleReveal({
  result,
  ownSocketId,
}: {
  result: GameEndResult;
  ownSocketId: string | undefined;
}) {
  const { height: screenHeight } = useWindowDimensions();

  return (
    <ScrollView
      contentContainerStyle={styles.rows}
      showsVerticalScrollIndicator={false}
      // Scrolls past this, so a big game leaves the heading room on a small phone
      style={{ maxHeight: Math.min(300, screenHeight * 0.3) }}
    >
      {result.players.map((revealed) => {
        const { role } = revealed;

        return (
          <View key={revealed.socketId} style={styles.row}>
            {role && revealed.isAlive && (
              <RoleIcon name={role} size={ICON_SIZE} />
            )}
            {role && !revealed.isAlive && (
              <FallenRoleIcon name={role} size={ICON_SIZE} />
            )}
            <Text
              numberOfLines={1}
              style={[
                styles.name,
                revealed.socketId === ownSocketId && styles.ownName,
                !revealed.isAlive && styles.dead,
              ]}
            >
              {revealed.name}
            </Text>
            <Text style={[styles.role, !revealed.isAlive && styles.dead]}>
              {role ? ROLES[role].label : '?'}
            </Text>
          </View>
        );
      })}
    </ScrollView>
  );
}

/**
 * The winner and loser screens: the winning side's animation and title,
 * then a sheet with every player's role and the play-again control (any
 * player may trigger the server reset).
 */
export function EndGameScreen({ won }: { won: boolean }) {
  const { player } = usePlayerStore();
  const { gameResult } = useGameStore();

  const insets = useSafeAreaInsets();
  const router = useRouter();

  const leaveRoom = () => {
    rooms.leave();
    router.replace('/');
  };

  const faction = gameResult?.winningFaction;

  return (
    <Backdrop bleedBottom variant="moonlit">
      <View style={styles.hero}>
        <FateHeading
          art={
            faction && (
              <RoleAnimation name={FACTION_ANIMATIONS[faction]} size={140} />
            )
          }
          line={faction ? FACTION_LINES[faction] : null}
          title={won ? 'Victoire' : 'Défaite'}
          titleColor={won ? CARD_COLORS.cream : BLOOD}
        />
      </View>

      <SheetFrame style={[styles.sheet, { paddingBottom: insets.bottom + 18 }]}>
        {gameResult && (
          <RoleReveal ownSocketId={player?.socketId} result={gameResult} />
        )}
        <View style={styles.actions}>
          <EbonyButton
            label="Rejouer"
            onPress={() => socket.emit('game:restart')}
          />
          <GhostButton label="Quitter la partie" onPress={leaveRoom} />
        </View>
      </SheetFrame>
    </Backdrop>
  );
}

const styles = StyleSheet.create({
  hero: { flex: 1, justifyContent: 'center' },
  sheet: { paddingHorizontal: 20, paddingTop: 22, gap: 16 },
  rows: { gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: {
    flex: 1,
    fontFamily: 'BebasNeue_400Regular',
    fontSize: 22,
    letterSpacing: 1.2,
    color: CARD_COLORS.cream,
  },
  ownName: { textDecorationLine: 'underline' },
  role: { fontSize: 14, color: CARD_COLORS.lilac },
  dead: { opacity: 0.55 },
  actions: { gap: 4 },
});
