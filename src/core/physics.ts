import RAPIER from '@dimforge/rapier3d-compat';
import { Euler, Quaternion } from 'three';
import { SOLID, THIN, type Solid } from '../world/solids';

export const TICK = 1 / 60;
export const GRAVITY = 18; // stronger than real gravity, so jumps feel snappy

const EDGE = 212;

/** Rapier packs "what I am" and "what I touch" into one 32-bit number. */
export const groups = (member: number, touches: number): number => ((member << 16) | touches) >>> 0;

export function colliderFor(s: Solid): RAPIER.ColliderDesc {
  const shape =
    s.shape === 'box' ? RAPIER.ColliderDesc.cuboid(s.w / 2, s.h / 2, s.d / 2)
    : s.shape === 'cylinder' ? RAPIER.ColliderDesc.cylinder(s.h / 2, s.w / 2)
    : RAPIER.ColliderDesc.ball(s.w / 2);
  if (s.turn) {
    shape.setRotation(new Quaternion().setFromEuler(new Euler(s.turn.x ?? 0, s.turn.y ?? 0, s.turn.z ?? 0, 'YXZ')));
  }
  return shape.setTranslation(s.x, s.y, s.z).setCollisionGroups(groups(s.layer, 0xffff));
}

export async function createWorld(solids: Solid[]): Promise<RAPIER.World> {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = TICK;
  // The road is an infinite plane: one city-sized box gave contacts too imprecise to walk on.
  world.createCollider(
    new RAPIER.ColliderDesc(new RAPIER.HalfSpace({ x: 0, y: 1, z: 0 })).setCollisionGroups(groups(SOLID, 0xffff)),
  );
  // Invisible walls where the built part of the map ends.
  for (const [x, z] of [[EDGE, 0], [-EDGE, 0], [0, EDGE], [0, -EDGE]] as const) {
    const wall = RAPIER.ColliderDesc.cuboid(x ? 1 : EDGE, 20, z ? 1 : EDGE);
    world.createCollider(wall.setTranslation(x, 20, z).setCollisionGroups(groups(THIN, 0xffff)));
  }
  for (const s of solids) world.createCollider(colliderFor(s));
  world.step(); // builds the lookup structure that casts rely on
  return world;
}
