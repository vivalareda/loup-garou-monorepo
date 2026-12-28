import { cpSync, createReadStream, existsSync } from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

// The narration lives in the narrator package, shared with the TV app and
// the server; the dashboard serves it at /audio like one of its own files
const AUDIO_DIR = path.resolve(__dirname, '../../packages/narrator/audio');

function narrationAudio(): Plugin {
  let outDir = '';

  return {
    name: 'narration-audio',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    // In development, straight from the package
    configureServer(server) {
      server.middlewares.use('/audio', (req, res, next) => {
        const clip = decodeURIComponent((req.url ?? '').split('?')[0]);
        const file = path.join(AUDIO_DIR, clip);

        if (!file.startsWith(AUDIO_DIR) || !existsSync(file)) {
          next();

          return;
        }

        res.setHeader('Content-Type', 'audio/mpeg');
        createReadStream(file).pipe(res);
      });
    },
    // In a build, copied next to the rest of the site
    writeBundle() {
      cpSync(AUDIO_DIR, path.join(outDir, 'audio'), { recursive: true });
    },
  };
}

export default defineConfig({
  plugins: [react(), narrationAudio()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
