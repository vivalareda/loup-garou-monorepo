import {
  AdditiveBlending,
  Color,
  DoubleSide,
  Group,
  Mesh,
  QuadraticBezierCurve3,
  ShaderMaterial,
  TubeGeometry,
  Vector3,
} from 'three';
import { ease } from '../motion.js';
import { heartGeometry } from './lovers.js';

const WARM = new Color('#ff4f6d');
const COLD = new Color('#7fb4d6');

/** One half of the heart, on either side of the crack down its middle. */
function halfMaterial(side) {
  return new ShaderMaterial({
    side: DoubleSide,
    transparent: true,
    uniforms: {
      uSide: { value: side },
      uTint: { value: WARM.clone() },
      uGlow: { value: 0 },
      uShown: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vSpot, vRound;
      void main() {
        vSpot = position;
        vRound = normalMatrix * normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uSide, uGlow, uShown;
      uniform vec3 uTint;
      varying vec3 vSpot, vRound;
      void main() {
        float crack = 0.09 * (abs(fract(vSpot.y * 4.0) - 0.5) * 2.0 - 0.5);
        if (uSide * (vSpot.x - crack) < 0.0) discard;
        vec3 n = normalize(vRound);
        float lit = 0.45 + 0.55 * max(0.0, dot(n, normalize(vec3(-0.4, 0.7, 0.6))));
        float shine = pow(max(0.0, dot(n, normalize(vec3(-0.35, 0.5, 0.8)))), 24.0);
        gl_FragColor = vec4(uTint * (lit + uGlow) + 0.5 * shine, uShown);
        #include <colorspace_fragment>
      }
    `,
  });
}

function threadMaterial() {
  return new ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uDrawn: { value: 0 },
      uCut: { value: 0 },
      uTint: { value: WARM.clone() },
      uShown: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying float vAlong;
      void main() {
        vAlong = uv.x;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uDrawn, uCut, uShown;
      uniform vec3 uTint;
      varying float vAlong;
      void main() {
        if (vAlong > uDrawn || abs(vAlong - 0.5) < 0.5 * uCut) discard;
        float tip = uDrawn < 1.0 ? exp(-30.0 * (uDrawn - vAlong)) : 0.0;
        gl_FragColor = vec4((uTint + tip) * uShown, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * What ties the cards of two lovers: a thread that runs from one to the other,
 * and the heart they share in the middle of it. It goes cold when both are
 * dead, or breaks.
 */
export class Bond {
  /** `from` and `to`: the edges of their cards. */
  constructor(from, to) {
    const wide = to.x - from.x;
    const middle = from.clone().lerp(to, 0.5);
    // Below his face if it is between them
    const low = middle.clone();
    low.y -= wide * 0.75;
    this.middle = middle.clone().lerp(low, 0.5);
    this.middle.z += 0.03;
    this.size = wide > 0.2 ? 0.15 : 0.1;

    this.thread = new Mesh(
      new TubeGeometry(new QuadraticBezierCurve3(from, low, to), 48, 0.0028, 6),
      threadMaterial()
    );

    this.thread.renderOrder = 75;
    const heart = heartGeometry();

    this.halves = [-1, 1].map((side) => {
      const mesh = new Mesh(heart, halfMaterial(side));
      mesh.renderOrder = 76;

      return { mesh, side };
    });

    this.object = new Group();
    this.object.add(this.thread, ...this.halves.map(({ mesh }) => mesh));
  }

  /** Seconds since each moment, `burn` from 0 to 1, and the time that passes. */
  update({ tied, cold, broken, burn, clock }) {
    const shown = 1 - burn;
    this.object.visible = tied > 0 && shown > 0;

    if (!this.object.visible) return;
    const chill = ease(0, 1.4, cold);
    const { uniforms: thread } = this.thread.material;
    thread.uDrawn.value = ease(0, 1, tied);
    thread.uCut.value = ease(0, 0.7, broken);
    thread.uTint.value.copy(WARM).lerp(COLD, chill);
    thread.uShown.value = 0.85 * shown * (1 - ease(0.3, 1.6, broken));

    const beat = (clock % 0.92) / 0.92;
    const alive = (1 - chill) * (broken > 0 ? 0 : 1);
    const throb = alive * Math.exp(-7 * beat);
    const born = ease(0.4, 0.95, tied);
    const fall = Math.max(0, broken - 0.35);
    const apart = ease(0, 0.2, broken);

    for (const { mesh, side } of this.halves) {
      mesh.position
        .copy(this.middle)
        .add(
          new Vector3(
            side * (0.008 * apart + 0.05 * fall),
            -0.16 * fall * fall,
            0
          )
        );
      mesh.rotation.set(0, 0, -side * (0.12 * apart + 0.6 * fall));
      mesh.scale.setScalar(
        Math.max(0.001, this.size * born * (1 + 0.14 * throb))
      );
      const { uniforms } = mesh.material;
      uniforms.uTint.value.copy(WARM).lerp(COLD, chill);
      uniforms.uGlow.value = 0.1 + 0.5 * throb;
      uniforms.uShown.value = shown * (1 - ease(0.5, 1.5, broken));
    }
  }
}
