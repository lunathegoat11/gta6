import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import { groups } from '../core/physics';
import type { Player } from '../player/player';
import { SOLID, THIN, TRAFFIC, VEHICLE } from '../world/solids';

/** A bullet's way, for drawing. normal is set if it hit something solid. */
export interface Shot { from: Vector3; to: Vector3; normal: Vector3 | null; hit: 'player' | 'person' | 'car' | 'wall' | null; /** One of a load of shot, after the first. */ pellet?: boolean }

export interface Flight {
  far: number;
  normal: Vector3 | null;
  /** Who it hit, and whether in the head. */
  body: Player | null;
  head: boolean;
  /** The rigid body of whatever else it hit. */
  thing: number | undefined;
}

/** Follows a bullet to the first thing in its way. way is a unit vector. */
export function fly(world: RAPIER.World, from: Vector3, way: Vector3, range: number, bodies: Iterable<Player>): Flight {
  const hit = world.castRayAndGetNormal(new RAPIER.Ray(from, way), range, true, undefined, groups(0xffff, SOLID | THIN | VEHICLE | TRAFFIC));
  const out: Flight = {
    far: hit?.timeOfImpact ?? range, normal: hit ? new Vector3(hit.normal.x, hit.normal.y, hit.normal.z) : null,
    body: null, head: false, thing: hit?.collider.parent()?.handle,
  };
  const flat = way.x * way.x + way.z * way.z;
  for (const b of bodies) {
    // Where the bullet comes closest to the middle of the body, seen from above, and how high it is there.
    const [x, z] = [b.feet.x - from.x, b.feet.z - from.z];
    const along = (x * way.x + z * way.z) / Math.max(flat, 1e-6);
    if (along <= 0 || along >= out.far) continue;
    const up = b.posture === 'up' || b.posture === 'rising';
    const aside = Math.hypot(way.x * along - x, way.z * along - z);
    const y = from.y + way.y * along - b.feet.y;
    if (aside > (up ? (y > 1.5 ? 0.17 : 0.3) : 0.6) || y < 0 || y > (up ? 1.84 : 0.55)) continue;
    Object.assign(out, { far: along, normal: null, body: b, head: up && y > 1.52, thing: undefined });
  }
  return out;
}
