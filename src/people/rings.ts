import type { Vector3 } from 'three';
import { AVENUE, BLOCK_X, BLOCK_Z, HALF_X, HALF_Z, STREET } from '../world/grid';
import { LIMITS, PIER } from '../world/places';

/** A way people walk around and around: a rectangle seen from above. Everyone keeps to a line of their own inside it. */
export interface Ring {
  x: number; z: number;
  /** Half its size, to the outer edge. */
  w: number; d: number;
  /** How far inside the edge people walk. */
  lanes: [number, number];
  kind: 'block' | 'water';
}

/** The clear part of the sidewalk, between the shops and the row of lamps, trees and bins. */
const SIDEWALK: [number, number] = [2.35, 3.8]; // any closer to the curb and they would be kicking trash bags all day

/** Every sidewalk in the city. The first is our own block. */
export const RINGS: readonly Ring[] = [
  { x: 0, z: 0, w: HALF_X, d: HALF_Z, lanes: SIDEWALK, kind: 'block' },
  ...[-1, 0, 1].flatMap((i) => [-3, -2, -1, 0, 1, 2, 3].filter((j) => i !== 0 || j !== 0).map((j): Ring => (
    { x: i * (BLOCK_X + AVENUE), z: j * (BLOCK_Z + STREET), w: HALF_X, d: HALF_Z, lanes: SIDEWALK, kind: 'block' }))),
  ...[[-170, -112], [-102, -44], [-34, 24], [42, 100], [110, 168]].map(([a, b]): Ring => (
    { x: 490, z: (a! + b!) / 2, w: 48, d: (b! - a!) / 2, lanes: SIDEWALK, kind: 'block' })),
  { x: 564.6, z: 0, w: 4, d: 190, lanes: [1.2, 2.6], kind: 'block' }, // the far side of Water Street
  { x: 264.6, z: -60, w: 2.2, d: 140, lanes: [0.9, 1.7], kind: 'water' }, // along the river, north of the pier
  { x: 264.6, z: 156, w: 2.2, d: 46, lanes: [0.9, 1.7], kind: 'water' },
  { x: 435.4, z: -80, w: 2.6, d: 100, lanes: [0.5, 1.6], kind: 'water' }, // Brooklyn's promenade
  { x: 435.4, z: 120, w: 2.6, d: 72, lanes: [0.5, 1.6], kind: 'water' },
  { x: 293, z: PIER.z, w: 22, d: PIER.half - 0.6, lanes: [0.9, 1.5], kind: 'water' },
];

const half = (r: Ring, inset: number): [number, number] => [r.w - inset, r.d - inset];
export const lengthOf = (r: Ring, inset: number): number => {
  const [w, d] = half(r, inset);
  return 4 * (w + d);
};

/** How far along someone is who stands at a place, on whichever side is nearest. */
export function along(r: Ring, px: number, pz: number, inset: number): number {
  const [w, d] = half(r, inset);
  const [cx, cz] = [Math.max(-w, Math.min(w, px - r.x)), Math.max(-d, Math.min(d, pz - r.z))];
  if (w - Math.abs(cx) < d - Math.abs(cz)) return cx > 0 ? 2 * w + (d - cz) : 4 * w + 2 * d + (cz + d);
  return cz > 0 ? cx + w : 2 * w + 2 * d + (w - cx);
}

export function spotAlong(r: Ring, s: number, inset: number, out: Vector3): Vector3 {
  const [w, d] = half(r, inset);
  const round = 4 * (w + d);
  let t = ((s % round) + round) % round;
  const at = (x: number, z: number) => out.set(r.x + x, 0.2, r.z + z);
  if (t < 2 * w) return at(t - w, d);
  if ((t -= 2 * w) < 2 * d) return at(w, d - t);
  if ((t -= 2 * d) < 2 * w) return at(w - t, -d);
  return at(-w, t - 2 * w - d);
}

/** Which way the shops are from a place on it, as a heading. */
export function inward(r: Ring, px: number, pz: number, inset: number): number {
  const [w, d] = half(r, inset);
  const [x, z] = [px - r.x, pz - r.z];
  return w - Math.abs(x) < d - Math.abs(z) ? (-Math.sign(x) * Math.PI) / 2 : Math.sign(z) > 0 ? Math.PI : 0;
}

/** How far a place is from the line someone walks. */
function off(r: Ring, px: number, pz: number): number {
  const [x, z] = [Math.abs(px - r.x), Math.abs(pz - r.z)];
  const [w, d] = half(r, r.lanes[1]);
  const outside = Math.hypot(Math.max(0, x - r.w), Math.max(0, z - r.d));
  return outside || Math.max(0, Math.min(w - x, d - z));
}

export function nearestRing(x: number, z: number): Ring {
  return RINGS.reduce((a, b) => (off(b, x, z) < off(a, x, z) ? b : a));
}
export const astray = (r: Ring, x: number, z: number): boolean => off(r, x, z) > 7;

export const builtUp = (x: number, z: number): boolean => x > LIMITS.west + 3 && x < LIMITS.east - 3 && z > LIMITS.north + 3 && z < LIMITS.south - 3;
