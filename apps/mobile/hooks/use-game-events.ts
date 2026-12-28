import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { registerGameEventListeners } from '@/hooks/game-events';
import { useGameStore } from '@/hooks/use-game-store';
import { sessionTokens } from '@/utils/session';
import { socket } from '@/utils/sockets';

/** Feeds the game's events to the stores and routes. Mounted at the root. */
export function useGameEvents() {
  const router = useRouter();

  useEffect(() => {
    const { initializeSocketListeners, cleanupSocketListeners } =
      useGameStore.getState();

    initializeSocketListeners(socket);

    return () => cleanupSocketListeners(socket);
  }, []);

  useEffect(
    () =>
      registerGameEventListeners(
        { replace: (path) => router.replace(path) },
        socket,
        sessionTokens
      ),
    [router]
  );
}
