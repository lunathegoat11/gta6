import RAPIER from '@dimforge/rapier3d-compat';
import { Euler, Quaternion } from 'three';
import { LIMITS } from '../world/places';
import { SOLID, THIN, TRAFFIC, type Solid } from '../world/solids';

export const TICK = 1 / 60;
export const GRAVITY = 18; // stronger than real gravity, so jumps feel snappy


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
  const { west, east, north, south } = LIMITS;
  const [x, z, w, d] = [(west + east) / 2, (north + south) / 2, east - west, south - north];
  for (const [wx, wz, ww, wd] of [[west, z, 2, d], [east, z, 2, d], [x, north, w, 2], [x, south, w, 2]] as const) {
    // Highway traffic comes and goes through the tunnels.
    const wall = RAPIER.ColliderDesc.cuboid(ww / 2, 30, wd / 2);
    world.createCollider(wall.setTranslation(wx, 30, wz).setCollisionGroups(groups(THIN, 0xffff & ~TRAFFIC)));
  }
  for (const s of solids) world.createCollider(colliderFor(s));
  world.step(); // builds the lookup structure that casts rely on
  return world;
}
