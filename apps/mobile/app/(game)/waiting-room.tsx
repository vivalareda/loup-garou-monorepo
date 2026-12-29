import {
  type LobbySettings,
  MIN_PLAYER_COUNT,
  werewolfCountFor,
} from '@repo/types';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { ScrollView, Share, Text, View } from 'react-native';
import { Avatar, Backdrop, Banner, Button, Eyebrow } from '@/components/ui';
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
    <View className="gap-3">
      <Button
        disabled={missing > 0 || isSomeoneAway}
        label={
          expectedPlayers === null ? 'Lancer la partie' : 'Lancer sans attendre'
        }
        onPress={() => socket.emit('lobby:start-game')}
        variant={expectedPlayers === null ? 'primary' : 'secondary'}
      />
      <Text className="text-center text-sm text-ink-400">{hint}</Text>
      {missing <= 0 &&
        werewolfCount !== null &&
        dealtWerewolves < werewolfCount && (
          <Text className="text-center text-sm text-dawn-300">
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
    <View className="flex-row items-center gap-3 rounded-2xl bg-ink-800/80 px-3 py-2.5">
      <Avatar name={name} size={36} />
      <Text className="flex-1 text-base font-semibold text-moon-100">
        {name}
      </Text>
      {isDisconnected && (
        <Text className="text-xs text-dawn-300">Reconnexion…</Text>
      )}
      {isHost && <Text className="text-xs text-moon-500">👑 Hôte</Text>}
      {isSelf && (
        <View className="rounded-full bg-moon/15 px-2 py-0.5">
          <Text className="text-xs font-semibold text-moon">Vous</Text>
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
    <Backdrop>
      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-6 px-6 pb-6 pt-6"
      >
        <View className="items-center">
          <Eyebrow>Salle d'attente</Eyebrow>
          <Text className="mt-2 text-center text-3xl font-bold text-moon-100">
            Le village se rassemble
          </Text>
        </View>

        {displayCode && (
          <View className="items-center gap-3 rounded-3xl border border-moon/25 bg-ink-900/80 p-5">
            <Eyebrow>Code de la partie</Eyebrow>
            <Text
              className="text-4xl font-bold tracking-[6px] text-moon"
              selectable
            >
              {displayCode}
            </Text>
            <Button
              label="Partager le code"
              onPress={shareCode}
              size="sm"
              variant="secondary"
            />
          </View>
        )}

        {actionError && <Banner tone="error">{actionError}</Banner>}

        <View className="gap-2">
          <View className="mb-1 flex-row items-baseline justify-between">
            <Eyebrow>Joueurs</Eyebrow>
            <Text className="text-sm font-semibold text-ink-300">
              {expectedPlayers === null
                ? joinedCount
                : `${joinedCount} / ${expectedPlayers}`}
            </Text>
          </View>
          {werewolfCount !== null && (
            <View className="mb-1 flex-row items-baseline justify-between">
              <Eyebrow>Loups-garous</Eyebrow>
              <Text className="text-sm font-semibold text-ink-300">
                {werewolfCount}
              </Text>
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
      <View className="gap-3 px-6 pb-4 pt-3">
        {isHost ? (
          <StartGame
            settings={lobbySettings}
            isSomeoneAway={playersList.some((other) => other.isDisconnected)}
            joinedCount={joinedCount}
          />
        ) : (
          <Text className="text-center text-sm text-ink-400">
            {expectedPlayers === null
              ? "L'hôte lance la partie quand tout le monde est là."
              : autoStartHint(expectedPlayers)}
          </Text>
        )}

        <Button
          label="Quitter la partie"
          onPress={leaveRoom}
          size="sm"
          variant="ghost"
        />
      </View>
    </Backdrop>
  );
}
