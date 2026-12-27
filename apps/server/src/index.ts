import { resolvePlayerCount } from '@/config';
import { createGameRuntime } from '@/game-runtime';
import { DashboardNarrator } from '@/server/dashboard-narrator';
import { crashOnMissingClips } from '@/server/clip-files';
import { startServer } from '@/server/http-server';
import { LocalNarrator } from '@/server/local-narrator';
import { host } from '@/server/sockets';

// Fail fast on a bad PLAYER_COUNT before any socket is accepted
console.log(`Game starts at ${resolvePlayerCount()} players`);

// Raw mode only exists on a real terminal; skip the restart key when
// running without a TTY (CI, piped output, process managers)
if (process.stdin.isTTY) {
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.setEncoding('utf8');

  console.log('Press r to restart new game');
}

// Where the clips play: NARRATOR=dashboard is a dashboard tab, `local` this
// machine's speakers. The speakers only work on macOS and Windows
// (sound-play has no Linux player), so elsewhere a dashboard tab narrates
const narratorKind =
  process.env.NARRATOR ??
  (['darwin', 'win32'].includes(process.platform) ? 'local' : 'dashboard');

const narrator =
  narratorKind === 'dashboard' || !narratorKind
    ? new DashboardNarrator(host)
    : new LocalNarrator();

if (narrator instanceof DashboardNarrator) {
  console.log(
    'Narration plays in a dashboard tab: open it and press "Play narration here"'
  );
}

// `pnpm dev` runs the TypeScript sources, `pnpm start` the compiled ones
const isDev = import.meta.url.endsWith('.ts');

if (isDev) {
  crashOnMissingClips(narrator);
}

// A living-room game in progress is worth more than a clean crash: log what
// went wrong and keep every phone connected
process.on('unhandledRejection', (error) => {
  console.error('Unhandled rejection:', error);
});

// The dashboard's admin:* testing tools stay on: on Node it is a testing
// rig (see AGENTS.md "Intentional tradeoffs")
const runtime = createGameRuntime({ host, narrator, adminEvents: true });

process.stdin.on('data', (key: string) => {
  const keyPressed = key.toString().toLowerCase();

  if (keyPressed === 'r') {
    // In-place reset: the same handler objects keep serving the existing
    // sockets, so no second 'connection' handler is ever registered
    console.log('Resetting game state...');
    runtime.reset();
  }
});

startServer();
