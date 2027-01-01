/** Plays one clip frame by frame for preview.mjs, which films it. Not in the app. */
import { Idling, Speech, randomFrom } from './motion.js';
import { readJson } from './voice.js';

const post = (path, body) => fetch(path, { method: 'POST', body });

addEventListener('error', (event) => post('/log', event.message));

addEventListener('unhandledrejection', (event) =>
  post('/log', String(event.reason?.stack ?? event.reason))
);

const query = new URLSearchParams(location.search);
const clip = query.get('clip');
const roles = query.get('roles')?.split(',').filter(Boolean);
const names = query.get('names')?.split(',').filter(Boolean);
const fps = Number(query.get('fps'));
const stills = query.get('stills').split(',').filter(Boolean).map(Number);

while (!window.stage?.renderer)
  await new Promise((resolve) => setTimeout(resolve, 50));

const { renderer, scene, camera, narrator, backdrop } = window.stage;

renderer.setAnimationLoop(null);

renderer.setPixelRatio(1);

renderer.setSize(1920, 1080, false);

camera.aspect = 1920 / 1080;

camera.updateProjectionMatrix();

// The same film every time
Math.random = randomFrom(7);

narrator.idling = new Idling(7);

Object.assign(narrator, { nextBlink: 1, nextDart: 0, smooth: {} });

const clips = [];
let length = 0;

for (const name of clip.split('+')) {
  const lips = await readJson(`./lipsync/${name}.json`);
  const acting = await readJson(`./acting/${name}.json`).catch(() => undefined);
  const start = length;
  const end = start + lips.duration;
  length = end + Number(query.get('pause'));
  clips.push({ speech: new Speech(lips), acting, start, end });
}

const last = stills.length ? Math.max(...stills) : length;
let start = 0;

for (let frame = 0; frame <= last * fps; frame++) {
  const t = frame / fps;

  if (t >= clips[0]?.start) {
    const { speech, acting } = clips[0];
    ({ start } = clips[0]);
    narrator.speak(speech, acting, roles?.length ? roles : undefined, names);
    clips[0].start = Infinity;
  }

  if (t > clips[0]?.end) {
    clips.shift();
    narrator.hush();
  }

  narrator.update(t, 1 / fps, t - start, camera);

  if (stills.length && !stills.some((s) => Math.round(s * fps) === frame)) {
    continue;
  }

  backdrop.paint(renderer, camera);
  renderer.render(scene, camera);

  const picture = await new Promise((resolve) =>
    renderer.domElement.toBlob(resolve, 'image/jpeg', 0.96)
  );

  await post('/frame', picture);
}

await post('/done');
