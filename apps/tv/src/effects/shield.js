import {
  AdditiveBlending,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  Mesh,
  ShaderMaterial,
  // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- three.js's own name
  Shape as Contour,
  SphereGeometry,
} from 'three';
import { clay } from './clay.js';
import { Effect, spring } from './effect.js';

const WARD = [0.25, 0.48, 1];

/** The shield of the role's badge, on its 256x256 grid. */
// prettier-ignore
const OUTLINE = [[13, 51], [74, 42], [122, 10], [173, 39], [230, 42], [217, 122], [187, 182], [133, 246], [72, 191], [38, 135]];

// prettier-ignore
const MOON = [[135, 68], [107, 95], [110, 124], [136, 143], [172, 134], [150, 165], [114, 170], [84, 147], [74, 111], [95, 80]];

// prettier-ignore
const STAR = [[150, 87], [156, 103], [174, 109], [157, 114], [151, 132], [145, 114], [128, 109], [145, 103]];
const SIZE = 0.175 / 256;

/** A plate cut in one of these outlines, its back at `z`. */
function plate(points, paint, { z, thick, grown = 1 }) {
  const contour = new Contour();

  points.forEach(([x, y], i) => {
    const at = [(x - 125) * SIZE * grown, (125 - y) * SIZE * grown];

    if (i === 0) contour.moveTo(...at);
    else contour.lineTo(...at);
  });

  const mesh = new Mesh(
    new ExtrudeGeometry(contour, {
      depth: thick,
      bevelSize: 0.0016,
      bevelThickness: 0.0022,
      bevelSegments: 1,
    }),
    paint
  );

  mesh.position.z = z;

  return mesh;
}

/** The light that whoever is behind the shield sleeps under. */
function wardMaterial() {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uShown: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vRound, vSeen, vSpot;
      void main() {
        vSpot = normalize(position);
        vRound = normalMatrix * normal;
        vec4 seen = modelViewMatrix * vec4(position, 1.0);
        vSeen = -seen.xyz;
        gl_Position = projectionMatrix * seen;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime, uShown;
      varying vec3 vRound, vSeen, vSpot;
      void main() {
        float edge = pow(1.0 - abs(dot(normalize(vRound), normalize(vSeen))), 2.6);
        // Rises from the bottom as it closes over them
        float closed = smoothstep(0.0, 0.25, uShown * 2.3 - 1.0 - vSpot.y);
        float wave = 0.75 + 0.25 * sin(vSpot.y * 16.0 - uTime * 2.6);
        vec3 color = vec3(0.1, 0.24, 0.8) * (0.006 + 0.6 * edge) * wave;
        gl_FragColor = vec4(color * closed * uShown, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * The guard's shield, with the moon and the star of his badge. At `ward` its
 * star lights up and a dome of light closes around it; `lower` puts both out.
 */
export class Shield extends Effect {
  constructor(cues) {
    super(cues, 160);
    this.shield = new Group();
    const silver = clay('#e8c795', { shine: 0.9 });
    const steel = clay('#262440', { shine: 0.12 });
    this.star = clay('#487aff', { shine: 0.3 });
    this.shield.add(
      plate(OUTLINE, silver, { z: -0.004, thick: 0.008 }),
      plate(OUTLINE, steel, { z: 0.002, thick: 0.007, grown: 0.86 }),
      plate(MOON, silver, { z: 0.009, thick: 0.003 }),
      plate(STAR, this.star, { z: 0.009, thick: 0.004 })
    );
    this.halo = this.glow('#ffffff', 0.4);
    this.halo.position.z = -0.06;
    this.shield.add(this.halo);
    this.ward = new Mesh(new SphereGeometry(0.128, 48, 32), wardMaterial());
    this.ward.renderOrder = 66;
    this.object.add(this.shield, this.ward);
  }

  animate(dt) {
    const { shield, ward, clock, shown } = this;
    shield.visible = shown > 0;
    ward.visible = false;

    if (!shield.visible) return;
    const grown = this.wanted ? spring(shown) : shown * shown;
    const lowered = this.ramp('lower', 0.9, dt);
    const lit = this.ramp('ward', 0.9, dt) * (1 - lowered);

    shield.position.copy(this.palm);
    shield.position.y += 0.125 - 0.02 * lowered + 0.004 * Math.sin(1.5 * clock);
    shield.position.z += 0.03;
    shield.rotation.set(
      -0.06 - 0.18 * lowered,
      0.32 * Math.sin(0.9 * clock),
      0.05 * Math.sin(1.2 * clock)
    );
    shield.scale.setScalar(Math.max(0.001, 1.05 * grown));

    const pulse = lit * (0.85 + 0.15 * Math.sin(2.6 * clock));
    this.star.uniforms.uGlow.value = 0.25 + 1.4 * pulse;
    this.halo.material.color.setRGB(...WARD).multiplyScalar(0.08 + 0.1 * pulse);

    ward.visible = lit > 0;
    ward.position.copy(shield.position);
    ward.scale.setScalar(Math.max(0.001, grown));
    ward.material.uniforms.uTime.value = clock;
    ward.material.uniforms.uShown.value = lit * shown;

    if (this.now('ward')) this.scatter(46, 0.24);

    if (this.now('away')) this.scatter(30, 0.14);

    for (let n = this.due('motes', 9 * lit * shown, dt); n > 0; n--) {
      this.mote(0.03, 1.3);
    }

    this.shine(
      0.05 * WARD[0] * pulse,
      0.05 * WARD[1] * pulse,
      0.12 * WARD[2] * pulse,
      shield.position
    );
  }

  scatter(count, fast) {
    for (let i = 0; i < count; i++) this.mote(fast, 0.6 + 0.6 * Math.random());
  }

  mote(fast, life) {
    const a = Math.random() * 2 * Math.PI;
    const speed = fast * (0.4 + 0.6 * Math.random());
    this.sparks.emit(this.shield.position, {
      speed: [Math.cos(a) * speed, Math.sin(a) * speed, 0.02],
      life,
      size: 0.007 + 0.007 * Math.random(),
      color: WARD,
      cover: 0.2,
      drag: 1.6,
      lift: 0.03,
      spread: 0.09,
    });
  }
}
