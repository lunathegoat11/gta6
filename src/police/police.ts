import { Vector3 } from 'three';
import { TICK } from '../core/physics';
import type { Traffic } from '../traffic/traffic';
import type { TrafficCar } from '../traffic/trafficCar';
import { Ride } from '../vehicle/ride';

export const POLICE_BLUE = 0x1d3b7a;
const MAX_STARS = 3;
const COOL_AFTER = 30; // seconds with no new crime before the stars are gone
const NEAREST = 30; // a car this close to the player is not taken: it would be in their face at once
const FARTHEST = 160;
const MAX_CARS = 4;

/** Wanted level and the police cars that chase the player while it lasts. */
export class Police {
  /** 0 is nobody looking for you; 3 is the most. */
  stars = 0;
  /** Cars that are chasing right now. */
  readonly cars: TrafficCar[] = [];
  private heat = 0;

  constructor(private traffic: Traffic) {}

  /** A crime was seen: a car taken, someone run down. */
  report(): void {
    this.stars = Math.min(MAX_STARS, this.stars + 1);
    this.heat = 0;
  }

  /** Forgets everything. Used when the world is reset. */
  reset(): void {
    this.stars = 0;
    this.heat = 0;
    for (const car of this.cars) car.pursue(null);
    this.cars.length = 0;
  }

  /** One physics tick, before world.step(). at is where the player is. */
  tick(at: Vector3): void {
    if (this.stars > 0) {
      this.heat += TICK;
      if (this.heat > COOL_AFTER) this.stars = 0;
    }
    // Anyone who was knocked out, wrecked or rolled stops being a chaser.
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const car = this.cars[i]!;
      if (car.state === 'chasing' || car.state === 'driving') continue;
      this.cars.splice(i, 1);
    }
    const wanted = this.stars > 0 ? Math.min(MAX_CARS, this.stars + 1) : 0;
    if (wanted === 0) {
      for (const car of this.cars) car.pursue(null);
      this.cars.length = 0;
      return;
    }
    while (this.cars.length < wanted) {
      const next = this.nearestFree(at);
      if (!next) break;
      if (next.ride.color !== POLICE_BLUE) next.refit(new Ride('sedan', POLICE_BLUE, 'stranger', next.ride.face));
      this.cars.push(next);
    }
    for (const car of this.cars) car.pursue(at, 9 + this.stars * 3);
  }

  private nearestFree(at: Vector3): TrafficCar | null {
    let best: TrafficCar | null = null;
    let bestDistance = FARTHEST;
    for (const car of this.traffic.cars) {
      if (car.state !== 'driving' || car.ride.burning || this.cars.includes(car)) continue;
      // One that is a police car already comes first, so fewer civilians change into one.
      const d = car.position.distanceTo(at) * (car.ride.color === POLICE_BLUE ? 0.5 : 1);
      if (d < NEAREST || d > bestDistance) continue;
      bestDistance = d;
      best = car;
    }
    return best;
  }
}
