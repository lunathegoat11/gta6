import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import { groups } from '../core/physics';
import { PLAYER, SOLID, THIN, TRAFFIC, VEHICLE } from '../world/solids';

/**
 * Somewhere beside a car where a person fits, or null if it is boxed in. at is the middle of the car,
 * about 70 cm up. side is the door to try first: 1 for the driver's, on the left, or -1.
 */
export function exitBeside(
  world: RAPIER.World, car: RAPIER.RigidBody, at: Vector3, heading: number, halfWidth: number, halfLength: number,
  shape: RAPIER.Shape, centreHeight: number, side = 1,
): Vector3 | null {
  const out = halfWidth + 0.55;
  const end = halfLength + 0.6;
  const spots = [[side * out, 0.1], [-side * out, 0.1], [0, -end], [0, end], [side * out, -1.6], [-side * out, -1.6]] as const;
  // Level directions, so it also works from a car lying on its side or roof.
  const ahead = new Vector3(Math.sin(heading), 0, Math.cos(heading));
  const left = new Vector3(ahead.z, 0, -ahead.x);
  for (const [across, along] of spots) {
    const spot = at.clone().addScaledVector(left, across).addScaledVector(ahead, along);
    const from = { x: spot.x, y: at.y + 0.6, z: spot.z };
    const ground = world.castRay(
      new RAPIER.Ray(from, { x: 0, y: -1, z: 0 }), 4, true, undefined, groups(PLAYER, SOLID), undefined, car,
    );
    if (!ground) continue;
    spot.y = from.y - ground.timeOfImpact + 0.03;
    // The way there must be clear too, so nobody steps out through a wall.
    const way = new Vector3(spot.x - at.x, 0, spot.z - at.z);
    const wall = world.castRay(
      new RAPIER.Ray({ x: at.x, y: at.y + 0.4, z: at.z }, way), 1, true, undefined, groups(PLAYER, SOLID),
    );
    const blocked = world.intersectionWithShape(
      { x: spot.x, y: spot.y + centreHeight, z: spot.z }, { x: 0, y: 0, z: 0, w: 1 }, shape,
      undefined, groups(PLAYER, SOLID | THIN | VEHICLE | TRAFFIC),
    );
    if (!wall && !blocked) return spot;
  }
  return null;
}

/** The place on a car's outline that lies furthest along a level direction, or against it if sign is -1. */
export function edgeToward(at: Vector3, forward: Vector3, halfWidth: number, halfLength: number, direction: Vector3, sign: 1 | -1): Vector3 {
  const along = sign * (direction.x * forward.x + direction.z * forward.z);
  const across = sign * (direction.x * forward.z - direction.z * forward.x);
  const reach = Math.min(halfLength / Math.max(1e-3, Math.abs(along)), halfWidth / Math.max(1e-3, Math.abs(across)));
  return new Vector3(
    at.x + (forward.x * along + forward.z * across) * reach, at.y, at.z + (forward.z * along - forward.x * across) * reach,
  );
}

/** Level distance from a point to a car's outline; 0 inside it. */
export function distanceTo(at: Vector3, forward: Vector3, halfWidth: number, halfLength: number, point: Vector3): number {
  const x = point.x - at.x;
  const z = point.z - at.z;
  const flat = Math.hypot(forward.x, forward.z) || 1;
  const along = Math.abs(x * forward.x + z * forward.z) / flat - halfLength;
  const across = Math.abs(x * forward.z - z * forward.x) / flat - halfWidth;
  return Math.hypot(Math.max(0, along), Math.max(0, across));
}
