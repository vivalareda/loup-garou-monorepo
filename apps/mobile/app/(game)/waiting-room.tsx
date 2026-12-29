import {
  type LobbySettings,
  MIN_PLAYER_COUNT,
  werewolfCountFor,
} from '@repo/types';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CREAM,
  EntryButton,
  GROUND,
  VillageSky,
} from '@/components/entry-screen';
import { Avatar, Banner } from '@/components/ui';
import { formatRoomCode } from '@/hooks/room';
import { useConnectionStore } from '@/hooks/use-connection-store';
import { useGameStore } from '@/hooks/use-game-store';
import { usePlayerStore } from '@/hooks/use-player-store';
import { rooms } from '@/utils/rooms';
import { socket } from '@/utils/sockets';

const autoStartHint = (expectedPlayers: number) =>
  `La partie démarre dès que les ${expectedPlayers} joueurs sont là.`;

/**
 * The host's button, and what it is still waiting for. With a number of
 * expected players the game starts by itself, and the button is only for
 * starting without the missing ones.
 */
function StartGame({
  joinedCount,
  settings,
  isSomeoneAway,
}: {
  joinedCount: number;
  settings: LobbySettings;
  isSomeoneAway: boolean;
}) {
  const { expectedPlayers, werewolfCount } = settings;
  const dealtWerewolves = werewolfCountFor(joinedCount, werewolfCount);
  const missing = MIN_PLAYER_COUNT - joinedCount;

  const startHint =
    expectedPlayers === null
      ? 'Lancez quand tout le monde est là.'
      : autoStartHint(expectedPlayers);

  const hint =
    missing > 0
      ? `Encore ${missing} joueur${missing > 1 ? 's' : ''} au minimum pour commencer.`
      : isSomeoneAway
        ? 'Un joueur est en train de se reconnecter.'
        : startHint;

  return (
    <View style={styles.startGame}>
      <EntryButton
        disabled={missing > 0 || isSomeoneAway}
        label={
          expectedPlayers === null ? 'Lancer la partie' : 'Lancer sans attendre'
        }
        onPress={() => socket.emit('lobby:start-game')}
        variant={expectedPlayers === null ? 'cream' : 'outline'}
      />
      <Text style={styles.hint}>{hint}</Text>
      {missing <= 0 &&
        werewolfCount !== null &&
        dealtWerewolves < werewolfCount && (
          <Text style={[styles.hint, styles.warning]}>
            À {joinedCount} joueurs, seulement {dealtWerewolves}{' '}
            {dealtWerewolves > 1 ? 'loups-garous' : 'loup-garou'}.
          </Text>
        )}
    </View>
  );
}

/** A joined player's seat. */
function Seat({
  name,
  isSelf,
  isHost,
  isDisconnected,
}: {
  name: string;
  isSelf?: boolean;
  isHost?: boolean;
  isDisconnected?: boolean;
}) {
  return (
    <View style={styles.seat}>
      <Avatar name={name} size={36} />
      <Text numberOfLines={1} style={styles.seatName}>
        {name}
      </Text>
      {isDisconnected && <Text style={styles.away}>Reconnexion…</Text>}
      {isHost && <Text style={styles.tag}>Hôte</Text>}
      {isSelf && (
        <View style={styles.selfPill}>
          <Text style={styles.selfLabel}>Vous</Text>
        </View>
      )}
    </View>
  );
}

