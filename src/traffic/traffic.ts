import type RAPIER from '@dimforge/rapier3d-compat';
import { Vector3, type Camera } from 'three';
import { TICK } from '../core/physics';
import type { Player } from '../player/player';
import type { Car } from '../vehicle/car';
import type { Props } from '../world/props';
import { Random } from '../world/random';
import { layOutRoads, type Spot, type Track } from './roads';
import { createSignals, type Signal } from './signals';
import { TrafficCar, type CarKind, type Obstacle } from './trafficCar';

const LOOK_EVERY = 6; // ticks between one driver's looks at the road
const FLEET: CarKind[] = ['sedan', 'cab', 'sedan', 'van', 'sedan', 'cab'];
const spot: Spot = { x: 0, z: 0, dx: 0, dz: 0 };

/** A traffic car was hit this tick. */
export interface TrafficCrash {
  point: Vector3;
  direction: Vector3;
  velocity: Vector3;
  strength: number;
}

/** All cars driven by the game, the lights they obey, and what they can see. */
export class Traffic {
  readonly cars: TrafficCar[] = [];
  readonly signals: Signal[] = createSignals();
  /** Emptied at the start of each tick. */
  readonly crashes: TrafficCrash[] = [];
  readonly lanes: Track[];
  private tracks: Track[];
  private rnd = new Random(505);
  private obstacles: Obstacle[] = [];
  private count = 0;
  private ticks = 0;
  private sinceTidy = 0;
  private facing = new Vector3();

  constructor(world: RAPIER.World, private player: Player, private playerCar: Car, private props: Props, size = 24) {
    ({ lanes: this.lanes, tracks: this.tracks } = layOutRoads(this.signals));
    for (let i = 0; i < size; i++) {
      const car = new TrafficCar(world, FLEET[i % FLEET.length]!, this.rnd);
      this.listObstacles(true);
      const place = this.freeSpot(() => true);
      if (!place) {
        world.removeRigidBody(car.body);
        break;
      }
      car.place(place.track, place.s, place.track.limit * 0.7);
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
      this.crashes.push({
        point: car.position.clone().addScaledVector(car.hitFrom, -1.4).setY(car.position.y + 0.6),
        direction: car.hitFrom.clone(), velocity: car.velocity.clone(), strength: car.hit,
      });
    }
  }

  private add(
    x: number, z: number, r: number, v: { x: number; z: number } | null, owner: object | null, dead: boolean, soon = 0,
  ): void {
    const o = (this.obstacles[this.count] ??= {
      x: 0, z: 0, r: 0, vx: 0, vz: 0, fromX: 0, fromZ: 0, owner: null, dead: false,
    });
    this.count++;
    o.vx = v?.x ?? 0;
    o.vz = v?.z ?? 0;
    o.x = x + o.vx * soon;
    o.z = z + o.vz * soon;
    o.fromX = x;
    o.fromZ = z;
    o.r = r;
    o.owner = owner;
    o.dead = dead;
  }

  /** Everything a driver could run into, as circles on the ground. */
  private listObstacles(driving: boolean): void {
    this.count = 0;
    for (const c of this.cars) {
      const own = c.state === 'driving' || c.state === 'backing';
      const r = c.halfWidth + 0.05;
      const end = c.halfLength - r;
      for (const f of [-end, 0, end]) {
        this.add(c.position.x + c.forward.x * f, c.position.z + c.forward.z * f, r, c.velocity, c, !own);
      }
      if (!own && c.velocity.length() > 2) this.add(c.position.x, c.position.z, r, c.velocity, c, true, 0.5);
    }
    const { playerCar: mine, player } = this;
    const parked = mine.velocity.length() < 0.5;
    for (const f of [-1.2, 0, 1.2]) {
      this.add(mine.position.x + mine.forward.x * f, mine.position.z + mine.forward.z * f, 0.95, mine.velocity, mine, parked);
    }
    // Where the player is about to be counts too, so drivers brake for a car cutting across.
    if (!parked) for (const soon of [0.4, 0.8]) {
      this.add(mine.position.x, mine.position.z, 0.95, mine.velocity, mine, false, soon);
    }
    if (!driving) {
      const v = player.posture === 'down' ? player.tumble.velocity : player.velocity;
      this.add(player.feet.x, player.feet.z, 0.45, v, player, false);
      this.add(player.feet.x, player.feet.z, 0.45, v, player, false, 0.6);
    }
    for (const f of this.props.footprints()) this.add(f.x, f.z, f.r, null, null, true);
  }

  /** A traffic car running into the player on foot this tick, if any. */
  hitting(player: Player): TrafficCar | null {
    for (const car of this.cars) {
      const speed = Math.hypot(car.velocity.x, car.velocity.z);
      if (speed < 2.5) continue;
      const x = player.feet.x - car.position.x;
      const z = player.feet.z - car.position.z;
      if (Math.abs(player.feet.y - car.position.y) > 1.1) continue; // jumped clear, or standing on it
      const along = x * car.forward.x + z * car.forward.z;
      const across = x * car.forward.z - z * car.forward.x;
      if (Math.abs(across) > car.halfWidth + 0.3 || Math.abs(along) > car.halfLength + 0.35 + speed * TICK) continue;
      if (x * car.velocity.x + z * car.velocity.z > 0) return car;
    }
    return null;
  }

  /** Room for one more car on a random lane that passes the test. */
  private freeSpot(allowed: (x: number, z: number) => boolean): { track: Track; s: number } | null {
    for (let attempt = 0; attempt < 40; attempt++) {
      const track = this.rnd.pick(this.lanes);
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
    const car = this.cars.find((c) => (c.state === 'wrecked' || c.stuckFor > 25) && unseen(c.position.x, c.position.z));
    if (car) this.replace(car, unseen);
  }

  /** Puts every wreck back on the road at once. */
  reset(): void {
    for (const car of this.cars) if (car.state !== 'driving') this.replace(car, () => true);
  }

  private replace(car: TrafficCar, allowed: (x: number, z: number) => boolean): void {
    const place = this.freeSpot(allowed);
    if (!place) return;
    car.place(place.track, place.s, place.track.limit * 0.6);
    this.add(car.position.x, car.position.z, 2.5, car.velocity, car, false);
  }
}
