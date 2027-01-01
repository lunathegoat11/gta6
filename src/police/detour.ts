import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import { groups } from '../core/physics';
import { SOLID, THIN, TRAFFIC, VEHICLE } from '../world/solids';

const CELL = 0.55;
const SIZE = 56; // cells along each side, 31 m
const WAYS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;
const LEVEL = { x: 0, y: 0, z: 0, w: 1 };
const shape = new RAPIER.Ball(0.36);
const IN_THE_WAY = groups(0xffff, SOLID | THIN | TRAFFIC | VEHICLE);

/**
 * The way on foot past whatever is really there at the moment: parked cars, patrol cars, trash cans. Looks at
 * every half metre around, so it is for someone who is stuck and not for every step. Ends as near to the goal as it can.
 */
export function detour(world: RAPIER.World, from: Vector3, goal: Vector3): Vector3[] {
  const [left, top] = [(from.x + goal.x) / 2 - (SIZE * CELL) / 2, (from.z + goal.z) / 2 - (SIZE * CELL) / 2];
  const free = new Int8Array(SIZE * SIZE); // 0 not looked at yet, 1 free, -1 taken
  const open = (i: number, j: number): boolean => {
    if (i < 0 || j < 0 || i >= SIZE || j >= SIZE) return false;
    const k = j * SIZE + i;
    if (free[k] === 0) {
      const at = { x: left + i * CELL, y: from.y + 0.72, z: top + j * CELL };
      free[k] = world.intersectionWithShape(at, LEVEL, shape, undefined, IN_THE_WAY) ? -1 : 1;
    }
    return free[k] === 1;
  };
  const cell = (v: number, start: number) => Math.round((v - start) / CELL);
  const [si, sj, gi, gj] = [cell(from.x, left), cell(from.z, top), cell(goal.x, left), cell(goal.z, top)];
  if (si < 0 || sj < 0 || si >= SIZE || sj >= SIZE) return [];
  const cost = new Float32Array(SIZE * SIZE).fill(Infinity);
  const back = new Int32Array(SIZE * SIZE).fill(-1);
  const start = sj * SIZE + si;
  const guess = (k: number) => Math.hypot((k % SIZE) - gi, Math.floor(k / SIZE) - gj);
  const queue = [start];
  const done = new Uint8Array(SIZE * SIZE);
  cost[start] = 0;
  free[start] = 1;
  let best = start;
  while (queue.length) {
    let first = 0;
    for (let q = 1; q < queue.length; q++) if (cost[queue[q]!]! + guess(queue[q]!) < cost[queue[first]!]! + guess(queue[first]!)) first = q;
    const k = queue.splice(first, 1)[0]!;
    if (done[k]) continue;
    done[k] = 1;
    if (guess(k) < guess(best)) best = k;
    if (guess(k) < 1.2) break;
    const [i, j] = [k % SIZE, Math.floor(k / SIZE)];
    for (const [di, dj] of WAYS) {
      if (!open(i + di, j + dj) || (di && dj && !(open(i + di, j) && open(i, j + dj)))) continue;
      const n = (j + dj) * SIZE + i + di;
      const c = cost[k]! + Math.hypot(di, dj);
      if (c >= cost[n]!) continue;
      cost[n] = c;
      back[n] = k;
      queue.push(n);
    }
  }
  const way: Vector3[] = [];
  for (let k = best; k !== start && k >= 0; k = back[k]!) way.unshift(new Vector3(left + (k % SIZE) * CELL, goal.y, top + Math.floor(k / SIZE) * CELL));
  return way;
}
