import type RAPIER from '@dimforge/rapier3d-compat';
import { Vector3, type Camera } from 'three';
import type { Traffic } from '../traffic/traffic';
import type { TrafficCar } from '../traffic/trafficCar';
import { exitBeside } from '../vehicle/beside';
import { RIDE } from '../vehicle/car';
import type { Walkers } from '../nav/walkers';
import type { Crowd, Errand } from './crowd';
import { Person, type Street } from './person';

/** Drivers who have left their cars, dragged out or climbing out of a wreck. */
export class People {
  readonly all: Person[];
  private errands: Errand[];
  private facing = new Vector3();

  constructor(private world: RAPIER.World, private traffic: Traffic, walkers: Walkers, private crowd: Crowd, size = 6) {
    this.all = Array.from({ length: size }, () => new Person(world, walkers));
    this.errands = this.all.map((_, i) => ({ way: i % 2 ? 1 : -1, lane: 25, pace: 0.7, pause: 0, goal: null, ring: null }));
  }

  /** The driver leaves the car. pulled means someone threw them out. False if there is no way out. */
  leave(car: TrafficCar, pulled: boolean, side = 1): boolean {
    const slot = this.all.find((p) => !p.active)
      ?? [...this.all].filter((p) => p.body.posture !== 'down').sort((a, b) => b.age - a.age)[0];
    if (!slot) return false;
    const { body } = slot;
    const middle = car.position.clone().setY(car.position.y + RIDE);
    const heading = Math.atan2(car.forward.x, car.forward.z);
    const spot = exitBeside(this.world, car.body, middle, heading, car.halfWidth, car.halfLength, body.shape, body.centreHeight, side);
    if (!spot) return false;
    slot.appear(car.ride.face, spot);
    car.ride.occupant = null;
    if (pulled) {
      const out = spot.clone().sub(car.position).setY(0).normalize();
      body.bailOut(spot, out.multiplyScalar(2.6).setY(1.5));
      slot.toppled(car.position);
    } else slot.flee(car.position, 10);
    return true;
  }

  /** One physics tick, before world.step(). */
  tick(street: Street): void {
    // Nobody stays in a car that is burning or finished.
    for (const car of this.traffic.cars) {
      if (car.ride.occupant !== 'stranger' || car.velocity.lengthSq() > 4) continue;
      if (car.ride.burning || (car.state === 'wrecked' && car.time > 1.2)) this.leave(car, false);
    }
    // Without a car they go on foot like everyone else.
    this.all.forEach((p, i) => { if (p.active) p.live(street, () => this.crowd.stroll(p, this.errands[i]!)); });
  }

  /** Takes people away once they are far off and out of sight. */
  tidy(camera: Camera): void {
    camera.getWorldDirection(this.facing);
    for (const p of this.all) {
      if (!p.active || p.age < 6) continue;
      const dx = p.body.feet.x - camera.position.x;
      const dz = p.body.feet.z - camera.position.z;
      const far = Math.hypot(dx, dz);
      if (far > 90 || (far > 35 && dx * this.facing.x + dz * this.facing.z < 0)) p.vanish();
    }
  }

  reset(): void {
    for (const p of this.all) if (p.active) p.vanish();
  }
}
