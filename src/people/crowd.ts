import type RAPIER from '@dimforge/rapier3d-compat';
import { Vector3, type Camera } from 'three';
import { HALF_X, HALF_Z } from '../world/grid';
import type { Random } from '../world/random';
import type { Walkers } from '../nav/walkers';
import { WALK_SPEED } from '../player/player';
import { Person, type Street } from './person';

/** The clear part of the sidewalk, between the shops and the row of lamps, trees and bins. */
const NEAR_SHOPS = HALF_Z - 3.8;
const NEAR_CURB = HALF_Z - 2.35; // any closer and they would be kicking trash bags all day
const AROUND = 60; // metres from the player people are put

export interface Errand {
  /** Which way around the block, 1 or -1. */
  way: number;
  /** Their line on the sidewalk, as a distance from the middle of the block to its long sides. */
  lane: number;
  pace: number;
  pause: number;
  /** Where they are going now, along that line. */
  goal: number | null;
}

/** A walk around the block at a distance from its edge: how far along it a place is, and the other way around. */
const sides = (lane: number): [number, number] => [lane + HALF_X - HALF_Z, lane];
function along(x: number, z: number, lane: number): number {
  const [w, d] = sides(lane);
  const [cx, cz] = [Math.max(-w, Math.min(w, x)), Math.max(-d, Math.min(d, z))];
  // On whichever side is nearest.
  if (w - Math.abs(cx) < d - Math.abs(cz)) return cx > 0 ? 2 * w + (d - cz) : 4 * w + 2 * d + (cz + d);
  return cz > 0 ? cx + w : 2 * w + 2 * d + (w - cx);
}
function spotAlong(s: number, lane: number, out: Vector3): Vector3 {
  const [w, d] = sides(lane);
  const round = 4 * (w + d);
  let t = ((s % round) + round) % round;
  if (t < 2 * w) return out.set(t - w, 0.2, d);
  if ((t -= 2 * w) < 2 * d) return out.set(w, 0.2, d - t);
  if ((t -= 2 * d) < 2 * w) return out.set(w - t, 0.2, -d);
  return out.set(-w, 0.2, t - 2 * w - d);
}

/** Pedestrians. They walk up and down the block until something happens to them. */
export class Crowd {
  readonly all: Person[];
  readonly errands: Errand[];
  private facing = new Vector3();
  private spot = new Vector3();

  constructor(world: RAPIER.World, walkers: Walkers, size: number, private rnd: Random, focus: Vector3) {
    this.all = Array.from({ length: size }, () => new Person(world, walkers));
    this.errands = this.all.map(() => ({ way: 1, lane: NEAR_SHOPS, pace: 0.7, pause: 0, goal: null }));
    this.reset(focus);
  }

  /** Spreads everyone over the sidewalks around the focus point, usually the player. */
  reset(focus: Vector3): void {
    this.all.forEach((p) => p.vanish());
    this.all.forEach((_, i) => this.place(i, focus, () => true));
  }

  tick(street: Street): void {
    this.all.forEach((p, i) => {
      if (p.active) p.live(street, () => this.stroll(p, this.errands[i]!));
    });
  }

  /** Around the block, from one place to the next, with a stop at a window now and then. */
  stroll(p: Person, e: Errand): void {
    const { feet } = p.body;
    if (e.pause > 0) {
      e.pause -= 1 / 60;
      e.goal = null;
      p.nav.halt();
      const [w, d] = sides(e.lane);
      // A look at the shop window.
      p.body.turnTo(w - Math.abs(feet.x) < d - Math.abs(feet.z) ? (-Math.sign(feet.x) * Math.PI) / 2 : Math.sign(feet.z) > 0 ? Math.PI : 0);
      return;
    }
    if (this.rnd.chance(0.0006)) e.pause = this.rnd.range(3, 7);
    if (e.goal === null || p.nav.left === null || p.nav.left < 1.4) e.goal = along(feet.x, feet.z, e.lane) + e.way * this.rnd.range(16, 40);
    // Held up for good: back the way they came.
    if (p.nav.stuck > 1.8) {
      e.way = -e.way;
      e.lane = this.rnd.range(NEAR_SHOPS, NEAR_CURB);
      e.goal = null;
      p.nav.halt();
      return;
    }
    const { x, z } = spotAlong(e.goal, e.lane, this.spot);
    p.walkTo(x, z, e.pace * WALK_SPEED);
  }

  /** Brings back people who ran off or were left lying, but only from and to where nobody is looking. */
  tidy(camera: Camera, focus: Vector3): void {
    camera.getWorldDirection(this.facing);
    const unseen = (at: Vector3) => {
      const x = at.x - camera.position.x;
      const z = at.z - camera.position.z;
      const far = Math.hypot(x, z);
      return far > 75 || (far > 18 && x * this.facing.x + z * this.facing.z < -0.1 * far);
    };
    this.all.forEach((p, i) => {
      const { feet } = p.body;
      const lost = Math.abs(feet.z) > HALF_Z + 6 && p.state === 'walk';
      if (p.active && !(unseen(feet) && (feet.distanceTo(focus) > AROUND + 20 || lost || p.body.posture === 'out'))) return;
      this.place(i, focus, unseen);
    });
  }

  private place(i: number, focus: Vector3, allowed: (at: Vector3) => boolean): void {
    const { rnd } = this;
    const e = this.errands[i]!;
    for (let attempt = 0; attempt < 12; attempt++) {
      e.lane = rnd.range(NEAR_SHOPS, NEAR_CURB);
      e.way = rnd.chance(0.5) ? 1 : -1;
      e.pace = rnd.range(0.58, 0.78);
      e.pause = 0;
      e.goal = null;
      const s = along(focus.x, focus.z, e.lane) + rnd.range(-AROUND, AROUND);
      // Half of them on the far side of the block.
      spotAlong(s, e.lane, this.spot);
      if (rnd.chance(0.5)) this.spot.z = -this.spot.z;
      if (this.spot.distanceTo(focus) < 3 || !allowed(this.spot)) continue;
      if (this.all.some((o) => o.active && o.body.feet.distanceTo(this.spot) < 2)) continue;
      const p = this.all[i]!;
      p.appear(rnd.int(0, 1000), this.spot);
      spotAlong(along(this.spot.x, this.spot.z, e.lane) + e.way * 3, e.lane, this.facing);
      p.body.heading = Math.atan2(this.facing.x - p.body.feet.x, this.facing.z - p.body.feet.z);
      return;
    }
  }
}
