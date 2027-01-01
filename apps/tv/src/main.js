import {
  NeutralToneMapping,
  PerspectiveCamera,
  Scene,
  TextureLoader,
  WebGLRenderer,
} from 'three';
import { CodeScreen, readable } from './code-screen.js';
import { Narrator } from './narrator.js';
import { Room, findRoom } from './room.js';
import { paintBackdrop } from './sky.js';
import { Voice } from './voice.js';
import { VoteBoard } from './votes.js';

/** Played by "Tester la voix": the clip he has the most to do in. */
const SAMPLE = 'night/village-falls-asleep';

/** Picture heights to try, best first, until the TV keeps up. */
const HEIGHTS = [1080, 960, 840, 720];
const SMOOTH_FPS = 52;

/** Longer frames are a hiccup: a smaller picture wouldn't help. */
const HICCUP = 60;

const canvas = document.getElementById('stage');
const info = document.getElementById('info');

// Disable 4x MSAA on mobile/TV tile GPUs: native 1080p is sharp on a TV and
// avoids 4x color/depth bandwidth + tile resolve overhead on Mali-G52.
const renderer = new WebGLRenderer({
  canvas,
  alpha: false,
  antialias: false,
  powerPreference: 'high-performance',
  stencil: false,
});

renderer.toneMapping = NeutralToneMapping;

renderer.toneMappingExposure = 1.05;

const scene = new Scene();

// The same view as the Blender scene the forest was painted from
const camera = new PerspectiveCamera(21.24, 16 / 9, 0.5, 10);

camera.position.set(0.02, 1.56, 2.95);

camera.lookAt(0.02, 1.535, 0);

let height = 0;

function fit() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(HEIGHTS[height] / innerHeight);
  renderer.setSize(innerWidth, innerHeight, false);
}

addEventListener('resize', fit);

fit();

const textures = new TextureLoader();

const [narrator, forest, trees] = await Promise.all([
  Narrator.load('./narrator.glb'),
  textures.loadAsync('./forest.jpg'),
  textures.loadAsync('./trees.png'),
  // For the names on the cards: a canvas doesn't wait for its font
  document.fonts.load('40px "Bebas Neue"').catch(console.error),
]);

narrator.object.traverse((node) => {
  if (node.isSprite || node.material?.transparent) node.renderOrder = 100;
});

const backdrop = paintBackdrop(forest, trees);

scene.add(narrator.object, backdrop);

narrator.rehearse(renderer, scene, camera);

fit();

const voice = new Voice(narrator);
const votes = new VoteBoard(document.getElementById('votes'));

// ---- joining a game

/** @type {Room | null} */
let room = null;
let hideInfo;

/** A few words in the corner, for a moment or until the next ones. */
function tell(text, seconds) {
  clearTimeout(hideInfo);
  info.textContent = text;

  if (seconds)
    hideInfo = setTimeout(() => (info.textContent = ''), seconds * 1000);
}

const codeScreen = new CodeScreen(document.getElementById('code'), {
  async join(code) {
    try {
      if (!(await findRoom(code)))
        return `Aucune partie avec le code ${readable(code)}`;
    } catch (error) {
      console.error(error);

      return 'Le serveur ne répond pas. Vérifiez la connexion de la télé.';
    }

    voice.stop();
    codeScreen.close();
    tell('Connexion…');
    room = new Room(code, {
      say: (clip, roles, names) => voice.say(clip, roles, names),
      votes: (board) => votes.show(board),
      connection: (connected) =>
        connected ? tell('Le narrateur est prêt', 4) : tell('Reconnexion…'),
      close: (why) =>
        leave(
          why === 'gone'
            ? 'Cette partie est terminée'
            : 'Partie quittée : plus rien à raconter depuis une heure'
        ),
    });
  },
  async tryVoice() {
    codeScreen.close();
    tell('▲ ▼ décaler les lèvres · Retour pour arrêter');
    await voice.say(SAMPLE);

    if (!room) openCodeScreen();
  },
});

function openCodeScreen(message) {
  tell('');
  codeScreen.open(message);
}

function leave(message) {
  room?.leave();
  room = null;
  votes.show(null);
  voice.stop();
  narrator.settle();
  openCodeScreen(message);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    room?.pause();
    voice.stop();
  } else {
    room?.resume();
  }
});

// ---- remote control

let leavingUntil = 0;

/** The remote's Back, called by the app too. False: nothing left to go back from. */
window.goBack = () => {
  if (codeScreen.isOpen) return false;

  if (!room) {
    voice.stop();
  } else if (performance.now() < leavingUntil) {
    leave();
  } else {
    leavingUntil = performance.now() + 4000;
    tell('Encore Retour pour quitter la partie', 4);
  }

  return true;
};

addEventListener('keydown', (event) => {
  const later = { ArrowUp: 0.02, ArrowDown: -0.02 }[event.key];

  if (event.key === 'Escape') {
    window.goBack();
  } else if (codeScreen.isOpen) {
    codeScreen.key(event);
  } else if (later) {
    voice.shiftLips(later);
    tell(
      `Lèvres : ${voice.delay > 0 ? '+' : ''}${Math.round(voice.delay * 1000)} ms`,
      3
    );
    event.preventDefault();
  }
});

openCodeScreen();

// ---- every frame (unlocked 60 fps)

let last = performance.now();
let frames = 0;
let since = last;

/** Read by the tests, over the TV's remote debugging. */
const stats = (window.stats = { fps: 0, height: HEIGHTS[0], worst: 0 });
let worst = 0;
let hiccups = { count: 0, time: 0 };

/** How many times in a row it was too slow. */
let slow = 0;

/** For trying things out on the TV, over the same remote debugging. */
window.stage = {
  voice,
  scene,
  renderer,
  camera,
  narrator,
  votes,
  backdrop,
  setHeight: (i) => ((height = i), fit()),
  adapt: true,
};

renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.1, (now - last) / 1000);

  if (dt <= 0) return;
  const took = now - last;
  worst = Math.max(worst, took);

  if (took > HICCUP) {
    hiccups.count += 1;
    hiccups.time += took;
  }

  last = now;
  narrator.update(now / 1000, dt, voice.time(now / 1000), camera);
  votes.cover(narrator.isConjuring);
  backdrop.paint(renderer, camera);
  renderer.render(scene, camera);
  frames += 1;

  if (now - since < 2000) return;
  Object.assign(stats, {
    fps: Math.round((frames * 1000) / (now - since)),
    height: HEIGHTS[height],
    worst: Math.round(worst),
    triangles: renderer.info.render.triangles,
    calls: renderer.info.render.calls,
  });

  const steady =
    ((frames - hiccups.count) * 1000) / (now - since - hiccups.time);

  slow = steady < SMOOTH_FPS ? slow + 1 : 0;
  frames = 0;
  worst = 0;
  hiccups = { count: 0, time: 0 };
  since = now;

  // The first seconds are slow anywhere. After that, one slow moment isn't
  // worth a blurrier picture for the whole game
  if (
    window.stage.adapt &&
    now > 8000 &&
    slow >= 2 &&
    height < HEIGHTS.length - 1
  ) {
    height += 1;
    slow = 0;
    fit();
  }
});
