import { useKeepAwake } from 'expo-keep-awake';
import { Stack, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { BackHandler, Platform, View } from 'react-native';
import { PromptPresenter } from '@/components/prompt-presenter';
import { Banner } from '@/components/ui';
import { useConnectionStore } from '@/hooks/use-connection-store';
import { useGameStore } from '@/hooks/use-game-store';
import { useModalStore } from '@/hooks/use-modal-store';
import { buzzOnSpareLifeLost } from '@/hooks/spare-life-buzz';
import { buzz, usePromptReminders } from '@/hooks/use-prompt-reminders';
import { socket } from '@/utils/sockets';

export default function GameLayout() {
  // A living-room game means phones lying on the table between turns:
  // never let the screen lock (and the socket die) on any game route
  useKeepAwake();

  // Phones lie face down between turns: buzz until a pending prompt is
  // answered
  usePromptReminders();
  useEffect(() => buzzOnSpareLifeLost(buzz), []);

  const { pendingRedirect, setPendingRedirect } = useGameStore();

  const { modalState } = useModalStore();
  const connectionStatus = useConnectionStore((state) => state.status);
  const router = useRouter();

  useEffect(() => {
    socket.emit('lobby:get-players-list');
  }, []);

  // Android's back button would slide a player out of the running game, to
  // a join form that refuses them; the waiting room has its own way out
  useEffect(() => {
    if (Platform.OS !== 'android') {
      return;
    }

    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => true
    );

    return () => subscription.remove();
  }, []);

  // A death that arrived while a modal was open redirects once it closes
  useEffect(() => {
    if (!modalState.open && pendingRedirect) {
      router.replace('/death-screen');
      setPendingRedirect(false);
    }
  }, [router, pendingRedirect, modalState.open, setPendingRedirect]);

  return (
    <View className="flex-1">
      <PromptPresenter />
      <Stack screenOptions={{ headerShown: false, gestureEnabled: false }}>
        <Stack.Screen name="waiting-room" />
        <Stack.Screen name="death-screen" />
        <Stack.Screen name="winner-screen" />
        <Stack.Screen name="loser-screen" />
        {/* A fade, so the only thing that slides in is the card being dealt */}
        <Stack.Screen name="game-interface" options={{ animation: 'fade' }} />
      </Stack>
      {connectionStatus === 'reconnecting' && (
        <View className="absolute left-4 right-4 top-14 z-50">
          <Banner className="bg-ink-900" tone="warning">
            Connexion perdue — reconnexion en cours…
          </Banner>
        </View>
      )}
    </View>
  );
}
