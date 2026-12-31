import tsconfigPaths from 'vite-tsconfig-paths';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    environment: 'node',
    // Tests about the silences set their own
    env: {
      NIGHTFALL_PAUSE_MS: '0',
      SLEEP_PAUSE_MS: '0',
      VERDICT_PAUSE_MS: '0',
      SEER_VISION_MS: '0',
    },
  },
});
