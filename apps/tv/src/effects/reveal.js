import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
} from 'three';
import { clamp, ease, once } from '../motion.js';
import { Bond } from './bond.js';
import { Effect, spring } from './effect.js';

const CREAM = [1, 0.74, 0.44];
const MOONLIGHT = new Color('#ffdfb2');

/**
 * The faces by `Role`, and the light each gives: first those of card-faces.jpg,
 * in its order, then those with a `file` of their own.
 */
const FACES = {
  WEREWOLF: '#ed4841',
  SEER: '#57c5ce',
  WITCH: '#a377eb',
  HUNTER: '#e99442',
  CUPID: '#f6bc53',
  VILLAGER: '#83be93',
  ELDER: { tint: '#adba49', file: './card-face-elder.jpg' },
  GUARD: { tint: '#487aff', file: './card-face-guard.jpg' },
  SCAPEGOAT: { tint: '#c3c24c', file: './card-face-scapegoat.jpg' },
  VILLAGE_IDIOT: { tint: '#bfd24a', file: './card-face-village-idiot.jpg' },
};

const tintOf = (role) => FACES[role].tint ?? FACES[role];

const art = once(() => {
  const loader = new TextureLoader();

  const load = (url) => {
    const texture = loader.load(url);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;

    return texture;
  };

  return {
    back: load('./card-back.jpg'),
    faces: load('./card-faces.jpg'),
    own: Object.fromEntries(
      Object.entries(FACES).flatMap(([role, { file }]) =>
        file ? [[role, load(file)]] : []
      )
    ),
  };
});

/** The corners of a card 1 wide and 1.5 high, cut like the artwork's. */
function corners(grow = 0) {
  const w = 0.496 + grow;
  const h = 0.746 + grow;
  const cut = 0.056 + grow * 0.4;

  return [
    [w, h - cut],
    [w - cut, h],
    [cut - w, h],
    [-w, h - cut],
    [-w, cut - h],
    [cut - w, -h],
    [w - cut, -h],
    [w, cut - h],
  ];
}

/** Fills what is between two outlines, corner by corner. */
function between(inner, outer) {
  const flat = [...inner, ...outer].flatMap(([x, y]) => [x, y, 0]);
  const count = inner.length;

  const faces = inner.flatMap((_, i) => {
    const next = (i + 1) % count;

    return [i, i + count, next + count, i, next + count, next];
  });

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(flat, 3));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();

  return geometry;
}

/** The strip of a face, below its role, that a name takes: x, y, w and h. */
const NAME = [0.08, 0.052, 0.84, 0.12];

/** Pixels of a name. As tall as it gets on a 1080p TV, or nearly. */
const NAME_SIZE = [740, 158];

/** A player's name as the artwork writes the roles, smaller if it is long. */
function nameplate(name, tint) {
  const canvas = document.createElement('canvas');
  const [width, height] = ([canvas.width, canvas.height] = NAME_SIZE);
  const context = canvas.getContext('2d');

  const write = (size) => {
    context.font = `${size}px 'Bebas Neue', system-ui, sans-serif`;
    context.letterSpacing = `${size * 0.05}px`;
  };

  write(124);
  const wide = context.measureText(name).width;
  write(124 * Math.min(1, (width - 12) / wide));
  context.fillStyle = tint;
  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
  const { actualBoundingBoxAscent: up } = context.measureText('H');
  context.fillText(name, width / 2, (height + up) / 2);

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.premultiplyAlpha = true;
  texture.anisotropy = 4;

  return texture;
}

