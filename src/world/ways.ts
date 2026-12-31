import type { Vector3 } from 'three';
import { AVENUE, BLOCK_X, HALF_X } from './grid';

/** A room with one way out. */
export interface Room { inside: { back: number; front: number; half: number }; door: { x: number; z: number } }

const YARD_X = HALF_X - 4.5; // the yard between the two rows, open at both ends
const YARD_Z = 3.4;

export const within = ({ inside, door }: Room, { x, z }: { x: number; z: number }): boolean =>
  Math.abs(x - door.x) < inside.half && z > inside.back && z < inside.front + 0.3;
export const inYard = ({ x, z }: { x: number; z: number }): boolean => Math.abs(x) < YARD_X && Math.abs(z) < YARD_Z;

/** Where the police leave their cars for someone who can't be reached from the road: the open end of the yard. */
export function curbFor(goal: Vector3, from: Vector3, out: Vector3): Vector3 {
  return inYard(goal) ? out.set(Math.sign(from.x || 1) * (BLOCK_X + AVENUE) / 2, goal.y, 0) : out.copy(goal);
}

/**
 * The next place to walk to on the way to a goal: through doors and the ends of the yard, never at a shop window.
 * Whatever stands around in between is left to whoever walks.
 */
export function towards(rooms: readonly Room[], from: Vector3, goal: Vector3, out: Vector3): Vector3 {
  const [mine, theirs] = [rooms.find((r) => within(r, from)), rooms.find((r) => within(r, goal))];
  if (mine !== theirs) {
    const { door, inside } = (mine ?? theirs)!;
    const lined = Math.abs(from.x - door.x) < 0.45 && Math.abs(from.z - inside.front) < 2.4;
    const outside = (mine === undefined) !== lined;
    return out.set(door.x, goal.y, inside.front + (outside ? 1.7 : -1.6));
  }
  if (inYard(goal) !== inYard(from)) {
    const end = Math.sign(from.x || 1) * (YARD_X + 2.5);
    if (inYard(from)) return out.set(end, goal.y, from.z);
    if (Math.abs(from.x) > YARD_X - 1 && Math.abs(from.z) < YARD_Z) return out.copy(goal);
    return out.set(end, goal.y, 0);
  }
  return out.copy(goal);
}
