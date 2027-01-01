import type RAPIER from '@dimforge/rapier3d-compat';
import { Vector3, type Camera } from 'three';
import { TICK } from '../core/physics';
import type { Player } from '../player/player';
import type { Car } from '../vehicle/car';
import type { Props } from '../world/props';
import { Random } from '../world/random';
import { layOutRoads, type Spot, type Track } from './roads';
import { createSignals, type Signal } from './signals';
import { distanceTo, edgeToward } from '../vehicle/beside';
import { Ride, TAXI, type CarKind } from '../vehicle/ride';
import { TrafficCar, type Obstacle } from './trafficCar';

const LOOK_EVERY = 6; // ticks between one driver's looks at the road
const FLEET: CarKind[] = ['sedan', 'cab', 'suv', 'van', 'sedan', 'cab', 'coupe', 'sedan', 'suv', 'cab', 'sport', 'sedan'];
const PAINT = [0x1c3554, 0x6e1512, 0xb4b8bc, 0x101214, 0x2c3a33, 0xd8d8d4, 0x4c5158];
const LEFT_FOR = 60; // seconds before a car the player abandoned may disappear
const ON_HIGHWAY = 14;
const spot: Spot = { x: 0, z: 0, dx: 0, dz: 0 };

/** A car along the curb as the city builder describes it. */
export interface ParkedPlan { x: number; z: number; heading: number; kind: CarKind; color: number }

/** Anyone on foot whom drivers should look out for. */
export interface Walker { feet: Vector3; velocity: Vector3 }

/** A traffic car was hit this tick. */
export interface TrafficCrash {
  car: TrafficCar;
  spread: number;
  point: Vector3;
  direction: Vector3;
  velocity: Vector3;
  strength: number;
}

/** All cars but the player's, moving or parked, the lights they obey, and what they can see. */
export class Traffic {
  readonly cars: TrafficCar[] = [];
  /** The police's own, also in cars. Those not on duty are out of the city. */
  readonly patrols: TrafficCar[] = [];
  readonly signals: Signal[] = createSignals();
  /** Emptied at the start of each tick. */
  readonly crashes: TrafficCrash[] = [];
  /** People other than the player who are out on the street right now. */
  readonly walkers: Walker[] = [];
  readonly lanes: Track[];
  private tracks: Track[];
  private highway: Track[];
  private rnd = new Random(505);
  private obstacles: Obstacle[] = [];
  private count = 0;
  private ticks = 0;
  private sinceTidy = 0;
  private facing = new Vector3();

  constructor(world: RAPIER.World, private player: Player, private playerCar: Car, private props: Props, size = 24, parked: readonly ParkedPlan[] = [], patrols = 0) {
    const roads = layOutRoads(this.signals);
    this.lanes = roads.lanes;
    this.highway = roads.highway;
    this.tracks = [...roads.tracks, ...roads.highway, ...roads.loops];
    const calm = new Random(99);
    parked.forEach(({ x, z, heading, kind, color }, i) => {
      const car = new TrafficCar(world, new Ride(kind, color, null, i), calm);
      car.home = { x, z, heading };
      car.goHome();
      this.cars.push(car);
    });
    for (let i = 0; i < size + (size >= 24 ? ON_HIGHWAY : 0); i++) {
      const kind = FLEET[i % FLEET.length]!;
      const color = kind === 'cab' ? TAXI : kind === 'van' ? 0xd9d8d2 : PAINT[(i * 5) % PAINT.length]!;
      const car = new TrafficCar(world, new Ride(kind, color, 'stranger', i), this.rnd);
      this.listObstacles(false);
      car.highway = i >= size;
      const place = this.freeSpot(() => true, car.highway);
      if (!place) {
        world.removeRigidBody(car.body);
        break;
      }
      car.place(place.track, place.s, place.track.limit * 0.7);
      this.cars.push(car);
    }
    this.cars.push(...this.cars.splice(0, parked.length)); // moving ones first
    for (let i = 0; i < patrols; i++) {
      const car = new TrafficCar(world, new Ride('police', 0xdfe3e8, null, i), calm);
      car.patrol = true;
      car.stow();
      this.patrols.push(car);
      this.cars.push(car);
    }
  }

  /** One physics tick, before world.step(). driving says whether the player sits in their car. */
  tick(driving: boolean): void {
    this.crashes.length = 0;
    for (const s of this.signals) s.tick();
    this.ticks++;
    this.listObstacles(driving);
    this.cars.forEach((car, i) => {
      // Drivers take turns looking, so the work is spread evenly over the ticks.
      if ((this.ticks + i) % LOOK_EVERY === 0) {
        car.look(this.obstacles, this.count, LOOK_EVERY * TICK);
        car.recover(this.tracks);
      }
      car.tick(this.obstacles, this.count);
    });
  }

