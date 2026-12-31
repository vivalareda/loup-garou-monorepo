import type { GameEndResult, WinningFaction } from '@repo/types';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { type ReactNode, useRef, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { EbonyButton } from '@/components/ebony-button';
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
const ROW_GAP = 6;

/** How much of the list the line telling there is more covers. */
const HINT_HEIGHT = 30;

/** The sheet's color behind the end of the list, which fades into it. */
const FADE = ['#1b1a3000', '#1b1a30'] as const;

/**
 * A list of `rowCount` rows of the same height that scrolls once it is too
 * tall for the screen. While some are still below, it fades out over a line
 * telling how many: a list cut right between two rows looks complete.
 */
function ScrollingRows({
  rowCount,
  children,
}: {
  rowCount: number;
  children: ReactNode;
}) {
  const { height: screenHeight } = useWindowDimensions();
  const sizes = useRef({ box: 0, content: 0, scrolled: 0 });
  const [below, setBelow] = useState(0);

  const measure = (changed: Partial<typeof sizes.current>) => {
    Object.assign(sizes.current, changed);
    const { box, content, scrolled } = sizes.current;

    // Nothing to tell before it is laid out, nor at the end, give or take a
    // rounded pixel
    if (box === 0 || content - scrolled - box <= 1) {
      setBelow(0);

      return;
    }

    const rowHeight = (content + ROW_GAP) / rowCount;
    const uncovered = scrolled + box - HINT_HEIGHT;
    // A row half gone under the line still counts as below
    const readable = Math.floor((uncovered + ROW_GAP + 1) / rowHeight);
    setBelow(Math.min(rowCount, Math.max(1, rowCount - readable)));
  };

  return (
    <View>
      <ScrollView
        contentContainerStyle={styles.rows}
        onContentSizeChange={(_, content) => measure({ content })}
        onLayout={(event) => measure({ box: event.nativeEvent.layout.height })}
        onScroll={(event) =>
          measure({ scrolled: event.nativeEvent.contentOffset.y })
        }
        scrollEventThrottle={32}
        showsVerticalScrollIndicator={false}
        // Scrolls past this, so a big game leaves the heading room on a small phone
        style={{ maxHeight: Math.min(300, screenHeight * 0.3) }}
      >
        {children}
      </ScrollView>
      {below > 0 && (
        <View style={styles.hint}>
          <LinearGradient colors={FADE} style={styles.hintFade} />
          <View style={styles.hintLine}>
            <Text style={styles.hintText}>
              Encore {below} {below > 1 ? 'joueurs' : 'joueur'}
            </Text>
            <Svg height={8} width={14}>
              <Path
                d="M2 1.5L7 6.5L12 1.5"
                fill="none"
                stroke={CARD_COLORS.cream}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
              />
            </Svg>
          </View>
        </View>
      )}
    </View>
  );
}

/** Every player's role, revealed once the game is over; the dead fallen. */
function RoleReveal({
  result,
  ownSocketId,
}: {
  result: GameEndResult;
  ownSocketId: string | undefined;
}) {
  return (
    <ScrollingRows rowCount={result.players.length}>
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
    </ScrollingRows>
  );
}

/**
 * The winner and loser screens: the winning side's animation and title,
 * then a sheet with every player's role and the way out, to create or join
 * the next game.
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
        <EbonyButton label="Quitter la partie" onPress={leaveRoom} />
      </SheetFrame>
    </Backdrop>
  );
}

const styles = StyleSheet.create({
  hero: { flex: 1, justifyContent: 'center' },
  sheet: { paddingHorizontal: 20, paddingTop: 22, gap: 16 },
  rows: { gap: ROW_GAP },
  // Lets the finger through to the list it covers
  hint: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    left: 0,
    pointerEvents: 'none',
  },
  hintFade: { height: 28 },
  hintLine: {
    height: HINT_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingTop: 10,
    backgroundColor: FADE[1],
  },
  hintText: { fontSize: 14, lineHeight: 18, color: CARD_COLORS.cream },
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
});
