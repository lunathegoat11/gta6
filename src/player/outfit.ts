import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, SphereGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Look } from '../people/looks';
import { BONES, type BoneName } from './skeleton';

/*
 * A clothed person modelled around the skeleton's T-pose, in metres. Everything is one shape with one
 * material, so a whole person costs a single draw call. Clothes bend at the joints because the points
 * near a joint follow the bones on both sides of it.
 */

type Weights = Partial<Record<BoneName, number>>;
type Follow = (x: number, y: number, z: number) => Weights;

const ease = (v: number, from: number, to: number) => {
  const t = Math.max(0, Math.min(1, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** Gives a shape its color and tells each point which bones to follow. */
function dress(g: BufferGeometry, color: number, follow: Follow): BufferGeometry {
  const out = g;
  out.deleteAttribute('uv');
  const p = out.getAttribute('position');
  const c = new Color(color);
  const colors = new Float32Array(p.count * 3);
  const index = new Uint16Array(p.count * 4);
  const weight = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    colors.set([c.r, c.g, c.b], i * 3);
    const pairs = Object.entries(follow(p.getX(i), p.getY(i), p.getZ(i))).filter(([, w]) => w > 0).slice(0, 4);
    const total = pairs.reduce((sum, [, w]) => sum + w, 0);
    pairs.forEach(([bone, w], k) => {
      index[i * 4 + k] = BONES.indexOf(bone as BoneName);
      weight[i * 4 + k] = w / total;
    });
  }
  out.setAttribute('color', new BufferAttribute(colors, 3));
  out.setAttribute('skinIndex', new BufferAttribute(index, 4));
  out.setAttribute('skinWeight', new BufferAttribute(weight, 4));
  return out;
}

interface Ring { at: [number, number, number]; /** Half its size in the two directions across the tube. */ a: number; b: number }

/** A tube through a row of rings, closed at both ends. along is the axis it runs on. */
function tube(rings: Ring[], along: 'x' | 'y', sides = 16): BufferGeometry {
  const points: number[] = [];
  const faces: number[] = [];
  for (const { at: [x, y, z], a, b } of rings) {
    for (let i = 0; i < sides; i++) {
      const angle = (i / sides) * Math.PI * 2;
      const [u, v] = [Math.cos(angle) * a, Math.sin(angle) * b];
      points.push(...(along === 'y' ? [x + u, y, z + v] : [x, y + v, z + u]));
    }
  }
  const first = rings[0]!.at;
  const last = rings[rings.length - 1]!.at;
  const axis = along === 'y' ? 1 : 0;
  // Which way round the triangles go depends on the axis and on the direction the rings are listed in.
  const flip = (last[axis]! > first[axis]!) === (along === 'y');
  const face = (p: number, q: number, r: number) => (flip ? faces.push(p, r, q) : faces.push(p, q, r));
  for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < sides; i++) {
    const [p, q] = [r * sides + i, r * sides + ((i + 1) % sides)];
    face(p, q, p + sides);
    face(q, q + sides, p + sides);
  }
  const caps = points.length / 3;
  points.push(...first, ...last);
  const top = (rings.length - 1) * sides;
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    face(caps, j, i);
    face(caps + 1, top + i, top + j);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  g.setIndex(faces);
  g.computeVertexNormals();
  return g;
}

const ball = (x: number, y: number, z: number, w: number, h: number, d: number, wide = 14, tall = 10) =>
  new SphereGeometry(1, wide, tall).scale(w, h, d).translate(x, y, z);

function darker(color: number, share: number): number {
  const c = (shift: number) => Math.round(((color >> shift) & 255) * share) << shift;
  return c(16) | c(8) | c(0);
}

const only = (bone: BoneName): Follow => () => ({ [bone]: 1 });

/** Up the back, from the hips to the chest. */
const torso: Follow = (_x, y) => {
  const [a, b, c] = [ease(y, 0.98, 1.12), ease(y, 1.1, 1.24), ease(y, 1.2, 1.34)];
  return { Hips: 1 - a, Spine: a * (1 - b), Spine1: b * (1 - c), Spine2: c };
};

function head({ skin, hair, hat, long, uniform, swat }: Look): BufferGeometry[] {
  // Modelled with the chin at 1.55 m, then made a little larger and set on the neck.
  const on = (g: BufferGeometry, color: number) => dress(g.translate(0, -1.6, 0).scale(1.09, 1.07, 1.07).translate(0, 1.624, -0.008), color, only('Head'));
  const cap = () => new SphereGeometry(1, 16, 7, 0, Math.PI * 2, 0, Math.PI * 0.5);
  const parts = [
    dress(tube([[1.44, 0.07], [1.5, 0.063], [1.55, 0.06], [1.62, 0.058]].map(([y, r]) => ({ at: [0, y!, -0.022], a: r!, b: r! })), 'y', 12), skin,
      (_x, y) => ({ Neck: 1 - ease(y, 1.54, 1.62), Head: ease(y, 1.54, 1.62) })),
    on(ball(0, 1.655, 0.005, 0.083, 0.112, 0.1, 16, 12), skin),
    on(ball(0, 1.6, 0.03, 0.06, 0.06, 0.067, 12, 8), skin), // jaw
    on(ball(0, 1.638, 0.104, 0.014, 0.022, 0.02, 8, 6), darker(skin, 0.88)), // nose
    on(ball(0, 1.594, 0.09, 0.024, 0.006, 0.008, 8, 6), darker(skin, 0.62)), // mouth
  ];
  for (const s of [-1, 1]) parts.push(
    on(ball(s * 0.083, 1.65, 0, 0.012, 0.028, 0.018), darker(skin, 0.92)),
    on(ball(s * 0.034, 1.664, 0.0905, 0.0145, 0.0085, 0.008), 0xe9e4da),
    on(ball(s * 0.034, 1.664, 0.0965, 0.0065, 0.0075, 0.005), 0x17120f),
    on(ball(s * 0.035, 1.688, 0.093, 0.02, 0.005, 0.007), darker(hair, 0.7)),
  );
  if (hat) parts.push(
    on(cap().scale(0.098, 0.1, 0.112).translate(0, 1.692, 0), hair),
    on(tube([[1.672, 0.095], [1.676, 0.103], [1.705, 0.103], [1.712, 0.095]].map(([y, r]) => ({ at: [0, y!, 0], a: r!, b: r! * 1.13 })), 'y', 18), darker(hair, 0.82)),
  );
  else parts.push(
    on(cap().scale(0.092, 0.092, 0.108).rotateX(-0.28).translate(0, 1.685, -0.008), hair),
    on(ball(0, 1.65, -0.045, 0.086, 0.085, 0.068), hair),
  );
  if (uniform) parts.push(
    on(tube([[1.7, 0.094], [1.735, 0.1], [1.748, 0.128], [1.775, 0.134], [1.79, 0.11], [1.795, 0.04]].map(([y, r]) => ({ at: [0, y!, 0], a: r!, b: r! * 1.08 })), 'y', 18), 0x0d1424),
    on(tube([[1.7, 0.101], [1.728, 0.104]].map(([y, r]) => ({ at: [0, y!, 0], a: r!, b: r! * 1.08 })), 'y', 18), 0x050608),
    on(ball(0, 1.703, 0.105, 0.075, 0.008, 0.055, 12, 6), 0x050608), // peak
    on(ball(0, 1.758, 0.138, 0.018, 0.022, 0.008, 8, 6), 0xd8b64a),
  );
  if (swat) parts.push(
    on(cap().scale(0.118, 0.125, 0.134).translate(0, 1.678, -0.004), 0x0e1012),
    on(tube([[1.655, 0.116], [1.69, 0.121], [1.7, 0.119]].map(([y, r]) => ({ at: [0, y!, -0.004], a: r!, b: r! * 1.12 })), 'y', 18), 0x0a0b0d),
    on(ball(0, 1.668, 0.088, 0.072, 0.026, 0.034, 14, 8), 0x1b2a33), // goggles
    on(ball(0, 1.602, 0.042, 0.068, 0.056, 0.066, 14, 8), 0x0c0d0f), // mask
  );
  if (long) parts.push(on(ball(0, 1.585, -0.062, 0.088, 0.135, 0.05), hair));
  return parts;
}

function arm(side: 1 | -1, { coat, skin }: Look): BufferGeometry[] {
  const s = side === 1 ? 'Left' : 'Right';
  const follow: Follow = (x) => {
    const out = x * side;
    const [a, b, c] = [ease(out, 0.1, 0.19), ease(out, 0.385, 0.475), ease(out, 0.68, 0.73)];
    return { [`${s}Shoulder`]: 1 - a, [`${s}Arm`]: a * (1 - b), [`${s}ForeArm`]: b * (1 - c), [`${s}Hand`]: c } as Weights;
  };
  const y = 1.441;
  const z = -0.05;
  const sleeve = ([[0.07, 0.05], [0.1, 0.072], [0.16, 0.074], [0.22, 0.064], [0.32, 0.056], [0.385, 0.054], [0.43, 0.054], [0.475, 0.052],
    [0.56, 0.048], [0.66, 0.044], [0.695, 0.045], [0.7, 0.032]] as const).map(([x, r]): Ring => ({ at: [x * side, y - (x < 0.12 ? 0.012 : 0), z], a: r, b: r }));
  const at = (g: BufferGeometry, color: number) => dress(g, color, follow);
  return [
    at(tube(sleeve, 'x', 14), coat),
    at(ball(0.755 * side, y - 0.002, z, 0.058, 0.02, 0.041, 10, 7), skin),
    at(ball(0.808 * side, y - 0.006, z, 0.058, 0.015, 0.036, 10, 7), skin),
    at(ball(0.76 * side, y - 0.012, z + 0.045, 0.036, 0.013, 0.014, 8, 6), skin), // thumb
  ];
}

function leg(side: 1 | -1, { pants, shoes }: Look): BufferGeometry[] {
  const s = side === 1 ? 'Left' : 'Right';
  const x = 0.084 * side;
  const thigh: Follow = (_x, y) => {
    const [a, b] = [ease(y, 0.88, 1), ease(y, 0.475, 0.585)];
    return { Hips: a, [`${s}UpLeg`]: (1 - a) * b, [`${s}Leg`]: (1 - a) * (1 - b) } as Weights;
  };
  const foot: Follow = (_x, _y, z) => ({ [`${s}Foot`]: 1 - ease(z, 0.05, 0.1), [`${s}ToeBase`]: ease(z, 0.05, 0.1) }) as Weights;
  const rings = ([[0.97, 0.082, 0.1], [0.9, 0.09, 0.105], [0.82, 0.088, 0.098], [0.7, 0.077, 0.084], [0.585, 0.066, 0.072], [0.53, 0.063, 0.068], [0.475, 0.061, 0.066],
    [0.36, 0.06, 0.066], [0.2, 0.054, 0.06], [0.075, 0.054, 0.066], [0.068, 0.04, 0.05]] as const)
    .map(([y, a, b]): Ring => ({ at: [x, y, y < 0.6 ? -0.008 : 0], a, b }));
  const sole = new BoxGeometry(0.088, 0.024, 0.255, 1, 1, 6).translate(x, 0.004, 0.052);
  return [
    dress(tube(rings, 'y', 14), pants, thigh),
    dress(ball(x, 0.046, -0.012, 0.046, 0.05, 0.062, 10, 8), shoes, foot),
    dress(ball(x, 0.034, 0.075, 0.046, 0.038, 0.105, 12, 8), shoes, foot),
    dress(sole, darker(shoes, 0.55), foot),
  ];
}

/** Badge, tie, and a belt with everything on it. */
function duty(): BufferGeometry[] {
  return [
    dress(ball(0.085, 1.3, 0.098, 0.024, 0.032, 0.012, 8, 6), 0xd8b64a, torso),
    dress(ball(-0.085, 1.3, 0.098, 0.034, 0.008, 0.012, 8, 6), 0xc9ced4, torso),
    dress(ball(0, 1.32, 0.088, 0.016, 0.13, 0.03, 8, 8), 0x07090f, torso),
    dress(tube([[0.93, 0.18, 0.134], [0.935, 0.186, 0.14], [0.985, 0.182, 0.138], [0.99, 0.17, 0.128]].map(([y, a, b]) => ({ at: [0, y!, -0.004], a: a!, b: b! })), 'y', 20), 0x08090b, torso),
    dress(ball(0, 0.96, 0.136, 0.026, 0.02, 0.01, 8, 6), 0xc9ced4, torso),
    dress(new BoxGeometry(0.05, 0.15, 0.07).translate(-0.2, 0.9, 0), 0x0a0a0b, only('Hips')), // holster
    dress(new BoxGeometry(0.045, 0.11, 0.05).translate(0.19, 0.93, 0.03), 0x0a0a0b, only('Hips')), // radio
  ];
}

/** Plates front and back, pouches, and knee pads. */
function armor(): BufferGeometry[] {
  const plate = ([[1.06, 0.166, 0.128], [1.08, 0.186, 0.15], [1.2, 0.194, 0.158], [1.34, 0.19, 0.152], [1.4, 0.16, 0.128], [1.42, 0.13, 0.1]] as const)
    .map(([y, a, b]): Ring => ({ at: [0, y, -0.02], a, b }));
  const parts = [dress(tube(plate, 'y', 20), 0x0c0e11, torso), dress(new BoxGeometry(0.2, 0.05, 0.01).translate(0, 1.32, 0.136), 0xd9dde2, torso)];
  for (const x of [-0.1, 0, 0.1]) parts.push(dress(new BoxGeometry(0.075, 0.12, 0.045).translate(x, 1.14, 0.145), 0x1a1d20, torso));
  for (const s of [1, -1] as const) parts.push(dress(ball(0.084 * s, 0.53, 0.052, 0.055, 0.07, 0.035, 10, 8), 0x0a0b0d, only(s === 1 ? 'LeftLeg' : 'RightLeg')));
  return parts;
}

const cached = new Map<Look, BufferGeometry>();

/** The shape of a person who looks like this. Made once and shared. */
export function outfit(look: Look): BufferGeometry {
  const known = cached.get(look);
  if (known) return known;
  const { coat, pants, shirt } = look;
  const jacket = ([[0.845, 0.15, 0.11], [0.85, 0.176, 0.126], [0.92, 0.174, 0.126], [1.02, 0.16, 0.113], [1.1, 0.158, 0.112], [1.2, 0.17, 0.12],
    [1.3, 0.182, 0.125], [1.38, 0.178, 0.118], [1.44, 0.148, 0.1], [1.485, 0.1, 0.078], [1.505, 0.07, 0.066]] as const)
    .map(([y, a, b]): Ring => ({ at: [0, y, -0.004 - 0.022 * ease(y, 1.1, 1.45)], a, b }));
  const parts = [
    dress(tube(jacket, 'y', 20), coat, torso),
    dress(tube([[0.83, 0.12, 0.09], [0.86, 0.15, 0.108], [0.96, 0.158, 0.11], [1, 0.12, 0.08]].map(([y, a, b]) => ({ at: [0, y!, 0], a: a!, b: b! })), 'y', 18), pants, only('Hips')),
    dress(tube([[1.455, 0.094, 0.084], [1.505, 0.086, 0.08], [1.54, 0.078, 0.075]].map(([y, a, b]) => ({ at: [0, y!, -0.022], a: a!, b: b! })), 'y', 16), darker(coat, 0.72), only('Spine2')), // collar
    dress(ball(0, 1.435, 0.03, 0.05, 0.06, 0.045), shirt, torso),
    dress(ball(0, 1.12, 0.1, 0.007, 0.25, 0.022, 6, 14), darker(coat, 0.55), torso), // zip
    ...(look.uniform ? duty() : []), ...(look.swat ? armor() : []),
    ...head(look), ...arm(1, look), ...arm(-1, look), ...leg(1, look), ...leg(-1, look),
  ];
  const whole = mergeGeometries(parts);
  cached.set(look, whole);
  return whole;
}

