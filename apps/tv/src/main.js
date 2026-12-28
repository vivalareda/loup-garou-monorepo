import {
  BufferAttribute,
  BufferGeometry,
  LinearFilter,
  Mesh,
  NeutralToneMapping,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  TextureLoader,
  WebGLRenderer,
} from 'three';
import { CodeScreen, readable } from './code-screen.js';
import { Narrator } from './narrator.js';
import { Room, findRoom } from './room.js';
import { Voice, readJson } from './voice.js';

/** Played by "Tester la voix": the clip he has the most to do in. */
const SAMPLE = 'night/village-falls-asleep';

/** Picture heights to try, best first, until the TV holds smooth 60 fps. */
const HEIGHTS = [1080, 960, 840, 720];
const SMOOTH_FPS = 55;

const canvas = document.getElementById('stage');
const info = document.getElementById('info');
const badge = document.getElementById('badge');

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

/**
 * Full-screen forest backdrop drawn at z = 1.0 AFTER the opaque narrator so
 * Early-Z rejects the ~40% of screen pixels hidden behind him.
 */
function makeBackdrop(texture) {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)
  );

  const material = new ShaderMaterial({
    uniforms: { uMap: { value: texture } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = position.xy * 0.5 + 0.5;
        gl_Position = vec4(position.xy, 0.99999, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying vec2 vUv;
      void main() {
        gl_FragColor = texture2D(uMap, vUv);
      }
    `,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
  });

  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 50;

  return mesh;
}

const [narrator, forest, nightfall] = await Promise.all([
  Narrator.load('./narrator.glb'),
  new TextureLoader().loadAsync('./forest.jpg'),
  readJson('./acting/night/village-falls-asleep.json'),
]);

// forest.jpg is already sRGB and tone-mapped by Cycles; draw directly to the sRGB framebuffer
forest.generateMipmaps = false;

forest.minFilter = LinearFilter;

forest.magFilter = LinearFilter;

narrator.object.traverse((node) => {
  if (node.isSprite || node.material?.transparent) node.renderOrder = 100;
});

scene.add(narrator.object, makeBackdrop(forest));

const voice = new Voice(narrator, { [SAMPLE]: nightfall });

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
    badge.textContent = `Partie ${readable(code)}`;
    tell('Connexion…');
    room = new Room(code, {
      say: (clip) => voice.say(clip),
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
  badge.textContent = '';
  tell('');
  codeScreen.open(message);
}

function leave(message) {
  room?.leave();
  room = null;
  voice.stop();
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

/** For trying things out on the TV, over the same remote debugging. */
window.stage = {
  voice,
  scene,
  renderer,
  camera,
  narrator,
  setHeight: (i) => ((height = i), fit()),
  adapt: true,
};

renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.1, (now - last) / 1000);

  if (dt <= 0) return;
  worst = Math.max(worst, now - last);
  last = now;
  narrator.update(now / 1000, dt, voice.time(now / 1000), camera);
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
  frames = 0;
  worst = 0;
  since = now;

  // The first seconds are slow anywhere: shaders are still being built
  if (
    window.stage.adapt &&
    now > 8000 &&
    stats.fps < SMOOTH_FPS &&
    height < HEIGHTS.length - 1
  ) {
    height += 1;
    fit();
  }
});
