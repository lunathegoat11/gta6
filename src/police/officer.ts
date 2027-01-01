import RAPIER from '@dimforge/rapier3d-compat';
import { MathUtils, Vector3 } from 'three';
import { TICK, groups } from '../core/physics';
import { SPECIAL } from '../people/looks';
import { clearest } from '../people/person';
import { Player, type Command } from '../player/player';
import type { TrafficCar } from '../traffic/trafficCar';
import { SOLID } from '../world/solids';
import { towards, type Room } from '../world/ways';
import { detour } from './detour';
import { route } from './streets';

const THINK_EVERY = 7;
const RAISE = 5; // how fast a gun comes up, per second
const NEAR = 2.4; // closer than this they grab instead of shooting
const RANGE = 34;
const LYING_FOR = 14; // seconds an officer who is out stays on the ground
const FAR_AWAY = new Vector3(0, 0.2, 0);

/** hunt: after the player. search: looking around where they lost them. leave: job done, back to the car. */
export type Duty = 'hunt' | 'search' | 'leave';

/** True if no building stands between two points. */
export function clearLine(world: RAPIER.World, a: Vector3, b: Vector3, height = 1.4): boolean {
  const [x, y, z] = [b.x - a.x, b.y - a.y, b.z - a.z];
  const far = Math.hypot(x, y, z) || 1;
  const ray = new RAPIER.Ray({ x: a.x, y: a.y + height, z: a.z }, { x: x / far, y: y / far, z: z / far });
  return !world.castRay(ray, far, true, undefined, groups(0xffff, SOLID));
}

/** A police officer on foot. Falls, staggers and gets up like anyone else. */
export class Officer {
  active = false;
  readonly body: Player;
  readonly command: Command = { x: 0, z: 0, run: false };
  duty: Duty = 'hunt';
  /** The car they came in. */
  car: TrafficCar | null = null;
  /** Sees the player right now. */
  sees = false;
  /** Seconds since they got out. */
  age = 0;
  face = 0;
  /** Special unit: rifle, armor, and quicker on the trigger. */
  swat = false;
  /** They pull the trigger this tick. */
  fires = false;
  private down = 0;
  private trigger = 0;
  private ticks: number;
  private way = new Vector3();
  private spot = new Vector3();
  private step = new Vector3();
  /** Walking around something in the way: seconds left, which side, and how often it has happened in a row. */
  private around = 0;
  private side = 1;
  private tries = 0;
  /** Worked out step by step after being stuck for a while. */
  private path: Vector3[] = [];
  /** The nearest they have been to where they are going, and how long ago. */
  private closest = Infinity;
  private sinceCloser = 0;
  /** Where they were when they last got anywhere, and how long ago. */
  private mark = new Vector3();
  private idle = 0;
  private lost = 0;

  constructor(private world: RAPIER.World, private number: number, private rooms: readonly Room[] = []) {
    this.body = new Player(world, FAR_AWAY);
    this.body.hide();
    this.ticks = number * 3;
  }

  appear(car: TrafficCar, at: Vector3, swat = false): void {
    this.swat = swat;
    this.body.gun = swat ? 'rifle' : 'pistol';
    this.active = true;
    this.car = car;
    this.duty = 'hunt';
    this.age = this.down = this.lost = 0;
    this.path.length = this.sinceCloser = 0;
    this.closest = Infinity;
    this.trigger = -0.5;
    this.face = this.number + (swat ? SPECIAL : 0);
    this.sees = false;
    this.body.health = 1;
    this.body.wounds.length = 0;
    this.body.aiming = 0;
    this.body.placeAt(at);
    this.body.heading = Math.atan2(at.x - car.position.x, at.z - car.position.z);
  }

  vanish(): void {
    this.active = this.fires = this.sees = false;
    this.car = null;
    this.body.placeAt(FAR_AWAY);
    this.body.hide();
  }

  /** On their feet and able to do something about it. */
  get able(): boolean {
    return this.active && this.body.posture === 'up' && this.body.flinch > 0.5;
  }

