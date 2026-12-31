import {
  type LobbySettings,
  MIN_PLAYER_COUNT,
  playersNeededFor,
  type Role,
  werewolfCountFor,
} from '@repo/types';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CREAM,
  EntryButton,
  GROUND,
  VillageSky,
} from '@/components/entry-screen';
import { RolesGuide } from '@/components/roles-guide';
import { Avatar, Banner } from '@/components/ui';
import { formatRoomCode } from '@/hooks/room';
import { useConnectionStore } from '@/hooks/use-connection-store';
import { useGameStore } from '@/hooks/use-game-store';
import { usePlayerStore } from '@/hooks/use-player-store';
import { formatTimeLimit, ROLES } from '@/lib/game-labels';
import { rooms } from '@/utils/rooms';
import { socket } from '@/utils/sockets';

/** What a game that starts by itself still waits for. */
function autoStartHint(
  expectedPlayers: number,
  everyoneIsHere: boolean,
  narratorMissing: boolean
) {
  if (!narratorMissing) {
    return `La partie démarre dès que les ${expectedPlayers} joueurs sont là.`;
  }

  return everyoneIsHere
    ? "Tout le monde est là : la partie démarre dès qu'un narrateur se connecte."
    : `La partie démarre dès que les ${expectedPlayers} joueurs et le narrateur sont là.`;
}

/**
 * Whether the voice of the game is there. Without it, players with their
 * eyes closed can't tell when to wake up.
 */
function NarratorStatus({ isConnected }: { isConnected: boolean }) {
  if (isConnected) {
    return (
      <View accessibilityLiveRegion="polite" style={styles.countRow}>
        <Text style={styles.eyebrow}>Narrateur</Text>
        <Text style={styles.count}>Connecté</Text>
      </View>
    );
  }

  return (
    <View accessibilityLiveRegion="polite" style={styles.noNarrator}>
      <Text style={styles.noNarratorTitle}>Aucun narrateur connecté</Text>
      <Text style={styles.noNarratorHint}>
        Ouvrez l'app TV et entrez le code de la partie.
      </Text>
    </View>
  );
}

/**
 * The host's button, and what it is still waiting for. With a number of
 * expected players the game starts by itself, and the button is only for
 * starting without the missing ones, or without a narrator.
 */
function StartGame({
  joinedCount,
  settings,
  isSomeoneAway,
  narratorMissing,
}: {
  joinedCount: number;
  settings: LobbySettings;
  isSomeoneAway: boolean;
  narratorMissing: boolean;
}) {
  const { expectedPlayers, werewolfCount } = settings;
  const dealtWerewolves = werewolfCountFor(joinedCount, werewolfCount);
  const missing = MIN_PLAYER_COUNT - joinedCount;

  const manualStartHint = narratorMissing
    ? 'Sans narrateur, personne ne saura quand se réveiller.'
    : 'Lancez quand tout le monde est là.';

  const startHint =
    expectedPlayers === null
      ? manualStartHint
      : autoStartHint(
          expectedPlayers,
          joinedCount >= expectedPlayers && !isSomeoneAway,
          narratorMissing
        );

  const startLabel =
    expectedPlayers === null ? 'Lancer la partie' : 'Lancer sans attendre';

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
        label={narratorMissing ? 'Lancer sans narrateur' : startLabel}
        onPress={() =>
          socket.emit('lobby:start-game', { withoutNarrator: narratorMissing })
        }
        variant={
          expectedPlayers === null && !narratorMissing ? 'cream' : 'outline'
        }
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

/** What is known of the game to come, on one line. */
function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.countRow}>
      <Text style={styles.eyebrow}>{label}</Text>
      <Text style={styles.count}>{value}</Text>
    </View>
  );
}

