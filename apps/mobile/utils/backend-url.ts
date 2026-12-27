const GAME_SERVER_PORT = 3000;

/**
 * The http(s) base URL of the game server: the configured one, or else (in
 * development) the machine that served this app, as it usually also runs
 * the game server. `devHost` is Expo's `hostUri`, e.g. `192.168.1.10:8081`.
 */
export function resolveBackendUrl(
  configured: string | undefined,
  devHost: string | undefined
) {
  if (configured) {
    return configured;
  }

  // A tunnel only forwards the app's own port, not the game server's
  if (!devHost || devHost.includes('.exp.direct')) {
    throw new Error('Missing EXPO_PUBLIC_BACKEND_SERVER_URL env variable');
  }

  const [hostname] = devHost.split(':');

  return `http://${hostname}:${GAME_SERVER_PORT}`;
}
