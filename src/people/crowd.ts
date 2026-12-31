import type RAPIER from '@dimforge/rapier3d-compat';
import { Vector3, type Camera } from 'three';
import { HALF_X, HALF_Z } from '../world/grid';
import type { Random } from '../world/random';
import { Person, type Street } from './person';

/** The clear part of the sidewalk, between the shops and the row of lamps, trees and bins. */
const NEAR_SHOPS = HALF_Z - 3.8;
const NEAR_CURB = HALF_Z - 2.35; // any closer and they would be kicking trash bags all day
const END = HALF_X - 3; // how far along the block people walk before turning around
const AROUND = 60; // metres from the player people are put

interface Errand { /** Which way along the block, 1 or -1. */ way: number; /** Their line on the sidewalk. */ lane: number; pace: number; pause: number }

/** Pedestrians. They walk up and down the block until something happens to them. */
export class Crowd {
  readonly all: Person[];
  readonly errands: Errand[];
  private facing = new Vector3();
  private spot = new Vector3();

  constructor(world: RAPIER.World, size: number, private rnd: Random, focus: Vector3) {
    this.all = Array.from({ length: size }, () => new Person(world));
    this.errands = this.all.map(() => ({ way: 1, lane: NEAR_SHOPS, pace: 0.7, pause: 0 }));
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

  private stroll(p: Person, e: Errand): void {
    const { body: { feet, heading }, command } = p;
    if (e.pause > 0) {
      e.pause -= 1 / 60;
      p.body.turnTo(Math.sign(feet.z) > 0 ? Math.PI : 0); // a look at the shop window
      return;
    }
    if (this.rnd.chance(0.0006)) e.pause = this.rnd.range(3, 7);
    const row = feet.z >= 0 ? 1 : -1;
    let x = e.way;
    let z = 0;
    if (Math.abs(feet.z) < NEAR_SHOPS - 1) {
      // Beside the block, on an avenue: around the corner first.
      x = Math.sign(feet.x) * (HALF_X - 1.5) - feet.x;
      z = row * 3;
    } else {
      if (feet.x * e.way > END) e.way = -e.way;
      z = (row * e.lane - feet.z) * 0.9;
      // Someone coming the other way: both keep to their right.
      for (const o of this.all) {
        if (o === p || !o.active) continue;
        const ox = (o.body.feet.x - feet.x) * e.way;
        const oz = o.body.feet.z - feet.z;
        if (ox < 0 || ox > 2.2 || Math.abs(oz) > 0.75) continue;
        z += e.way * (1 - Math.abs(oz) / 0.75) * 0.9;
      }
    }
    const length = Math.hypot(x, z) || 1;
    command.x = (x / length) * e.pace;
    command.z = (z / length) * e.pace;
    // Pushing against something without getting anywhere: try the other way.
    if (p.body.actual.length() < 0.2 && p.time > 1 && Math.cos(heading - Math.atan2(x, z)) > 0.95) {
      e.way = -e.way;
      e.lane = this.rnd.range(NEAR_SHOPS, NEAR_CURB);
      p.time = 0;
    }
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
      const x = Math.max(-END, Math.min(END, focus.x + rnd.range(-AROUND, AROUND)));
      this.spot.set(x, 0.2, (rnd.chance(0.5) ? 1 : -1) * e.lane);
      if (this.spot.distanceTo(focus) < 3 || !allowed(this.spot)) continue;
      if (this.all.some((o) => o.active && o.body.feet.distanceTo(this.spot) < 2)) continue;
      const p = this.all[i]!;
      p.appear(rnd.int(0, 1000), this.spot);
      p.body.heading = (e.way * Math.PI) / 2;
      return;
    }
  }
}
