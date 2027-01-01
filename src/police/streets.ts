import { Vector3 } from 'three';
import { AVENUE_X, STREET_Z } from '../world/grid';
import { BROOKLYN, HIGHWAY_LANES, PIER } from '../world/places';

/** Middle lines of the roads, for whoever doesn't care about lanes. */
const OUTER_Z = STREET_Z + 66;
const NODES = [-1, 1].flatMap((sx) => [-OUTER_Z, -STREET_Z, STREET_Z, OUTER_Z].map((z) => ({ x: sx * AVENUE_X, z })));
const MIDDLE = HIGHWAY_LANES.south[1];
// The highway's two crossings and its ends, then Brooklyn's street and the pier.
NODES.push(
  { x: MIDDLE, z: -OUTER_Z }, { x: MIDDLE, z: OUTER_Z }, { x: MIDDLE, z: -200 }, { x: MIDDLE, z: 200 },
  { x: BROOKLYN.loop - 8, z: STREET_Z }, { x: BROOKLYN.loop - 6, z: -195 }, { x: BROOKLYN.loop - 6, z: 195 }, { x: PIER.end - 12, z: PIER.z },
);
const ROADS: [number, number][] = [[0, 1], [1, 2], [2, 3], [4, 5], [5, 6], [6, 7], [0, 4], [1, 5], [2, 6], [3, 7],
  [4, 8], [7, 9], [8, 9], [8, 10], [9, 11], [6, 12], [12, 13], [12, 14], [9, 15]];

interface Place { road: number; x: number; z: number; off: number }

/** The nearest spot on any road. off is how far away it is. */
export function onRoad(x: number, z: number): Place {
  let best: Place = { road: 0, x: 0, z: 0, off: Infinity };
  ROADS.forEach(([a, b], road) => {
    const [p, q] = [NODES[a]!, NODES[b]!];
    const [dx, dz] = [q.x - p.x, q.z - p.z];
    const t = Math.max(0, Math.min(1, ((x - p.x) * dx + (z - p.z) * dz) / (dx * dx + dz * dz)));
    const [px, pz] = [p.x + dx * t, p.z + dz * t];
    const off = Math.hypot(x - px, z - pz);
    if (off < best.off) best = { road, x: px, z: pz, off };
  });
  return best;
}

/** The shortest way by road, corner by corner, ending on the road nearest to the goal. */
export function route(from: { x: number; z: number }, to: { x: number; z: number }): Vector3[] {
  const a = onRoad(from.x, from.z);
  const b = onRoad(to.x, to.z);
  const goal = new Vector3(b.x, 0, b.z);
  if (a.road === b.road) return [goal];
  const far = NODES.map(() => Infinity);
  const back = NODES.map(() => -1);
  const open = new Set(NODES.map((_, i) => i));
  for (const n of ROADS[a.road]!) far[n] = Math.hypot(NODES[n]!.x - a.x, NODES[n]!.z - a.z);
  while (open.size) {
    const n = [...open].reduce((p, q) => (far[q]! < far[p]! ? q : p));
    open.delete(n);
    for (const [p, q] of ROADS) {
      const m = p === n ? q : q === n ? p : -1;
      if (m < 0) continue;
      const d = far[n]! + Math.hypot(NODES[n]!.x - NODES[m]!.x, NODES[n]!.z - NODES[m]!.z);
      if (d < far[m]!) [far[m], back[m]] = [d, n];
    }
  }
  const last = ROADS[b.road]!.reduce((p, q) => {
    const total = (n: number) => far[n]! + Math.hypot(NODES[n]!.x - b.x, NODES[n]!.z - b.z);
    return total(q) < total(p) ? q : p;
  });
  const way = [goal];
  for (let n = last; n >= 0; n = back[n]!) way.unshift(new Vector3(NODES[n]!.x, 0, NODES[n]!.z));
  return way;
}

/** A spot on a road: share 0 to 1 of the way along one of them, and the direction it runs. */
export function spotOn(road: number, share: number): { x: number; z: number; heading: number } {
  const [a, b] = ROADS[road % ROADS.length]!;
  const [p, q] = [NODES[a]!, NODES[b]!];
  return { x: p.x + (q.x - p.x) * share, z: p.z + (q.z - p.z) * share, heading: Math.atan2(q.x - p.x, q.z - p.z) };
}

export const ROAD_COUNT = ROADS.length;
