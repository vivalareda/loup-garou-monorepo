#!/usr/bin/env node
// Films one clip as the TV shows it, frame by frame, without a TV:
//   node preview.mjs lovers/wake-up out.mp4
//   node preview.mjs lovers/wake-up out.jpg 4.5 6 9     (stills at these seconds)
//   node preview.mjs werewolves/wake-up+werewolves/fall-asleep out.mp4
//   ROLES=SEER,WITCH node preview.mjs reveal/several out.mp4   (whose cards)
//   ROLES=SEER,WITCH NAMES=Léa,Sam node preview.mjs reveal/several out.mp4
// Needs chromium and ffmpeg.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { build } from 'esbuild';

const here = import.meta.dirname;
const [clip, out, ...stills] = process.argv.slice(2);

if (!clip || !out) {
  console.error('usage: preview.mjs <clip> <out.mp4 | out.jpg> [seconds...]');
  process.exit(1);
}

const FPS = 30;
const SIZE = [1920, 1080];
const audio = join(here, '../../packages/narrator/audio');
const clips = join(here, '../../packages/narrator/clips');

const { outputFiles } = await build({
  entryPoints: [join(here, 'src/main.js'), join(here, 'src/preview.js')],
  bundle: true,
  write: false,
  outdir: '/',
  format: 'esm',
  target: 'chrome100',
  define: { SERVER_URL: '"http://localhost"' },
});

const scripts = Object.fromEntries(
  outputFiles.map((file) => [file.path, file.contents])
);

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.glb': 'model/gltf-binary',
  '.ttf': 'font/ttf',
};

async function read(path) {
  if (path in scripts) return scripts[path];

  if (path === '/') {
    const page = await readFile(join(here, 'web/index.html'), 'utf8');

    return page.replace(
      '</body>',
      '<script type="module" src="./preview.js"></script></body>'
    );
  }

  if (path.startsWith('/acting/')) {
    const name = path.slice('/acting/'.length, -'.json'.length);

    return readFile(join(clips, `${name.replace('/', '-')}.acting.json`));
  }

  return readFile(join(here, 'web', normalize(path)));
}

/** Seconds of silence after each clip, for what is left in the air. */
const PAUSE = Number(process.env.PAUSE ?? 1.6);
const names = clip.split('+');

/** What is heard, and when: his voice, and the sounds of his acting files. */
const tracks = [];
let length = 0;

for (const name of names) {
  const lips = await readFile(
    join(here, 'web/lipsync', `${name}.json`),
    'utf8'
  );

  const acting = await readFile(
    join(clips, `${name.replace('/', '-')}.acting.json`),
    'utf8'
  );

  tracks.push({ file: join(audio, `${name}.mp3`), at: length, volume: 1 });

  for (const { name: sound, at, volume = 1 } of JSON.parse(acting).sounds ?? [])
    tracks.push({
      file: join(audio, `../sounds/${sound}.mp3`),
      at: length + at,
      volume,
    });

  length += JSON.parse(lips).duration + PAUSE;
}

const voices = [
  ...tracks.map(
    ({ at, volume }, i) =>
      `[${i + 1}]volume=${volume},adelay=${Math.round(at * 1000)}:all=1[v${i}]`
  ),
  `${tracks.map((_, i) => `[v${i}]`).join('')}amix=${tracks.length}:normalize=0[voice]`,
].join(';');

const video = stills.length === 0;

const ffmpeg =
  video &&
  spawn(
    'ffmpeg',
    // prettier-ignore
    ['-y', '-v', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', FPS, '-i', '-',
      ...tracks.flatMap(({ file }) => ['-i', file]),
      '-filter_complex', voices, '-map', '0:v', '-map', '[voice]', '-c:v', 'libx264', '-crf', '17', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out],
    { stdio: ['pipe', 'inherit', 'inherit'] }
  );

const done = Promise.withResolvers();

if (ffmpeg) ffmpeg.stdin.on('error', done.reject);

let shot = 0;

const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url, 'http://localhost');

  if (request.method === 'POST') {
    const body = Buffer.concat(await request.toArray());

    if (pathname === '/log') done.reject(new Error(body.toString()));
    else if (pathname === '/done') done.resolve();
    else if (video) {
      if (!ffmpeg.stdin.write(body)) await once(ffmpeg.stdin, 'drain');
    } else {
      await writeFile(out.replace(/(\.\w+)$/, `-${stills[shot++]}$1`), body);
    }

    response.end();

    return;
  }

  try {
    const body = await read(pathname);
    const type = TYPES[extname(pathname) || '.html'];
    response.writeHead(200, { 'content-type': type }).end(body);
  } catch {
    response.writeHead(404).end();
  }
});

await once(server.listen(0, '127.0.0.1'), 'listening');

const query = new URLSearchParams({
  clip,
  fps: FPS,
  pause: PAUSE,
  stills: stills.join(),
  roles: process.env.ROLES ?? '',
  names: process.env.NAMES ?? '',
});

const profile = await mkdtemp(join(tmpdir(), 'narrator-'));

const chromium = spawn(
  process.env.CHROMIUM ?? 'chromium',
  [
    '--headless=new',
    '--use-angle=gl',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--no-first-run',
    `--user-data-dir=${profile}`,
    `--window-size=${SIZE}`,
    `http://127.0.0.1:${server.address().port}/?${query}`,
  ],
  { stdio: 'ignore' }
);

chromium.on('exit', () => done.reject(new Error('The browser closed')));

const late = setTimeout(
  () => done.reject(new Error('The page never finished')),
  8 * 60_000
);

try {
  await done.promise;
} finally {
  clearTimeout(late);

  if (chromium.exitCode === null && chromium.kill()) {
    await once(chromium, 'exit');
  }

  await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  server.close();
}

if (ffmpeg) {
  ffmpeg.stdin.end();
  await once(ffmpeg, 'exit');
}
