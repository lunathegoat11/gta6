import type RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import { TICK } from '../core/physics';
import type { Traffic } from '../traffic/traffic';
import { Random } from '../world/random';
import { HALF_X, HALF_Z } from '../world/grid';
import { Person, pickWay } from './people';

/** Metres off the middle of the sidewalk: the walking strip sits on either side of the block. */
const STRIP_Z = HALF_Z - 2.2;
const REACH_X = HALF_X - 4;
const SPAN = 30; // how far from the player walkers are placed when they are moved
const SCARE = 11; // metres at which a passing car makes someone run
const THINK_EVERY = 6;
const CALM_AFTER = 2.5; // seconds without a car near before walking again

/** Pedestrians who walk the sidewalks, step out of the way of fast cars, and move on once it is clear. */
export class Crowd {
  readonly all: Person[] = [];
  private calm: number[] = [];
  private goal: number[] = [];
  private ticks = 0;
  private threat = new Vector3();

  constructor(private world: RAPIER.World, private traffic: Traffic, size: number, private rnd: Random, focus: Vector3) {
    for (let i = 0; i < size; i++) {
      this.all.push(new Person(world));
      this.calm.push(0);
      this.goal.push(0);
    }
    this.reset(focus);
  }

  /** Puts everyone on the sidewalk near the focus point (usually the player). */
  reset(focus: Vector3): void {
    this.all.forEach((p, i) => {
      p.active = true;
      p.face = this.rnd.int(0, 1000);
      p.time = 0;
      p.command.run = false;
      p.body.show();
      this.place(p, i, focus);
    });
  }

  /** One physics tick, before world.step(). */
  tick(focus: Vector3): void {
    this.ticks++;
    this.all.forEach((p, i) => {
      if (!p.active) return;
      const { body } = p;
      if (body.feet.distanceTo(focus) > SPAN * 3) {
        this.place(p, i, focus);
        return;
      }
      if (body.posture === 'out') return;
      if (body.posture === 'down') { body.tick(p.command); return; }
      const runner = this.traffic.hitting(body)?.velocity;
      if (runner) {
        body.struck(runner);
        body.tick(p.command);
        return;
      }
      this.traffic.walkers.push(body);
      const car = this.nearestMover(body.feet);
      if (car) {
        this.calm[i] = CALM_AFTER;
        this.threat.copy(car.position);
        if (this.ticks % THINK_EVERY === (i % THINK_EVERY)) pickWay(this.world, p, this.threat);
        p.command.run = true;
      } else {
        this.calm[i] = Math.max(0, this.calm[i]! - TICK);
        if (this.calm[i]! <= 0) this.walk(p, i);
      }
      body.tick(p.command);
    });
  }

  private nearestMover(feet: Vector3) {
    let found = null;
    let best = SCARE;
    for (const car of this.traffic.cars) {
      const d = car.position.distanceTo(feet);
      if (d > best || car.velocity.lengthSq() < 9) continue;
      // Only a car that is coming toward them counts.
      const toward = car.velocity.x * (feet.x - car.position.x) + car.velocity.z * (feet.z - car.position.z);
      if (toward <= 0) continue;
      best = d;
      found = car;
    }
    return found;
  }

  /** Heads for a spot further along the sidewalk, picking a new one once there. */
  private walk(p: Person, i: number): void {
    const { feet } = p.body;
    if (this.goal[i] === 0 || Math.abs(feet.x - this.goal[i]!) < 1.5) {
      this.goal[i] = this.rnd.range(-REACH_X, REACH_X);
    }
    const dx = this.goal[i]! - feet.x;
    const dz = (Math.sign(feet.z) * STRIP_Z - feet.z) * 2;
    const len = Math.hypot(dx, dz) || 1;
    p.command.x = dx / len;
    p.command.z = dz / len;
    p.command.run = false;
  }

  /** Moves someone who has wandered far away back onto the sidewalk near the focus. */
  private place(p: Person, i: number, focus: Vector3): void {
    const x = Math.max(-REACH_X, Math.min(REACH_X, focus.x + this.rnd.range(-SPAN, SPAN)));
    const z = (this.rnd.chance(0.5) ? 1 : -1) * STRIP_Z;
    p.body.placeAt(new Vector3(x, 0.2, z));
    this.goal[i] = 0;
    this.calm[i] = 0;
    p.command.x = 0;
    p.command.z = 0;
  }
}