  /**
   * One physics tick. goal is where they want to be; target is the player if in sight and on foot or in a car;
   * armed says whether they may shoot. haste is seconds between shots.
   */
  tick(goal: Vector3, target: Vector3 | null, armed: boolean, haste: number): void {
    const { body, command } = this;
    this.ticks++;
    this.age += TICK;
    this.fires = false;
    command.x = command.z = 0;
    command.run = false;
    body.armed = armed;
    if (body.posture === 'out') {
      this.down += TICK;
      body.previous.copy(body.feet);
      body.previousRotation.copy(body.rotation);
      if (this.down > LYING_FOR) this.vanish();
      return;
    }
    if (body.posture !== 'up') {
      body.aiming = 0;
      body.tick(command);
      return;
    }
    const far = goal.distanceTo(body.feet);
    const shoot = armed && target !== null && this.sees && far > NEAR && far < RANGE && body.flinch > 0.5;
    body.aiming = MathUtils.clamp(body.aiming + (shoot ? RAISE : -RAISE) * TICK, 0, 1);
    body.stance = 'easy';
    if (shoot) {
      body.turnTo(Math.atan2(target!.x - body.feet.x, target!.z - body.feet.z));
      if (body.aiming === 1) this.trigger += TICK;
      if (this.trigger > (this.swat ? haste * 0.42 : haste)) {
        this.trigger = -(this.number % 3) * 0.12;
        this.fires = true;
      }
      // From far off they walk closer while they shoot.
      if (far > 13) this.go(goal, false);
    } else {
      this.trigger = Math.min(this.trigger, 0);
      if (this.duty === 'search' && far < 3) {
        body.stance = 'look';
        this.lost += TICK;
        body.turnTo(body.heading + Math.sin(this.lost * 0.9 + this.number) * 0.6);
      } else if (far > (this.duty === 'hunt' ? 0.8 : 1.6)) this.go(goal, this.duty === 'hunt' || far > 12);
    }
    body.tick(command);
  }

  /** Walks or runs toward a goal: straight if nothing is in the way, else along the streets. */
  private go(target: Vector3, run: boolean): void {
    const { body: { feet }, command, world } = this;
    const goal = towards(this.rooms, feet, target, this.step);
    this.idle += TICK;
    if (feet.distanceTo(this.mark) > 0.7) {
      this.mark.copy(feet);
      this.idle = 0;
      if (this.around <= 0) this.tries = Math.max(0, this.tries - 0.12);
    }
    // Held up, by a row of parked cars for example: along it, first one way, then the other, further each time.
    if (this.idle > 0.9) {
      this.idle = 0;
      this.tries = Math.min(5, this.tries + 1);
      this.side = -this.side;
      this.around = 0.7 + this.tries * 0.75;
    }
    // Shuffling to and fro is not getting anywhere either.
    const left = feet.distanceTo(goal);
    this.sinceCloser += TICK;
    if (left < this.closest - 0.6 || left > this.closest + 9) [this.closest, this.sinceCloser] = [left, 0];
    if (this.sinceCloser > 2.5 && left < 24) {
      this.sinceCloser = 0;
      this.closest = left;
      this.path = detour(world, feet, goal);
      this.around = 0;
    }
    while (this.path.length && Math.hypot(this.path[0]!.x - feet.x, this.path[0]!.z - feet.z) < 0.45) this.path.shift();
    if (this.path.length) {
      const next = this.path[0]!;
      this.way.set(next.x - feet.x, 0, next.z - feet.z).normalize();
      command.x = this.way.x;
      command.z = this.way.z;
      command.run = run && this.path.length > 4;
      return;
    }
    this.around -= TICK;
    if (this.around > 0) {
      const [x, z] = [goal.x - feet.x, goal.z - feet.z];
      if (this.ticks % THINK_EVERY === 0) clearest(world, feet, z * this.side + x * 0.12, -x * this.side + z * 0.12, this.way);
    } else if (this.ticks % THINK_EVERY === 0 || this.way.lengthSq() === 0) {
      this.spot.copy(goal);
      if (feet.distanceTo(goal) > 5 && !clearLine(world, feet, goal, 0.9)) {
        const way = route(feet, goal);
        // Corners already behind them don't count.
        this.spot.copy(way.find((w) => Math.hypot(w.x - feet.x, w.z - feet.z) > 7) ?? goal);
      }
      clearest(world, feet, this.spot.x - feet.x, this.spot.z - feet.z, this.way);
    }
    // Slow for the last steps, or they would run past.
    const near = Math.min(1, feet.distanceTo(target) / 0.9);
    command.x = this.way.x * near;
    command.z = this.way.z * near;
    command.run = run;
  }
}
