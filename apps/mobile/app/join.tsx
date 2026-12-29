import { Link, Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  Text,
  View,
} from 'react-native';
import { Backdrop, Banner, Button, Eyebrow, Field } from '@/components/ui';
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
 * expect, for the game to start by itself, and how many werewolves to deal.
 */
export default function JoinRoom() {
  const router = useRouter();
  // Set by the room screen for whoever created the room
  const isCreator = useLocalSearchParams().creator !== undefined;
  const [name, setName] = useState('');
  const [playerCount, setPlayerCount] = useState('');
  const [werewolfCount, setWerewolfCount] = useState('');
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
      ? parseLobbySettings(playerCount, werewolfCount)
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
    <Backdrop variant="artwork">
      {/* Tapping outside the field closes the keyboard; not an a11y target */}
      <Pressable
        accessible={false}
        className="flex-1"
        onPress={Keyboard.dismiss}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          className="flex-1 justify-end px-6 pb-6"
        >
          <View className="gap-3">
            {recoveryFailed && (
              <Banner tone="warning">
                Session précédente expirée — rejoignez la partie.
              </Banner>
            )}
            {joinError && <Banner tone="error">{joinError}</Banner>}

            <Text className="mb-1 text-center text-2xl font-bold text-moon-100">
              Comment vous appelle-t-on ?
            </Text>
            <Field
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
              <View className="gap-2">
                <View className="flex-row gap-3">
                  <View className="flex-1 gap-2">
                    <Eyebrow className="text-center">Joueurs</Eyebrow>
                    <Field
                      accessibilityLabel="Nombre de joueurs (facultatif)"
                      keyboardType="number-pad"
                      maxLength={2}
                      onChangeText={setPlayerCount}
                      onSubmitEditing={handleJoinGame}
                      placeholder="Libre"
                      value={playerCount}
                    />
                  </View>
                  <View className="flex-1 gap-2">
                    <Eyebrow className="text-center">Loups-garous</Eyebrow>
                    <Field
                      accessibilityLabel="Nombre de loups-garous (facultatif)"
                      keyboardType="number-pad"
                      maxLength={2}
                      onChangeText={setWerewolfCount}
                      onSubmitEditing={handleJoinGame}
                      placeholder="Auto"
                      value={werewolfCount}
                    />
                  </View>
                </View>
                <Text className="text-center text-sm text-ink-300">
                  Avec un nombre de joueurs, la partie démarre toute seule dès
                  que tout le monde est là. Auto : un loup-garou pour trois
                  joueurs.
                </Text>
              </View>
            )}
            <Button
              disabled={name.trim() === ''}
              label="Entrer dans le village"
              loading={isJoining}
              onPress={handleJoinGame}
            />
            <Button
              label="Changer de partie"
              onPress={handleChangeRoom}
              size="sm"
              variant="ghost"
            />

            {isDev && (
              <Link asChild href="/modal-test">
                <Button
                  label="🧪 Tester les modales"
                  onPress={() => undefined}
                  size="sm"
                  variant="ghost"
                />
              </Link>
            )}
          </View>
        </KeyboardAvoidingView>
      </Pressable>
    </Backdrop>
  );
}