/** The optional roles the creator turned on, and how many players they take. */
function ExtraRoles({
  roles,
  playerCount,
  werewolfCount,
}: {
  roles: readonly Role[];
  playerCount: number;
  werewolfCount: number | null;
}) {
  const needed = playersNeededFor(roles.length, werewolfCount);

  return (
    <View>
      <View style={[styles.countRow, styles.extraRoles]}>
        <Text style={styles.eyebrow}>Rôles en plus</Text>
        <Text style={[styles.count, styles.roleNames]}>
          {roles.map((role) => ROLES[role].label).join(', ')}
        </Text>
      </View>
      {playerCount < needed && (
        <Text style={[styles.hint, styles.warning]}>
          {roles.length > 1
            ? `Il faut ${needed} joueurs pour les avoir tous ; à moins, le hasard choisit.`
            : `Il faut ${needed} joueurs pour l’avoir.`}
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
    hasNarrator,
    actionError,
  } = useGameStore();

  const {
    expectedPlayers,
    werewolfCount,
    hasCaptain,
    debateSeconds,
    werewolfSeconds,
    optionalRoles = [],
  } = lobbySettings;

  // Not while it is unknown: an older server never says
  const narratorMissing = hasNarrator === false;

  const { player } = usePlayerStore();
  const roomCode = useConnectionStore((state) => state.roomCode);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [isGuideOpen, setIsGuideOpen] = useState(false);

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

  // In this screen's place, so it goes with it once the game starts
  if (isGuideOpen) {
    return <RolesGuide onClose={() => setIsGuideOpen(false)} />;
  }

  // playersList excludes the local player
  const joinedCount = playersList.length + 1;
  const isSomeoneAway = playersList.some((other) => other.isDisconnected);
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
              <View style={styles.codeActions}>
                <EntryButton
                  label="Partager le code"
                  onPress={shareCode}
                  variant="text"
                />
                <EntryButton
                  label="Voir les rôles"
                  onPress={() => setIsGuideOpen(true)}
                  variant="text"
                />
              </View>
            </View>
          )}
        </VillageSky>
        <View style={styles.list}>
          {actionError && <Banner tone="error">{actionError}</Banner>}

          {hasNarrator !== null && <NarratorStatus isConnected={hasNarrator} />}
          <Fact
            label="Joueurs"
            value={
              expectedPlayers === null
                ? `${joinedCount}`
                : `${joinedCount} / ${expectedPlayers}`
            }
          />
          {werewolfCount !== null && (
            <Fact label="Loups-garous" value={`${werewolfCount}`} />
          )}
          {hasCaptain !== undefined && (
            <Fact label="Capitaine" value={hasCaptain ? 'Oui' : 'Non'} />
          )}
          {optionalRoles.length > 0 && (
            <ExtraRoles
              playerCount={expectedPlayers ?? joinedCount}
              roles={optionalRoles}
              werewolfCount={werewolfCount}
            />
          )}
          {/* The usual game has no time limit, and says nothing of it */}
          {debateSeconds && (
            <Fact label="Débat" value={formatTimeLimit(debateSeconds)} />
          )}
          {werewolfSeconds && (
            <Fact
              label="Temps des loups-garous"
              value={formatTimeLimit(werewolfSeconds)}
            />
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
            isSomeoneAway={isSomeoneAway}
            joinedCount={joinedCount}
            narratorMissing={narratorMissing}
          />
        ) : (
          <Text style={styles.hint}>
            {expectedPlayers === null
              ? "L'hôte lance la partie quand tout le monde est là."
              : autoStartHint(
                  expectedPlayers,
                  joinedCount >= expectedPlayers && !isSomeoneAway,
                  narratorMissing
                )}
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
  codeActions: { flexDirection: 'row', gap: 28 },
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
  extraRoles: { gap: 16 },
  roleNames: { flex: 1, textAlign: 'right' },
  noNarrator: {
    gap: 2,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#ffc97f',
  },
  noNarratorTitle: {
    fontFamily: 'BebasNeue_400Regular',
    fontSize: 20,
    letterSpacing: 1,
    color: '#ffc97f',
  },
  noNarratorHint: { fontSize: 13, lineHeight: 18, color: LILAC },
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
