import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3, type Camera } from 'three';
import { TICK, groups } from '../core/physics';
import { Player, type Command } from '../player/player';
import { runsInto, type Traffic } from '../traffic/traffic';
import type { TrafficCar } from '../traffic/trafficCar';
import { exitBeside } from '../vehicle/beside';
import { RIDE, type Car } from '../vehicle/car';
import { PLAYER, SOLID, THIN, TRAFFIC, VEHICLE } from '../world/solids';

const THINK_EVERY = 8; // ticks between one person's looks around
const DIRECTIONS = 12;
const FEELER = 4.5; // metres they look ahead for obstacles
const FAR_AWAY = new Vector3(0, 0.2, 0);

/** A driver who is out of the car. Moves and falls exactly like the player, but runs from trouble by itself. */
export class Person {
  active = false;
  /** Picks clothes and looks; the same number as in the car they came from. */
  face = 0;
  readonly body: Player;
  readonly command: Command = { x: 0, z: 0, run: true };
  /** Seconds since they left the car. */
  time = 0;
  readonly fear = new Vector3();

  constructor(world: RAPIER.World) {
    this.body = new Player(world, FAR_AWAY);
    this.body.hide();
  }
}

/** Drivers who have left their cars, dragged out or climbing out of a wreck. */
export class People {
  readonly all: Person[];
  private ticks = 0;
  private facing = new Vector3();

  constructor(private world: RAPIER.World, private traffic: Traffic, private car: Car, size = 6) {
    this.all = Array.from({ length: size }, () => new Person(world));
  }

  /** The driver leaves the car. pulled means someone threw them out. False if there is no way out. */
  leave(car: TrafficCar, pulled: boolean, side = 1): boolean {
    const slot = this.all.find((p) => !p.active)
      ?? [...this.all].filter((p) => p.body.posture !== 'down').sort((a, b) => b.time - a.time)[0];
    if (!slot) return false;
    const { body } = slot;
    const middle = car.position.clone().setY(car.position.y + RIDE);
    const heading = Math.atan2(car.forward.x, car.forward.z);
    const spot = exitBeside(this.world, car.body, middle, heading, car.halfWidth, car.halfLength, body.shape, body.centreHeight, side);
    if (!spot) return false;
    slot.active = true;
    slot.time = 0;
    slot.face = car.ride.face;
    slot.fear.copy(car.position);
    car.ride.occupant = null;
    body.health = 1;
    if (pulled) {
      const out = spot.clone().sub(car.position).setY(0).normalize();
      body.bailOut(spot, out.multiplyScalar(2.6).setY(1.5));
    } else body.placeAt(spot);
    return true;
  }

  /** One physics tick, before world.step(). threat is whom they run from. */
  tick(threat: Vector3): void {
    this.ticks++;
    // Nobody stays in a car that is burning or finished.
    for (const car of this.traffic.cars) {
      if (car.ride.occupant !== 'stranger' || car.velocity.lengthSq() > 4) continue;
      if (car.ride.burning || (car.state === 'wrecked' && car.time > 1.2)) this.leave(car, false);
    }
    this.traffic.walkers.length = 0;
    this.all.forEach((p, i) => {
      if (!p.active) return;
      const { body } = p;
      p.time += TICK;
      if (body.posture === 'out') {
        body.previous.copy(body.feet);
        body.previousRotation.copy(body.rotation);
        return;
      }
      if (body.posture !== 'down') {
        const { position, velocity } = this.car;
        const runner = this.traffic.hitting(body)?.velocity ?? (runsInto(this.car, position.y - RIDE, body.feet) ? velocity : null);
        if (runner) body.struck(runner);
        else this.traffic.walkers.push(body);
      }
      if (body.posture === 'up' && (this.ticks + i) % THINK_EVERY === 0) this.think(p, threat);
      body.tick(p.command);
    });
  }

  /** Picks the clearest way that leads away from whatever frightened them. */
  private think(p: Person, threat: Vector3): void {
    const { feet } = p.body;
    if (threat.distanceTo(feet) < 45) p.fear.copy(threat);
    const ax = feet.x - p.fear.x;
    const az = feet.z - p.fear.z;
    const far = Math.hypot(ax, az) || 1;
    let best = -Infinity;
    let bestX = 0;
    let bestZ = 0;
    const origin = { x: feet.x, y: feet.y + 0.5, z: feet.z };
    for (let i = 0; i < DIRECTIONS; i++) {
      const angle = (i / DIRECTIONS) * Math.PI * 2;
      const x = Math.sin(angle);
      const z = Math.cos(angle);
      const hit = this.world.castRay(
        new RAPIER.Ray(origin, { x, y: 0, z }), FEELER, true, undefined, groups(PLAYER, SOLID | THIN | VEHICLE | TRAFFIC),
      );
      const room = hit ? hit.timeOfImpact / FEELER : 1;
      // Holding a course is worth something, or they would dither between two equal ways.
      const score = (x * ax + z * az) / far + (x * p.command.x + z * p.command.z) * 0.5 - (1 - room) * 2.4;
      if (score <= best) continue;
      best = score;
      bestX = x;
      bestZ = z;
    }
    p.command.x = bestX;
    p.command.z = bestZ;
    p.command.run = far < 40;
  }

  /** Takes people away once they are far off and out of sight. */
  tidy(camera: Camera): void {
    camera.getWorldDirection(this.facing);
    for (const p of this.all) {
      if (!p.active || p.time < 6) continue;
      const dx = p.body.feet.x - camera.position.x;
      const dz = p.body.feet.z - camera.position.z;
      const far = Math.hypot(dx, dz);
      if (far > 90 || (far > 35 && dx * this.facing.x + dz * this.facing.z < 0)) this.remove(p);
    }
  }

  reset(): void {
    for (const p of this.all) if (p.active) this.remove(p);
  }

  private remove(p: Person): void {
    p.active = false;
    p.body.placeAt(FAR_AWAY);
    p.body.hide();
  }
}