  /** After world.step(). */
  read(): void {
    for (const car of this.cars) {
      car.read();
      if (car.hit < 1.8) continue;
      // If it was the player's car, that knows exactly where they touched.
      const touch = this.playerCar.impacts.find(
        (i) => distanceTo(car.position, car.forward, car.halfWidth, car.halfLength, i.point) < 0.3,
      );
      const point = touch?.point.clone()
        ?? edgeToward(car.position, car.forward, car.halfWidth, car.halfLength, car.hitFrom, -1).setY(car.position.y + 0.6);
      this.crashes.push({
        car, point, direction: car.hitFrom.clone(), velocity: car.velocity.clone(), strength: car.hit, spread: touch?.spread ?? 0.35,
      });
    }
  }

  private add(
    x: number, z: number, r: number, v: { x: number; z: number } | null, owner: object | null, dead: boolean, soon = 0, y = 0,
  ): void {
    const o = (this.obstacles[this.count] ??= {
      x: 0, y: 0, z: 0, r: 0, vx: 0, vz: 0, fromX: 0, fromZ: 0, owner: null, dead: false,
    });
    this.count++;
    o.vx = v?.x ?? 0;
    o.vz = v?.z ?? 0;
    o.x = x + o.vx * soon;
    o.z = z + o.vz * soon;
    o.fromX = x;
    o.fromZ = z;
    o.r = r;
    o.y = y;
    o.owner = owner;
    o.dead = dead;
  }

  /** Everything a driver could run into, as circles on the ground. */
  private listObstacles(driving: boolean): void {
    this.count = 0;
    for (const c of this.cars) {
      if (c.state === 'off') continue;
      const own = c.state === 'driving' || c.state === 'backing' || c.state === 'chasing';
      const r = c.halfWidth + 0.05;
      const end = c.halfLength - r;
      for (const f of [-end, 0, end]) {
        this.add(c.position.x + c.forward.x * f, c.position.z + c.forward.z * f, r, c.velocity, c, !own, 0, c.position.y);
      }
      if (!own && c.velocity.length() > 2) this.add(c.position.x, c.position.z, r, c.velocity, c, true, 0.5, c.position.y);
    }
    const { playerCar: mine, player } = this;
    const parked = mine.velocity.length() < 0.5;
    for (const f of [-1.2, 0, 1.2]) {
      this.add(mine.position.x + mine.forward.x * f, mine.position.z + mine.forward.z * f, 0.95, mine.velocity, mine, parked, 0, mine.position.y - 0.7);
    }
    // Where the player is about to be counts too, so drivers brake for a car cutting across.
    if (!parked) for (const soon of [0.4, 0.8]) {
      this.add(mine.position.x, mine.position.z, 0.95, mine.velocity, mine, false, soon, mine.position.y - 0.7);
    }
    if (!driving) {
      const v = player.posture === 'down' ? player.tumble.velocity : player.velocity;
      this.add(player.feet.x, player.feet.z, 0.45, v, player, false, 0, player.feet.y);
      this.add(player.feet.x, player.feet.z, 0.45, v, player, false, 0.6, player.feet.y);
    }
    for (const w of this.walkers) this.add(w.feet.x, w.feet.z, 0.45, w.velocity, w, false);
    for (const f of this.props.footprints()) this.add(f.x, f.z, f.r, null, null, true);
  }

  /** Whether something a car would hit lies within r of a point, not counting the car itself and one more. */
  blocked(x: number, z: number, r: number, self: object, other: object | null): boolean {
    for (let k = 0; k < this.count; k++) {
      const o = this.obstacles[k]!;
      if (o.owner === self || (other && o.owner === other)) continue;
      if ((o.x - x) ** 2 + (o.z - z) ** 2 < (o.r + r) ** 2) return true;
    }
    return false;
  }

  /** A traffic car running into someone on foot this tick, if any. */
  hitting(person: { feet: Vector3 }): TrafficCar | null {
    return this.cars.find((car) => runsInto(car, car.position.y, person.feet)) ?? null;
  }

