import {
  AdditiveBlending,
  Color,
  CylinderGeometry,
  Group,
  LatheGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  TorusGeometry,
  Vector2,
  Vector3,
} from 'three';
import { ease, once } from '../motion.js';
import { clay } from './clay.js';
import { Effect, spring } from './effect.js';
import { PREMULTIPLIED, drawing, mirrored, shadowMaterial } from './smoke.js';

const LIFE = [0.03, 0.8, 0.16];
const DEATH = [0.42, 0.04, 0.95];

/** Half the outline of a round flask, from its bottom to its lip. */
// prettier-ignore
const FLASK = [
  [0, -0.06], [0.03, -0.058], [0.05, -0.046], [0.063, -0.024], [0.066, 0], [0.062, 0.022],
  [0.05, 0.043], [0.032, 0.058], [0.021, 0.068], [0.019, 0.08], [0.019, 0.1], [0.026, 0.105], [0.026, 0.111],
];

const lathe = (points, k = 1) =>
  new LatheGeometry(
    points.map(([x, y]) => new Vector2(x * k, y * k)),
    40
  );

function liquidMaterial() {
  return new ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uTilt: { value: 0 },
      uGlow: { value: 0 },
      uColor: { value: new Color() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vSpot, vRound, vSeen;
      void main() {
        vSpot = position;
        vRound = normalMatrix * normal;
        vec4 seen = modelViewMatrix * vec4(position, 1.0);
        vSeen = -seen.xyz;
        gl_Position = projectionMatrix * seen;
      }
    `,
    side: 2,
    fragmentShader: /* glsl */ `
      uniform float uTime, uTilt, uGlow;
      uniform vec3 uColor;
      varying vec3 vSpot, vRound, vSeen;
      void main() {
        float level = 0.022 + uTilt * vSpot.x + 0.0018 * sin(vSpot.x * 90.0 + uTime * 5.0);
        if (vSpot.y > level) discard;
        vec3 V = normalize(vSeen);
        vec3 N = normalize(vRound);
        vec3 color;
        if (dot(N, V) < 0.0) {
          // The back of the glass, seen through the open top: the surface
          color = uColor * 0.8 + 0.05;
        } else {
          float facing = dot(N, V);
          float up = (vSpot.y + 0.06) / 0.09;
          color = uColor * (0.1 + 0.42 * facing * facing + 0.22 * up) * (0.7 + 0.45 * uGlow);
          // Bubbles
          for (int i = 0; i < 7; i++) {
            float k = float(i);
            float rise = fract(uTime * (0.22 + 0.05 * k) + k * 0.37);
            vec2 at = vec2(0.036 * sin(k * 2.4 + rise * 2.0), mix(-0.052, level, rise));
            float r = 0.0035 + 0.0022 * fract(k * 0.61);
            float d = length(vSpot.xy - at);
            color += (uColor * 0.8 + 0.1) * smoothstep(0.0012, 0.0, abs(d - r)) * step(0.0, vSpot.z);
          }
          color += (uColor + 0.1) * smoothstep(0.003, 0.0, level - vSpot.y) * 0.6;
        }
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function glassMaterial() {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { uColor: { value: new Color() } },
    vertexShader: /* glsl */ `
      varying vec3 vRound, vSeen;
      void main() {
        vRound = normalMatrix * normal;
        vec4 seen = modelViewMatrix * vec4(position, 1.0);
        vSeen = -seen.xyz;
        gl_Position = projectionMatrix * seen;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying vec3 vRound, vSeen;
      void main() {
        vec3 V = normalize(vSeen);
        vec3 N = normalize(vRound);
        float edge = pow(1.0 - abs(dot(N, V)), 2.2);
        vec3 color = mix(vec3(0.5, 0.75, 0.85), uColor, 0.35) * (0.05 + 0.6 * edge);
        color += pow(max(0.0, dot(N, normalize(normalize(vec3(0.55, 0.6, 0.7)) + V))), 90.0);
        color += 0.35 * pow(max(0.0, dot(N, normalize(normalize(vec3(-0.75, 0.2, 0.55)) + V))), 40.0);
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

/** Three slashes torn in the picture. */
function clawMaterial() {
  return new ShaderMaterial({
    ...PREMULTIPLIED,
    uniforms: { uDrawn: { value: 0 }, uFade: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec2 vSpot;
      void main() {
        vSpot = position.xy * 2.7;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uDrawn, uFade;
      varying vec2 vSpot;
      void main() {
        vec3 color = vec3(0.0);
        float cover = 0.0;
        for (int i = 0; i < 4; i++) {
          float k = float(i) - 1.5;
          float y = vSpot.y;
          float x = vSpot.x - 0.36 * k + 0.32 * y + 0.1 * y * y;
          float reach = 0.86 - 0.14 * abs(k);
          float along = clamp(1.0 - pow(abs(y) / reach, 2.0), 0.0, 1.0);
          float late = smoothstep(0.0, 0.12, uDrawn * 2.3 - 0.12 * float(i) - (0.5 - 0.5 * y / reach));
          float wide = 0.05 * along * late * (1.0 + 0.1 * sin(y * 23.0 + k * 5.0));
          float d = abs(x) - wide;
          float cut = smoothstep(0.012, -0.012, d) * step(0.001, wide);
          color += vec3(0.8, 0.02, 0.01) * exp(-14.0 * max(0.0, d)) * along * late * 0.75;
          color = mix(color, mix(vec3(0.035, 0.0, 0.0), vec3(1.0, 0.1, 0.03), smoothstep(-0.03, 0.0, d)), cut);
          cover = max(cover, cut);
        }
        gl_FragColor = vec4(color, cover) * uFade
          * smoothstep(1.35, 1.0, abs(vSpot.x)) * smoothstep(1.35, 1.0, abs(vSpot.y));
        #include <colorspace_fragment>
      }
    `,
  });
}

const drawGhost = once(() =>
  drawing(({ blot, both }) => {
    // prettier-ignore
    blot('#a00', 4, mirrored([
      [0, 0.42], [0.14, 0.38], [0.22, 0.26], [0.24, 0.1], [0.3, -0.02], [0.25, -0.04],
      [0.23, -0.2], [0.17, -0.32], [0.13, -0.24], [0.08, -0.38], [0.04, -0.27], [0, -0.44],
    ]));
    both('#000', 3, [
      [0.05, 0.2],
      [0.09, 0.23],
      [0.13, 0.19],
      [0.12, 0.12],
      [0.07, 0.11],
    ]);
    blot(
      '#000',
      3,
      mirrored([
        [0, 0.06],
        [0.035, 0.04],
        [0.03, -0.01],
        [0, -0.03],
      ])
    );
  })
);

const drawSkull = once(() =>
  drawing(({ blot, both }) => {
    // prettier-ignore
    blot('#c00', 5, mirrored([
      [0, 0.42], [0.18, 0.4], [0.32, 0.28], [0.36, 0.1], [0.31, -0.06], [0.2, -0.12],
      [0.19, -0.26], [0.12, -0.31], [0, -0.32],
    ]));
    both('#000', 4, [
      [0.05, 0.08],
      [0.1, 0.17],
      [0.22, 0.17],
      [0.26, 0.07],
      [0.19, -0.02],
      [0.08, 0],
    ]);
    blot(
      '#000',
      3,
      mirrored([
        [0, 0.02],
        [0.05, -0.08],
        [0, -0.06],
      ])
    );

    for (const x of [-0.12, -0.06, 0, 0.06, 0.12]) {
      // prettier-ignore
      blot('#000', 2, [[x - 0.009, -0.14], [x + 0.009, -0.14], [x + 0.009, -0.29], [x - 0.009, -0.29]]);
    }
  })
);

const spot = new Vector3();

/**
 * The witch's flask: of life at `heal`, of death at `poison`. `claws` tear
 * the picture and free the victim's `soul`, which `hope` holds back; a
 * `skull` rises from the poison.
 */
export class Potion extends Effect {
  static pace = [0.7, 0.4];

  constructor(cues) {
    super(cues, 260);
    this.color = new Color();
    this.flask = new Group();
    this.liquid = new Mesh(lathe(FLASK.slice(0, 9), 0.92), liquidMaterial());
    this.glass = new Mesh(lathe(FLASK), glassMaterial());
    this.glass.renderOrder = 66;
    this.cork = new Mesh(
      new CylinderGeometry(0.02, 0.016, 0.032, 14),
      clay('#8a6238')
    );

    const cord = new Mesh(
      new TorusGeometry(0.0215, 0.003, 8, 24),
      clay('#b98a3c', { shine: 0.8 })
    );

    cord.rotation.x = Math.PI / 2;
    cord.position.y = 0.078;
    this.halo = this.glow('#ffffff', 0.34);
    this.halo.position.z = -0.07;
    this.flask.add(this.liquid, this.glass, this.cork, cord, this.halo);

    const quad = new PlaneGeometry(512 / 330, 512 / 330);
    this.ghost = new Mesh(
      quad,
      shadowMaterial(drawGhost(), {
        body: [0.02, 0.05, 0.07],
        detail: [0.42, 0.66, 0.8],
        rim: [0.3, 0.6, 0.75],
        cover: 0.55,
        wild: 0.035,
      })
    );
    this.ghost.renderOrder = 72;
    this.skull = new Mesh(
      quad,
      shadowMaterial(drawSkull(), {
        body: [0.02, 0.004, 0.035],
        detail: [0.42, 0.13, 0.75],
        rim: [0.35, 0.1, 0.6],
        cover: 0.72,
        wild: 0.06,
      })
    );
    this.skull.renderOrder = 72;
    this.claws = new Mesh(new PlaneGeometry(1, 1), clawMaterial());
    this.claws.renderOrder = 80;
    this.claws.scale.setScalar(0.66);
    this.object.add(this.flask, this.ghost, this.skull, this.claws);
  }

  follow(wanted) {
    const cues = { ...wanted };
    super.follow(cues);

    // The other flask: this one comes out anew
    for (const kind of ['heal', 'poison']) {
      if (!(kind in cues) || kind === this.kind) continue;
      this.next = kind;
      cues.show ??= cues[kind];
    }
  }

  animate(dt) {
    const { flask, clock } = this;

    if (this.next && this.since(this.next) >= 0) {
      if (this.kind) this.puff(this.flask.position, LIFE);
      this.kind = this.next;
      this.next = null;
      this.shown = 0;
      this.done = {};
    }

    const deadly = this.kind === 'poison';
    const tone = deadly ? DEATH : LIFE;
    this.color.setRGB(...tone);
    const shown = this.next && !this.kind ? 0 : this.shown;
    flask.visible = shown > 0;
    const grown = this.wanted ? spring(shown) : shown;
    const hope = this.ramp('hope', 1, dt);
    const open = Math.max(hope, this.ramp('skull', 0.5, dt));

    flask.position.copy(this.palm);
    flask.position.y += 0.1 + 0.005 * Math.sin(1.7 * clock);
    flask.position.z += 0.03;

    const tilt =
      0.13 * Math.sin(1.9 * clock) +
      (deadly ? 0.05 : 0.1) * Math.sin(3.1 * clock);

    flask.rotation.z = tilt;
    flask.scale.setScalar(Math.max(0.001, 1.18 * grown));
    this.cork.position.set(
      0.105 * open,
      0.115 + 0.07 * Math.sin(2.4 * open) - 0.05 * open,
      0.02 * open
    );
    this.cork.rotation.z = -0.9 * open;

    const pulse = 0.7 + 0.2 * Math.sin(2.6 * clock) + 0.35 * open;
    const { uTime, uTilt, uGlow, uColor } = this.liquid.material.uniforms;
    uTime.value = clock;
    uTilt.value = -Math.tan(tilt) + 0.12 * Math.sin(5 * clock);
    uGlow.value = pulse;
    uColor.value.copy(this.color);
    this.glass.material.uniforms.uColor.value.copy(this.color);
    this.halo.material.color.copy(this.color).multiplyScalar(0.36 * pulse);

    spot.copy(flask.position);
    spot.y += 0.135;

    if (shown > 0.8) {
      for (let n = this.due('vapour', 9 + 26 * open, dt); n > 0; n--) {
        this.sparks.emit(spot, {
          speed: [
            0.05 * (Math.random() - 0.5) + 0.03 * Math.sin(2 * clock),
            0.07 + 0.06 * Math.random(),
            0,
          ],
          life: 1 + 0.8 * Math.random(),
          size: Math.random() < 0.6 ? 0.045 : 0.011,
          color: tone.map((c) => c * (deadly ? 0.45 : 0.4)),
          cover: 0.12,
          drag: 0.5,
          spread: 0.007,
        });
      }
    }

    if (this.now('away')) this.puff(flask.position, tone);
    this.animateClaws();
    this.animateGhost(dt, hope);
    this.animateSkull();

    const cast = pulse * shown;
    this.shine(
      0.09 * tone[0] * cast,
      0.09 * tone[1] * cast,
      0.09 * tone[2] * cast,
      flask.position
    );
    const torn = Math.exp(-5 * Math.max(0, this.since('claws')));

    if (this.since('claws') >= 0) this.light.r += 0.25 * torn;
  }

  animateClaws() {
    const { claws } = this;
    const since = this.since('claws');
    claws.visible = since > 0 && since < 1.5;

    if (!claws.visible) return;
    claws.position.copy(this.palm);
    claws.position.y += 0.2;
    claws.position.z += 0.22;
    claws.material.uniforms.uDrawn.value = ease(0, 0.34, since);
    claws.material.uniforms.uFade.value = 1 - ease(0.75, 1.5, since);
  }

  /** The victim, leaving slowly: the green vapour keeps it here for now. */
  animateGhost(dt, hope) {
    const { ghost, clock } = this;

    const here =
      this.ramp('soul', 1, dt) * this.shown * (this.kind === 'heal' ? 1 : 0);

    ghost.visible = here > 0;

    if (!ghost.visible) return;
    const leaving = ease(0, 2.6, this.since('soul')) * (1 - 0.55 * hope);
    ghost.position.copy(this.palm);
    ghost.position.x -= 0.165 + 0.012 * Math.sin(1.1 * clock);
    ghost.position.y += 0.13 + 0.13 * leaving + 0.008 * Math.sin(1.9 * clock);
    ghost.scale.setScalar(0.27);
    ghost.rotation.z = 0.09 * Math.sin(1.3 * clock);
    const { uShown, uTime, uRim, uDetail } = ghost.material.uniforms;
    // Fading in and out: nothing is decided yet
    uShown.value = here * (0.95 - 0.14 * leaving + 0.1 * Math.sin(2.3 * clock));
    uTime.value = clock;
    uRim.value.setRGB(0.3 - 0.2 * hope, 0.6 + 0.2 * hope, 0.75 - 0.4 * hope);
    uDetail.value.setRGB(
      0.42 - 0.2 * hope,
      0.66 + 0.08 * hope,
      0.8 - 0.32 * hope
    );

    if (hope < 0.3) return;

    for (let n = this.due('hope', 22, dt); n > 0; n--) {
      const a = 3 * clock + n;
      spot.copy(ghost.position);
      spot.x += 0.085 * Math.cos(a);
      spot.y += 0.06 * Math.sin(a * 0.7) - 0.01;
      this.sparks.emit(spot, {
        speed: [0, 0.03, 0],
        life: 0.9,
        size: 0.012,
        color: LIFE,
        cover: 0.2,
        spread: 0.008,
      });
    }
  }

  animateSkull() {
    const { skull, clock } = this;
    const since = this.since('skull');

    const here =
      this.kind === 'poison'
        ? ease(0, 1.1, since) * (1 - ease(2.1, 3.3, since))
        : 0;

    skull.visible = here > 0 && this.shown > 0;

    if (!skull.visible) return;
    skull.position.copy(this.palm);
    skull.position.y += 0.27 + 0.05 * ease(0, 3, since);
    skull.position.x += 0.01 * Math.sin(2 * clock);
    skull.scale.setScalar(0.17 + 0.07 * ease(0, 2.4, since));
    skull.material.uniforms.uShown.value = here * this.shown;
    skull.material.uniforms.uTime.value = clock;
  }

  puff(at, tone) {
    for (let i = 0; i < 60; i++) {
      const a = Math.random() * 2 * Math.PI;
      const fast = 0.06 + 0.3 * Math.random();
      const mist = i % 3 === 0;
      this.sparks.emit(at, {
        speed: [Math.cos(a) * fast, Math.sin(a) * fast, 0],
        life: 0.6 + 0.8 * Math.random(),
        size: mist ? 0.1 : 0.013,
        color: tone.map((c) => c * (mist ? 0.25 : 0.9)),
        cover: 0.15,
        drag: 2.4,
        spread: 0.03,
      });
    }
  }
}