/** Its back towards +Z, a face on the other side. */
function cardMaterial(role, name) {
  const face = Object.keys(FACES).indexOf(role);
  const { back, faces, own } = art();

  return new ShaderMaterial({
    side: DoubleSide,
    uniforms: {
      uBack: { value: back },
      uFaces: { value: own[role] ?? faces },
      uGrid: { value: own[role] ? [1, 1] : [3, 2] },
      uCell: { value: own[role] ? [0, 0] : [face % 3, face < 3 ? 1 : 0] },
      uName: { value: name ? nameplate(name, tintOf(role)) : null },
      uNamed: { value: name ? 1 : 0 },
      uPlate: { value: NAME },
      uGlow: { value: 0 },
      uTint: { value: new Color(tintOf(role)) },
      uSheen: { value: -1 },
      uLight: { value: 0 },
      uGone: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vRound, vSeen;
      void main() {
        vUv = position.xy / vec2(1.0, 1.5) + 0.5;
        vRound = normalMatrix * normal;
        vec4 seen = modelViewMatrix * vec4(position, 1.0);
        vSeen = seen.xyz;
        gl_Position = projectionMatrix * seen;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uBack, uFaces, uName;
      uniform vec2 uGrid, uCell;
      uniform vec4 uPlate;
      uniform vec3 uTint;
      uniform float uGlow, uSheen, uLight, uGone, uNamed;
      varying vec2 vUv;
      varying vec3 vRound, vSeen;

      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f *= f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
          mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }

      void main() {
        vec3 cream = vec3(1.0, 0.74, 0.44);
        float burn = 1.0;
        if (uGone > 0.0) {
          // From the middle outwards
          float n = 0.6 * noise(vUv * vec2(9.0, 13.0)) + 0.4 * noise(vUv * vec2(24.0, 36.0));
          burn = 0.55 * n + 0.6 * length((vUv - 0.5) * vec2(1.0, 1.4)) - uGone * 1.15 + 0.05;
          if (burn < 0.0) discard;
        }

        vec2 spot = vec2(1.0 - vUv.x, vUv.y);
        vec2 plate = (spot - uPlate.xy) / uPlate.zw;
        bool named = uNamed > 0.5 && plate == clamp(plate, 0.0, 1.0);
        vec3 color = gl_FrontFacing
          ? texture2D(uBack, vUv).rgb
          : texture2D(uFaces, (uCell + spot) / uGrid).rgb;
        // A name covers the ornament with the plain card beside it. Read
        // everywhere: a jump in what is read would draw a line around it
        vec3 bare = texture2D(uFaces, (uCell + vec2(uPlate.x, spot.y)) / uGrid).rgb;
        vec4 name = texture2D(uName, plate);
        if (named && !gl_FrontFacing) color = bare * (1.0 - name.a) + name.rgb;
        // The further round it is turned, and the further away, the darker
        float facing = abs(dot(normalize(vRound), normalize(vSeen)));
        color *= 0.45 + 0.6 * facing;
        color *= mix(vec3(1.0), vec3(0.6, 0.78, 0.85), smoothstep(3.0, 3.7, -vSeen.z));
        color *= 1.0 + 0.5 * uGlow;
        vec2 edge = min(vUv, 1.0 - vUv) * vec2(1.0, 1.5);
        color += uTint * uGlow * 0.7 * exp(-16.0 * min(edge.x, edge.y));
        float band = vUv.x * 0.7 + vUv.y * 0.5 - uSheen * 1.7 + 0.25;
        color += cream * 0.45 * exp(-90.0 * band * band);
        // As it turns, only light
        float middle = length((vUv - 0.5) * vec2(1.0, 1.4));
        color = mix(color, mix(vec3(1.0, 0.93, 0.78), vec3(1.0, 0.62, 0.26), smoothstep(0.1, 0.85, middle)), uLight);
        color += cream * 2.0 * smoothstep(0.09, 0.0, burn);
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

/** The four-pointed star that is all over the game's artwork. */
const star = once(() => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const context = canvas.getContext('2d');
  context.translate(48, 48);
  context.scale(3.6, 3.6);
  context.fillStyle = '#fff';
  const points = new Path2D('M0 -12 3 -3 10 0 3 3 0 12 -3 3 -10 0 -3 -3Z');
  // oxlint-disable-next-line unicorn/no-array-fill-with-reference-type -- a canvas, not an array
  context.fill(points);

  return new CanvasTexture(canvas);
});

/** A ring of light around the moon of a card's back. */
const moonRing = once(() => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(128, 128, 0, 128, 128, 128);

  for (const [at, light] of [
    [0, 0.05],
    [0.46, 0.1],
    [0.54, 0.8],
    [0.66, 0.34],
    [0.82, 0.1],
    [1, 0],
  ])
    gradient.addColorStop(at, `rgba(255,255,255,${light})`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, 256, 256);

  return new CanvasTexture(canvas);
});

function raysMaterial() {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uShown: { value: 0 },
      uTime: { value: 0 },
      uTint: { value: MOONLIGHT.clone() },
    },
    vertexShader: /* glsl */ `
      varying vec2 vSpot;
      void main() {
        vSpot = position.xy * 2.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uShown, uTime;
      uniform vec3 uTint;
      varying vec2 vSpot;
      void main() {
        float r = length(vSpot);
        float a = atan(vSpot.y, vSpot.x);
        float beams = 0.5 + 0.5 * sin(a * 9.0 + uTime * 0.5);
        beams *= 0.5 + 0.5 * sin(a * 14.0 - uTime * 0.8 + 1.7);
        beams += 0.35 * pow(0.5 + 0.5 * sin(a * 23.0 + uTime * 0.3), 4.0);
        float fall = smoothstep(1.0, 0.1, r) * exp(-1.6 * r);
        gl_FragColor = vec4(uTint * beams * fall * uShown, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

/** Metres, from the top to the bottom of a card: in his hand, and turned. */
const TALL = 0.3;
const TURNED = 1.045;

/** Where everybody waits for them to turn. */
const STAGE = new Vector3(0.02, 1.545, 1.25);
const STAGE_TALL = 0.45;

/** Metres of the picture that fit across, that close to the camera. */
const ACROSS = 1.07;

/** Seconds to turn over. The cue is when the first one is on edge. */
const TURN = 0.8;

/** Seconds between two cards turning. */
const APART = 0.5;

const at = new Vector3();
const light = new Color();

const mix = (a, b, k) => a + (b - a) * k;

/** Where card `i` of `count` waits on the stage, and how tall it is there. */
function place(i, count) {
  // Two of them stand on either side of his face
  const apart = count === 2 ? 0.74 : Math.min(0.36, ACROSS / count);

  return {
    x: STAGE.x + (i - (count - 1) / 2) * apart,
    tall: Math.min(STAGE_TALL, (ACROSS / count - 0.03) * 1.5),
  };
}

/**
 * Who the dead were. Their cards rise face down from his palm, come to the
 * front of the picture, turn over in a burst of light, one after the other, and
 * burn. A card alone first goes back over his
 * palm, for him to talk about.
 *
 * `cues` are moments of the clip, in seconds: `show`, `stage`, `turn`,
 * `aside` and `burn`. `turn` is that of the first card,
 * or a list with each one's, for the lines that tell them apart. `bond` ties
 * the two cards of `lovers`, whose heart goes `cold` or breaks at `broken`.
 * `roles` is whose cards they are: the clip's own, or those the game sent, with
 * the players' `names` in the same order.
 */
export class Reveal extends Effect {
  static held = false;

  constructor(cues) {
    super(cues, 420);

    const dead = (cues.roles ?? ['VILLAGER'])
      .map((role, i) => ({ role, name: cues.names?.[i] }))
      .filter(({ role }) => role in FACES);

    const outline = between(
      corners().map(() => [0, 0]),
      corners()
    );

    const ring = between(corners(), corners(0.012));

    const additive = {
      blending: AdditiveBlending,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    };

    this.cards = dead.map(({ role, name }, i) => {
      const mesh = new Mesh(outline, cardMaterial(role, name));
      mesh.frustumCulled = false;
      const halo = this.glow('#000000', 1);
      const slit = this.glow('#ffffff', 1);
      slit.material.depthTest = false;
      slit.renderOrder = 72;

      const moon = new Sprite(
        new SpriteMaterial({ map: moonRing(), ...additive })
      );

      moon.renderOrder = 70;

      const waves = [0, 0.16].map((late) => {
        const wave = new Mesh(
          ring,
          new MeshBasicMaterial({ ...additive, side: DoubleSide })
        );

        wave.renderOrder = 73;

        return { wave, late };
      });

      this.object.add(mesh, halo, slit, moon, ...waves.map(({ wave }) => wave));

      return {
        mesh,
        halo,
        slit,
        moon,
        waves,
        tint: new Color(tintOf(role)),
        side: i - (dead.length - 1) / 2,
        ...place(i, dead.length),
      };
    });

    const [first, ...others] = [cues.turn ?? Infinity].flat();

    /** When each card turns. */
    this.turns = dead.map(
      (_, i) => [first, ...others][i] ?? (others.at(-1) ?? first) + i * APART
    );

    const lovers = cues.lovers?.map((i) => this.cards[i]);

    if (lovers?.every(Boolean)) {
      const [from, to] = lovers.map(({ x, tall }, i) => {
        const edge = STAGE.clone().setX(x + (i ? -1 : 1) * (tall / 3 - 0.012));

        return edge.setZ(STAGE.z + 0.02);
      });

      this.bond = new Bond(from, to);
      this.object.add(this.bond.object);
    }

    this.rays = new Mesh(new PlaneGeometry(1, 1), raysMaterial());
    this.rays.renderOrder = 71;
    this.flare = this.glow('#ffffff', 1);
    this.flare.renderOrder = 72;

    this.stars = Array.from({ length: 26 }, (_, i) => {
      const sprite = new Sprite(
        new SpriteMaterial({ map: star(), ...additive })
      );

      sprite.renderOrder = 74;
      this.object.add(sprite);

      return {
        sprite,
        angle: i * 2.39996 + 0.4,
        far: 0.34 + 0.4 * ((i * 0.618) % 1),
        size: 0.022 + 0.036 * ((i * 0.37) % 1),
        late: 0.1 * ((i * 0.71) % 1),
      };
    });

    this.object.add(this.rays, this.flare);
  }

  animate(dt) {
    const mood = {
      come: ease(0, 1.2, this.since('stage')),
      aside: ease(0, 0.9, this.since('aside')),
      burn: ease(0, 1.3, this.since('burn')),
      arrive: 1 - ease(0, 0.9, this.since('show')),
    };

    for (const [i, card] of this.cards.entries()) this.move(card, i, mood, dt);

    this.lighten(mood);
    this.bond?.update({
      tied: this.since('bond'),
      cold: this.since('cold'),
      broken: this.since('broken'),
      burn: mood.burn,
      clock: this.clock,
    });

    if (this.since('show') < 0.6 && this.due('rise', 90, dt) > 0) {
      this.burst(this.palm, CREAM, 2, 0.16);
    }
  }

  move(card, i, mood, dt) {
    const { clock, shown } = this;
    const { come, aside, burn, arrive } = mood;
    const { mesh, halo, moon, tint, side } = card;
    const { uniforms } = mesh.material;
    const after = this.t - this.turns[i];

    // ---- where it is
    at.copy(this.palm);
    at.x += 0.075 * side;
    at.y += 0.24 + 0.008 * Math.sin(1.5 * clock) - 0.012 * side * side;
    at.z += 0.08 + 0.004 * i;
    const front = come * (1 - aside);
    at.x = mix(at.x, card.x, front);
    at.y = mix(at.y, STAGE.y, front);
    at.z = mix(at.z, STAGE.z, front);
    at.y += 0.06 * Math.sin(Math.PI * come) * (1 - aside);
    // Afterwards higher over his palm: it is larger
    at.y += 0.07 * aside + 0.03 * burn;
    mesh.position.copy(at);

    // ---- how it is turned: slow, then all at once
    const k = clamp(after / TURN + 0.5, 0, 1);
    const spin = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
    const idle = 1 - front;
    // Never round to its face before the turn
    mesh.rotation.set(
      0,
      0.13 * Math.sin(1.3 * clock) * idle + Math.PI * (spin - 0.45 * arrive),
      (0.03 * Math.sin(1.1 * clock) - 0.17 * side * (1 - aside)) * idle
    );

    const pop = TURNED * (1 + 0.12 * pulseAfter(after, 0.12, 0.5));

    const tall =
      mix(TALL, card.tall, come) *
      mix(1, pop, spin) *
      (this.wanted ? Math.max(0.001, spring(shown)) : 1);

    mesh.scale.setScalar(tall / 1.5);

    // ---- its light
    uniforms.uGlow.value = mix(
      0.3,
      0.55 + 0.6 * Math.exp(-2.2 * Math.max(0, after)),
      spin
    );

    uniforms.uTint.value.copy(MOONLIGHT).lerp(tint, spin);
    uniforms.uSheen.value = after > 0.45 ? (after - 0.45) / 0.9 : -1;
    // Light hides its face until it is nearly turned
    uniforms.uLight.value = after < 0 ? 0 : 1 - ease(0.06, 0.34, after);
    uniforms.uGone.value = burn;
    mesh.visible = shown > 0 && burn < 1;

    halo.visible = mesh.visible;
    halo.position.copy(at).setZ(at.z - 0.03);
    halo.scale.set(tall * 1.7, tall * 2.1, 1);
    halo.material.color
      .copy(MOONLIGHT)
      .multiplyScalar(0.15)
      .lerp(light.copy(tint).multiplyScalar(0.6), spin)
      .multiplyScalar((1 - burn) * shown);

    // The moon of its back
    const facing = Math.max(0, Math.cos(Math.PI * spin));
    moon.visible = mesh.visible && arrive === 0 && facing > 0;
    moon.position.copy(at);
    moon.position.y += (0.13 * tall) / 1.5;
    moon.position.z += 0.01;
    moon.scale.set(1.24 * facing, 1.24, 1).multiplyScalar(tall / 1.5);
    moon.material.color.copy(MOONLIGHT).multiplyScalar(0.25 * come);

    // On edge, all there is to see is a line of light
    const line = Math.exp(-((after / 0.09) ** 2));
    card.slit.visible = line > 0.01;
    card.slit.position.copy(at);
    card.slit.scale.set(0.07 + 0.1 * line, 2.1 * card.tall, 1);
    card.slit.material.color.setRGB(1, 0.9, 0.75).multiplyScalar(1.5 * line);

    this.ripple(card, after);
    this.scatter(card, i, after, burn, dt);
  }

  /** The light all of them share. */
  lighten({ burn }) {
    // The last one to turn gives its color
    const turned = Math.max(0, this.turns.filter((t) => t < this.t).length - 1);
    const card = this.cards[turned];

    if (!card) return;
    const { tint } = card;
    const after = this.t - this.turns[turned];
    const colored = after > 0 ? 1 : 0;
    const burst = colored * Math.exp(-2.2 * after);
    const stay = colored * (1 - ease(0.2, 1.6, after));
    const { uniforms } = this.rays.material;
    this.rays.visible = this.flare.visible = stay > 0;
    this.rays.position.copy(STAGE).setZ(STAGE.z - 0.25);
    this.rays.scale.setScalar(1.1 + 0.9 * ease(0, 0.6, after));
    uniforms.uTime.value = this.clock;
    uniforms.uTint.value.copy(MOONLIGHT).lerp(tint, 0.75 * colored);
    uniforms.uShown.value = 1.05 * stay;
    this.flare.position.set(
      mix(STAGE.x, card.x, colored),
      STAGE.y,
      STAGE.z - 0.26
    );
    this.flare.scale.setScalar(0.7 + 1.5 * ease(0, 0.35, after));
    this.flare.material.color
      .copy(MOONLIGHT)
      .lerp(tint, 0.7 * colored)
      .multiplyScalar(0.6 * burst);

    this.twinkle(after, tint);

    const cast = (0.25 + burst) * (1 - burn);
    this.shine(
      mix(0.1, tint.r * cast, colored),
      mix(0.075, tint.g * cast, colored),
      mix(0.05, tint.b * cast, colored),
      this.cards.length > 1 ? STAGE : card.mesh.position
    );
  }

  /** Its outline spreads when it turns. */
  ripple({ waves, x, tall, tint }, after) {
    for (const { wave, late } of waves) {
      const life = (after - late) / 1.1;
      wave.visible = life > 0 && life < 1;

      if (!wave.visible) continue;
      const out = 1 - (1 - life) ** 3;
      wave.position.copy(STAGE).setX(x);
      wave.scale
        .set(mix(0.1, 2, out), mix(1, 1.7, out), 1)
        .multiplyScalar(tall / 1.5);
      wave.material.color
        .copy(MOONLIGHT)
        .lerp(tint, 0.6)
        .multiplyScalar(0.9 * (1 - life));
    }
  }

  twinkle(after, tint) {
    for (const { sprite, angle, far, size, late } of this.stars) {
      const life = (after - late) / 1.5;
      sprite.visible = life > 0 && life < 1;

      if (!sprite.visible) continue;
      const out = 1 - (1 - life) ** 3;
      sprite.position.set(
        STAGE.x + Math.cos(angle) * far * out,
        STAGE.y + Math.sin(angle) * far * 0.62 * out - 0.05 * life * life,
        STAGE.z + 0.05
      );
      sprite.material.rotation = angle + 1.6 * out;
      sprite.scale.setScalar(size * (1 - life) ** 0.6);
      sprite.material.color.copy(MOONLIGHT).lerp(tint, 0.35);
    }
  }

  /** Its sparks: when it turns, while it is there, and as it burns. */
  scatter({ tint }, i, after, burn, dt) {
    const color = [tint.r, tint.g, tint.b];
    const share = 1 / this.cards.length;

    if (this.at(this.turns[i])) {
      this.burst(at, color, Math.round(40 + 80 * share), 0.75, 0.014);
      this.burst(at, CREAM, Math.round(50 * share), 0.6, 0.012);
    }

    if (burn > 0 && burn < 0.9) {
      const count = this.due(`embers${i}`, 60 + 100 * share, dt);

      for (let n = 0; n < count; n++) {
        this.sparks.emit(at, {
          speed: [0.05, 0.16 + 0.12 * Math.random(), 0.04],
          life: 0.8 + 0.9 * Math.random(),
          size: 0.011,
          color: n % 2 ? CREAM : color,
          spread: 0.05 + 0.16 * burn,
          lift: 0.08,
        });
      }
    } else if (after > 0.4 && burn === 0) {
      if (this.due(`aura${i}`, 13, dt) > 0) {
        this.sparks.emit(at, {
          speed: [0, 0.07, 0.02],
          life: 1.2,
          size: 0.01,
          color,
          spread: 0.2,
          lift: 0.04,
        });
      }
    }
  }

  burst(where, color, count, fast, size = 0.012) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * 2 * Math.PI;
      const speed = fast * (0.3 + 0.7 * Math.random());
      this.sparks.emit(where, {
        speed: [
          Math.cos(a) * speed,
          Math.sin(a) * speed,
          0.25 * (Math.random() - 0.3) * fast,
        ],
        life: 0.6 + 1.1 * Math.random(),
        size: size * (0.6 + 0.8 * Math.random()),
        color,
        drag: 2.2,
        lift: -0.05,
        spread: 0.03,
      });
    }
  }
}

/** Up in `rise` seconds after something, and down again in `fall`. */
function pulseAfter(since, rise, fall) {
  return Math.min(ease(0, rise, since), 1 - ease(rise, rise + fall, since));
}
