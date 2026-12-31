import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  EntryButton,
  EntryField,
  EntryHeading,
  EntryScreen,
  EntrySwitch,
} from '@/components/entry-screen';
import { Banner } from '@/components/ui';
import { useConnectionStore } from '@/hooks/use-connection-store';
import {
  parseLobbySettings,
  registerJoinListeners,
  submitJoin,
} from '@/hooks/use-join-game';
import { usePlayerStore } from '@/hooks/use-player-store';
import { rooms } from '@/utils/rooms';
import { lastPlayerName, sessionTokens } from '@/utils/session';
import { socket } from '@/utils/sockets';

/**
 * The name form of the room the app is in (entered on the room screen).
 * The room's code is shown only in the waiting room, once joined: a room's
 * creator cannot share it before being in, so they are always its first
 * player and therefore its host. They may also set how many players to
 * expect, for the game to start by itself, how many werewolves to deal, and
 * whether a captain settles tied votes.
 */
export default function JoinRoom() {
  const router = useRouter();
  // Set by the room screen for whoever created the room
  const isCreator = useLocalSearchParams().creator !== undefined;
  const [name, setName] = useState('');
  const [playerCount, setPlayerCount] = useState('');
  const [werewolfCount, setWerewolfCount] = useState('');
  const [hasCaptain, setHasCaptain] = useState(true);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [isJoining, setIsJoining] = useState(false);
  const { setPlayer } = usePlayerStore();

  const { recoveryFailed, setRecoveryFailed, status, roomCode } =
    useConnectionStore();

  const isDev = process.env.NODE_ENV === 'development';

  // Session restore on app start and after reconnects is handled globally
  // by useSessionRecovery in the root layout.

  useEffect(
    () =>
      registerJoinListeners(socket, {
        // Synchronous on purpose: awaiting the token write first would
        // leave a window where "Changer de partie" moves to another room
        // and this room's player lands on top of it
        onJoined: (playerData) => {
          console.log('server response', playerData);
          setIsJoining(false);
          setPlayer(playerData);
          router.replace('/waiting-room');
          lastPlayerName.save(playerData.name).catch((error) => {
            console.error('Failed to save the player name', error);
          });

          if (playerData.sessionToken) {
            sessionTokens.save(playerData.sessionToken).catch((error) => {
              console.error('Failed to save session token', error);
            });
          }
        },
        onRejected: (message) => {
          setIsJoining(false);
          setJoinError(message);
        },
      }),
    [router, setPlayer]
  );

  // Offer the name of the last game, unless one is being typed already
  useEffect(() => {
    lastPlayerName
      .get()
      .then((lastName) => setName((typed) => typed || (lastName ?? '')))
      .catch((error) => {
        console.error('Failed to read the last player name', error);
      });
  }, []);

  // A join in flight when the connection drops gets no answer: let the
  // player tap again once reconnected
  useEffect(
    () =>
      useConnectionStore.subscribe((state) => {
        if (state.status === 'reconnecting') {
          setIsJoining(false);
        }
      }),
    []
  );

  const handleJoinGame = () => {
    if (isJoining) {
      return;
    }

    setRecoveryFailed(false);
    setJoinError(null);

    // While the socket is reconnecting the join would be dropped (emits
    // are not replayed after an outage) and the button would spin forever
    if (status === 'reconnecting') {
      setJoinError('Connexion au serveur perdue — réessayez dans un instant.');

      return;
    }

    const parsed = isCreator
      ? parseLobbySettings(playerCount, werewolfCount, hasCaptain)
      : null;

    if (parsed?.ok === false) {
      setJoinError(parsed.error);

      return;
    }

    if (!submitJoin(socket, name, parsed?.settings)) {
      setJoinError('Entrez un nom valide.');

      return;
    }

    setIsJoining(true);
  };

  const handleChangeRoom = () => {
    setRecoveryFailed(false);
    rooms.leave();
    router.replace('/');
  };

  if (!roomCode) {
    return <Redirect href="/" />;
  }

  return (
    <EntryScreen>
      {recoveryFailed && (
        <Banner tone="warning">
          Session précédente expirée — rejoignez la partie.
        </Banner>
      )}
      {joinError && <Banner tone="error">{joinError}</Banner>}

      <EntryHeading>Entrez votre nom</EntryHeading>
      <EntryField
        accessibilityLabel="Votre nom"
        autoCapitalize="words"
        autoComplete="off"
        // A name is not a dictionary word: autocorrect turns "Reda"
        // into "Read" on submit
        autoCorrect={false}
        maxLength={20}
        onChangeText={setName}
        onSubmitEditing={handleJoinGame}
        placeholder="Votre nom"
        returnKeyType="join"
        spellCheck={false}
        value={name}
      />
      {isCreator && (
        <View style={styles.settings}>
          <View style={styles.setting}>
            <Text style={styles.label}>Joueurs</Text>
            <EntryField
              accessibilityLabel="Nombre de joueurs (facultatif)"
              keyboardType="number-pad"
              maxLength={2}
              onChangeText={setPlayerCount}
              onSubmitEditing={handleJoinGame}
              placeholder="Libre"
              value={playerCount}
            />
          </View>
          <View style={styles.setting}>
            <Text style={styles.label}>Loups-garous</Text>
            <EntryField
              accessibilityLabel="Nombre de loups-garous (facultatif)"
              keyboardType="number-pad"
              maxLength={2}
              onChangeText={setWerewolfCount}
              onSubmitEditing={handleJoinGame}
              placeholder="Auto"
              value={werewolfCount}
            />
          </View>
          <View style={styles.setting}>
            <Text style={styles.label}>Capitaine</Text>
            <EntrySwitch
              accessibilityLabel="Jouer avec un capitaine"
              onChange={setHasCaptain}
              value={hasCaptain}
            />
          </View>
        </View>
      )}
      {isCreator && (
        <Text style={styles.hint}>
          Avec un nombre de joueurs, la partie démarre toute seule dès que tout
          le monde est là. Auto : un loup-garou pour trois joueurs. Le
          capitaine, tiré au sort, tranche les égalités.
        </Text>
      )}
      <EntryButton
        disabled={name.trim() === '' || isJoining}
        label={isJoining ? 'Connexion…' : 'Entrer dans le village'}
        onPress={handleJoinGame}
      />
      <EntryButton
        label="Changer de partie"
        onPress={handleChangeRoom}
        variant="text"
      />

      {isDev && (
        <EntryButton
          label="Tester les modales"
          onPress={() => router.push('/modal-test')}
          variant="text"
        />
      )}
    </EntryScreen>
  );
}

const styles = StyleSheet.create({
  settings: { flexDirection: 'row', gap: 12 },
  setting: { flex: 1, gap: 6 },
  label: {
    fontFamily: 'BebasNeue_400Regular',
    fontSize: 16,
    letterSpacing: 1.5,
    color: '#c7c0da',
    textAlign: 'center',
  },
  hint: { fontSize: 13, lineHeight: 18, color: '#a59fbe', textAlign: 'center' },
});