export default function WaitingRoom() {
  const {
    playersList,
    roleAssigned,
    hostSocketId,
    lobbySettings,
    actionError,
  } = useGameStore();

  const { expectedPlayers, werewolfCount } = lobbySettings;

  const { player } = usePlayerStore();
  const roomCode = useConnectionStore((state) => state.roomCode);
  const router = useRouter();
  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (roleAssigned) {
      router.replace('/(game)/game-interface');
    }
  }, [router, roleAssigned]);

  if (!player) {
    // game:restarted resets the player store a tick before its
    // router.replace('/join') unmounts this screen — render nothing for
    // that frame instead of crashing the whole app.
    return null;
  }

  // playersList excludes the local player
  const joinedCount = playersList.length + 1;
  const isHost = hostSocketId !== null && hostSocketId === player.socketId;
  const displayCode = roomCode ? formatRoomCode(roomCode) : null;

  const shareCode = () => {
    if (displayCode) {
      Share.share({
        message: `Rejoins ma partie de Loup-Garou avec le code ${displayCode}`,
      }).catch((error) => console.error('Failed to share the code', error));
    }
  };

  const leaveRoom = () => {
    rooms.leave();
    router.replace('/');
  };

  return (
    <View style={styles.screen}>
      {/* The sky scrolls away with the list, so a small phone still shows
          the players */}
      <ScrollView bounces={false} style={styles.fill}>
        <VillageSky>
          {displayCode && (
            <View style={styles.codeBox}>
              <Text style={styles.eyebrow}>Code de la partie</Text>
              <Text selectable style={styles.code}>
                {displayCode}
              </Text>
              <EntryButton
                label="Partager le code"
                onPress={shareCode}
                variant="text"
              />
            </View>
          )}
        </VillageSky>
        <View style={styles.list}>
          {actionError && <Banner tone="error">{actionError}</Banner>}

          <View style={styles.countRow}>
            <Text style={styles.eyebrow}>Joueurs</Text>
            <Text style={styles.count}>
              {expectedPlayers === null
                ? joinedCount
                : `${joinedCount} / ${expectedPlayers}`}
            </Text>
          </View>
          {werewolfCount !== null && (
            <View style={styles.countRow}>
              <Text style={styles.eyebrow}>Loups-garous</Text>
              <Text style={styles.count}>{werewolfCount}</Text>
            </View>
          )}
          <Seat
            isHost={hostSocketId === player.socketId}
            isSelf
            name={player.name}
          />
          {playersList.map((other) => (
            <Seat
              isDisconnected={other.isDisconnected}
              isHost={hostSocketId === other.socketId}
              key={other.socketId}
              name={other.name}
            />
          ))}
        </View>
      </ScrollView>

      {/* Outside the scrolled list, so a big lobby does not push it away */}
      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        {isHost ? (
          <StartGame
            settings={lobbySettings}
            isSomeoneAway={playersList.some((other) => other.isDisconnected)}
            joinedCount={joinedCount}
          />
        ) : (
          <Text style={styles.hint}>
            {expectedPlayers === null
              ? "L'hôte lance la partie quand tout le monde est là."
              : autoStartHint(expectedPlayers)}
          </Text>
        )}

        <EntryButton
          label="Quitter la partie"
          onPress={leaveRoom}
          variant="text"
        />
      </View>
    </View>
  );
}

const LILAC = '#c7c0da';

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: GROUND },
  fill: { flex: 1 },
  codeBox: { alignItems: 'center', paddingTop: 20 },
  eyebrow: {
    fontFamily: 'BebasNeue_400Regular',
    fontSize: 16,
    letterSpacing: 2,
    color: LILAC,
  },
  code: {
    fontFamily: 'BebasNeue_400Regular',
    fontSize: 52,
    letterSpacing: 6,
    color: CREAM,
  },
  list: { paddingHorizontal: 28, paddingTop: 12, paddingBottom: 16, gap: 8 },
  countRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  count: {
    fontFamily: 'BebasNeue_400Regular',
    fontSize: 18,
    letterSpacing: 1,
    color: CREAM,
  },
  seat: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#4d4966',
    backgroundColor: '#23213c',
  },
  seatName: {
    flex: 1,
    fontFamily: 'BebasNeue_400Regular',
    fontSize: 22,
    letterSpacing: 1,
    color: CREAM,
  },
  away: { fontSize: 12, color: '#ffc97f' },
  tag: { fontSize: 12, color: LILAC },
  selfPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 226, 181, 0.15)',
  },
  selfLabel: { fontSize: 12, fontWeight: '600', color: CREAM },
  footer: { paddingHorizontal: 28, paddingTop: 12, gap: 4 },
  startGame: { gap: 10 },
  hint: { fontSize: 13, lineHeight: 18, color: '#a59fbe', textAlign: 'center' },
  warning: { color: '#ffc97f' },
});