  /** Room for one more car on a random lane that passes the test. */
  private freeSpot(allowed: (x: number, z: number) => boolean, highway = false, tries = 40): { track: Track; s: number } | null {
    for (let attempt = 0; attempt < tries; attempt++) {
      const track = this.rnd.pick(highway ? this.highway : this.lanes);
      const s = this.rnd.range(6, track.length - 12);
      const p = track.at(s, spot);
      if (!allowed(p.x, p.z)) continue;
      let clear = true;
      for (let k = 0; k < this.count && clear; k++) {
        const o = this.obstacles[k]!;
        const x = o.x - p.x;
        const z = o.z - p.z;
        const across = Math.abs(x * p.dz - z * p.dx);
        clear = across > o.r + 1.4 || Math.abs(x * p.dx + z * p.dz) > 11;
      }
      if (clear) return { track, s };
    }
    return null;
  }

  /** An empty stretch of lane at this distance from a place. */
  roomNear(at: Vector3, least: number, most: number): { x: number; z: number; heading: number } | null {
    const place = this.freeSpot((x, z) => {
      const far = Math.hypot(x - at.x, z - at.z);
      return far > least && far < most && Math.abs(x) < 200;
    }, false, 400);
    if (!place) return null;
    const p = place.track.at(place.s, spot);
    // Close to the right-hand side, out of most people's way.
    return { x: p.x - p.dz * 0.9, z: p.z + p.dx * 0.9, heading: Math.atan2(p.dx, p.dz) };
  }

  /**
   * Once in a while, moves wrecks and hopelessly stuck cars back into traffic, but only where the
   * player can't see either the old place or the new one.
   */
  tidy(camera: Camera, dt: number): void {
    this.sinceTidy += dt;
    if (this.sinceTidy < 0.5) return;
    this.sinceTidy = 0;
    camera.getWorldDirection(this.facing);
    const unseen = (x: number, z: number) => {
      const dx = x - camera.position.x;
      const dz = z - camera.position.z;
      const far = Math.hypot(dx, dz);
      return far > 45 && (dx * this.facing.x + dz * this.facing.z < 0.2 * far || far > 170);
    };
    const car = this.cars.find((c) => this.outOfPlace(c) && unseen(c.position.x, c.position.z));
    if (car) this.replace(car, unseen);
  }

  /** Gone to the bottom of the river. Another one takes its place somewhere else. */
  sink(car: TrafficCar): void {
    if (car.patrol) return car.stow();
    this.replace(car, () => true);
  }

  private outOfPlace(c: TrafficCar): boolean {
    if (c.patrol) return false;
    if (c.ride.burning && !c.ride.burnt) return false;
    if (c.state === 'wrecked' || c.stuckFor > 25) return true;
    if (c.state !== 'parked') return false;
    return c.home ? Math.hypot(c.position.x - c.home.x, c.position.z - c.home.z) > 1 : c.time > LEFT_FOR;
  }

  /** Puts every wreck back on the road, and every parked car back at the curb, at once. */
  reset(): void {
    for (const car of this.cars) if (!car.patrol && (car.home || car.state !== 'driving')) this.replace(car, () => true);
  }

  private replace(car: TrafficCar, allowed: (x: number, z: number) => boolean): void {
    if (car.home) {
      const { x, z } = car.home;
      if (!allowed(x, z)) return;
      for (let k = 0; k < this.count; k++) {
        const o = this.obstacles[k]!;
        if (o.owner !== car && Math.hypot(o.x - x, o.z - z) < 2.4) return;
      }
      car.goHome();
      return;
    }
    const place = this.freeSpot(allowed, car.highway);
    if (!place) return;
    car.place(place.track, place.s, place.track.limit * 0.6);
    this.add(car.position.x, car.position.z, 2.5, car.velocity, car, false, 0, car.position.y);
  }
}

interface Moving { position: Vector3; velocity: Vector3; forward: Vector3; halfWidth: number; halfLength: number }

/** Whether a car is about to hit someone standing at feet. road is the height of its wheels. */
export function runsInto(car: Moving, road: number, feet: Vector3): boolean {
  const speed = Math.hypot(car.velocity.x, car.velocity.z);
  if (speed < 2.5) return false;
  const x = feet.x - car.position.x;
  const z = feet.z - car.position.z;
  if (Math.abs(feet.y - road) > 1.1) return false; // jumped clear, or standing on it
  const along = x * car.forward.x + z * car.forward.z;
  const across = x * car.forward.z - z * car.forward.x;
  if (Math.abs(across) > car.halfWidth + 0.3 || Math.abs(along) > car.halfLength + 0.35 + speed * TICK) return false;
  return x * car.velocity.x + z * car.velocity.z > 0;
}
