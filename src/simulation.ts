import type RAPIER from '@dimforge/rapier3d-compat';
import { Vector3, type InstancedMesh } from 'three';
import { TICK } from './core/physics';
import { Crowd } from './people/crowd';
import { People } from './people/people';
import { inReach, type Alarm, type Hazard, type Person } from './people/person';
import { PATROLS, Police } from './police/police';
import { Player, RADIUS, type Command } from './player/player';
import { Traffic, runsInto, type ParkedPlan } from './traffic/traffic';
import type { TrafficCar } from './traffic/trafficCar';
import { clearLine } from './police/officer';
import { distanceTo, exitBeside } from './vehicle/beside';
import { Car, RIDE, ROLLING, type Pedals } from './vehicle/car';
import type { Ride } from './vehicle/ride';
import { Props, type PropPlan } from './world/props';
import { Random } from './world/random';
import type { ShapeBatch } from './world/shapeBatch';

const DOOR_REACH = 1.9; // how close to a car's side you must be to get in
const EXIT_SPEED = 3; // faster than this, getting out means bailing out
const GRAB_SPEED = 4; // the fastest a car may go for someone to get its door open
const PULL_AT = 0.45; // seconds into a theft when the driver comes out
const EMPTY_CAR = 0.4; // seconds it takes to get into one nobody sits in
const FULL_CAR = 1.05;
const BLAST = 11; // metres an explosion reaches
const FIST = 0.19; // health a punch costs
const STRANGER_FIST = 0.1; // and one the player takes
const WITNESS = 22; // metres from which someone sees a punch and calls it in
const CROWD = 16;
const STILL: Command = { x: 0, z: 0, run: false };
const PRECINCT = new Vector3(-61, 0.2, 25); // where the player walks free after an arrest

export interface Plan { props: PropPlan[]; parked: ParkedPlan[] }

interface Theft { target: TrafficCar; time: number; from: Vector3; door: Vector3; side: number; occupied: boolean }

/** Everything that happens on the street, with no drawing. The game and the tests run the same one. */
export class Simulation {
  readonly props: Props;
  readonly player: Player;
  readonly car: Car;
  readonly traffic: Traffic;
  readonly people: People;
  /** Pedestrians. */
  readonly crowd: Crowd;
  /** Wanted level and the chasing police cars. */
  readonly police: Police;
  /** Everyone on foot but the player, whether they are out right now or not. */
  readonly everyone: Person[];
  /** Punches that landed this tick: where, and on whom. */
  readonly punches: { at: Vector3; on: Player }[] = [];
  private cars: Hazard[];
  private sinceAssault = 60;
  driving = false;
  /** Explosions this tick, at road level. */
  readonly blasts: { at: Vector3; ride: Ride }[] = [];
  /** Where blood goes on the ground this tick, and how big. */
  readonly spills: { at: Vector3; size: number }[] = [];
  /** Velocity of a car that ran the player over this tick. */
  struckBy: Vector3 | null = null;
  /** The car the player is climbing into. */
  theft: Theft | null = null;
  private own: Ride;
  private push = new Vector3();

  constructor(
    readonly world: RAPIER.World, plan: Plan, private place: { spawn: Vector3; car: { x: number; z: number; heading: number } },
    { size = 24, meshes }: { size?: number; meshes?: Map<ShapeBatch, InstancedMesh[]> } = {},
  ) {
    this.props = new Props(world, plan.props, meshes);
    this.player = new Player(world, place.spawn);
    this.car = new Car(world, place.car.x, place.car.z, place.car.heading);
    this.own = this.car.ride;
    this.traffic = new Traffic(world, this.player, this.car, this.props, size, plan.parked, PATROLS);
    this.people = new People(world, this.traffic);
    this.crowd = new Crowd(world, CROWD, new Random(4242), this.player.feet);
    this.everyone = [...this.people.all, ...this.crowd.all];
    this.cars = [this.car, ...this.traffic.cars];
    this.police = new Police(world, this.traffic, new Random(911));
  }

  /** The car whose door the player can reach, or null. */
  carInReach(): Car | TrafficCar | null {
    const { player, car } = this;
    if (this.driving || this.theft || player.posture !== 'up') return null;
    let nearest = DOOR_REACH;
    let found: Car | TrafficCar | null = null;
    const consider = (c: Car | TrafficCar, road: number, upright: boolean) => {
      if (c.ride.burnt || c.ride.burning || !upright || c.velocity.length() > GRAB_SPEED || Math.abs(player.feet.y - road) > 1.6) return;
      const d = distanceTo(c.position, c.forward, c.halfWidth, c.halfLength, player.feet);
      if (d >= nearest) return;
      nearest = d;
      found = c;
    };
    consider(car, car.position.y - RIDE, true);
    for (const c of this.traffic.cars) consider(c, c.position.y, c.upright > 0.8);
    return found;
  }

  /** Gets into the car in reach: at once if it is the player's, else by stealing it. */
  enter(pedals: Pedals): void {
    const target = this.carInReach();
    if (!target) return;
    if (target === this.car) return this.sitDown(pedals);
    const t = target as TrafficCar;
    const { player } = this;
    // From whichever side the player stands on.
    const side = (player.feet.x - t.position.x) * t.forward.z - (player.feet.z - t.position.z) * t.forward.x < 0 ? -1 : 1;
    const heading = Math.atan2(t.forward.x, t.forward.z);
    const middle = t.position.clone().setY(t.position.y + RIDE);
    const door = exitBeside(this.world, t.body, middle, heading, t.halfWidth, t.halfLength, player.shape, player.centreHeight, side)
      ?? player.feet.clone();
    t.hold();
    this.theft = { target: t, time: 0, from: player.feet.clone(), door, side, occupied: t.ride.occupant !== null };
  }

  private tickTheft(theft: Theft, pedals: Pedals): void {
    const { player } = this;
    const { target, from, door } = theft;
    const before = theft.time;
    theft.time += TICK;
    const way = Math.min(1, theft.time / 0.35);
    const ease = way * way * (3 - 2 * way);
    player.slideTo(from.x + (door.x - from.x) * ease, from.y + (door.y - from.y) * ease, from.z + (door.z - from.z) * ease);
    if (way === 1) {
      // Standing still, but turned to the car.
      player.velocity.copy(target.position).sub(player.feet).setY(0).normalize();
      player.turnTo(Math.atan2(player.velocity.x, player.velocity.z));
      player.actual.set(0, 0);
    }
    player.reaching = ease;
    if (theft.occupied && before < PULL_AT && theft.time >= PULL_AT && !this.people.leave(target, true, theft.side)) {
      target.ride.occupant = null; // boxed in: they slip out the other side unseen
    }
    if (theft.time < (theft.occupied ? FULL_CAR : EMPTY_CAR)) return;
    this.theft = null;
    // The driver always tells. An empty car is only missed if someone saw it go.
    if (theft.occupied || this.witnessed(target.position)) this.police.report('theft', target.position, target.ride);
    this.swapWith(target);
    this.sitDown(pedals);
  }

  /** The player's car becomes the other one, and the one they had is left standing where it was. */
  private swapWith(t: TrafficCar): void {
    const { car } = this;
    const [mine, theirs] = [car.ride, t.ride];
    const up = new Vector3(0, RIDE, 0).applyQuaternion(car.rotation);
    const left = { at: car.position.clone().sub(up), turn: car.rotation.clone(), v: car.velocity.clone() };
    const taken = { at: t.position.clone(), turn: t.rotation.clone(), v: t.velocity.clone() };
    taken.at.add(new Vector3(0, RIDE, 0).applyQuaternion(taken.turn));
    t.refit(mine);
    t.park(left.at, left.turn, left.v);
    car.refit(theirs);
    car.setPose(taken.at, taken.turn, taken.v);
  }

  private sitDown(pedals: Pedals): void {
    this.driving = true;
    this.player.hide();
    this.car.driver = pedals;
    this.car.ride.occupant = 'player';
  }

  /** Gets out, or jumps out if the car is moving. */
  leave(): 'blocked' | 'out' | 'bailed' {
    const { car, player } = this;
    const spot = car.findExit(player.shape, player.centreHeight);
    if (!spot) return 'blocked';
    this.driving = false;
    car.ride.occupant = null;
    if (car.velocity.length() <= EXIT_SPEED) {
      car.driver = null;
      player.placeAt(spot);
      return 'out';
    }
    // Thrown clear to the side; the car rolls on without a driver.
    car.driver = ROLLING;
    const jump = spot.clone().sub(car.position).setY(0).normalize().multiplyScalar(2.6);
    jump.addScaledVector(car.velocity, 0.92).setY(Math.max(1.6, car.velocity.y));
    player.bailOut(spot, jump);
    return 'bailed';
  }

  /** Puts the street back as it was. On foot, the player's first car comes back to the curb too. */
  reset(): void {
    const { car, player, place } = this;
    this.theft = null;
    this.people.reset();
    this.crowd.reset(this.player.feet);
    this.police.reset();
    if (!this.driving && Math.hypot(player.feet.x - place.car.x, player.feet.z - place.car.z) > 3) {
      const old = this.traffic.cars.find((c) => c.ride === this.own);
      if (old) this.swapWith(old);
      car.driver = null;
      car.placeAt(place.car.x, 1, place.car.z, place.car.heading);
    }
    this.traffic.reset();
    this.props.reset(this.driving ? [car.position] : [car.position, player.feet]);
  }

  /** One physics tick. */
  tick(command: Command, pedals: Pedals): void {
    const { player, car, props, traffic, people, world } = this;
    this.blasts.length = 0;
    this.spills.length = 0;
    this.struckBy = null;
    if (this.police.busted > 0) player.tick(STILL);
    else if (this.theft) this.tickTheft(this.theft, pedals);
    else if (!this.driving) player.tick(command);
    player.recover();
    if (car.driver === ROLLING && car.velocity.length() < 1) car.driver = null;
    car.tick();
    props.tick(car);
    traffic.walkers.length = 0;
    for (const { active, body } of [...this.everyone, ...this.police.officers]) if (active && body.posture === 'up') traffic.walkers.push(body);
    traffic.tick(this.driving);
    this.meet();
    const street = { world, cars: this.cars, player, onFoot: !this.driving };
    people.tick(street);
    this.crowd.tick(street);
    this.throwPunches();
    this.runDown();
    this.enforce();
    if (!this.driving && player.posture !== 'down' && player.posture !== 'out') {
      const runner = traffic.hitting(player);
      if (runner) {
        this.theft = null;
        this.struckBy = runner.velocity.clone();
        if (runner.velocity.length() > 6) this.spills.push({ at: player.feet.clone(), size: 0.9 });
        player.struck(runner.velocity);
      }
    }
    if (car.exploded) this.explode(car);
    for (const c of traffic.cars) if (c.exploded) this.explode(c);
    world.step();
    car.read();
    props.read();
    traffic.read();
    const worst = Math.max(0, ...car.impacts.map((i) => i.strength), ...traffic.crashes.map((c) => c.strength));
    if (worst > 5) this.alarm('crash', (traffic.crashes[0]?.point ?? car.position).clone());
  }

  /** Lets everyone within sight or earshot know that something happened. Gunshots will come through here too. */
  alarm(kind: Alarm['kind'], at: Vector3): void {
    for (const p of this.everyone) p.notice({ kind, at });
  }

  /** People don't walk through each other. Those who are walked into notice. */
  private meet(): void {
    const { player } = this;
    const up = this.everyone.filter((p) => p.active && p.body.posture === 'up');
    for (const o of this.police.officers) {
      if (!o.active || o.body.posture !== 'up') continue;
      for (const q of this.police.officers) if (q !== o && q.active && q.body.posture === 'up') this.apart(o.body, q.body, 0.5);
      for (const p of up) this.apart(o.body, p.body, 0.9);
      if (!this.driving && player.posture === 'up') this.apart(player, o.body, 0.5);
    }
    for (let i = 0; i < up.length; i++) {
      for (let j = i + 1; j < up.length; j++) this.apart(up[i]!.body, up[j]!.body, 0.5);
      const p = up[i]!;
      if (this.driving || player.posture !== 'up') continue;
      const speed = player.closing(p.body.feet);
      if (this.apart(player, p.body, 0.7) && speed > 1.2) p.bumped(player, speed);
    }
  }

  /** Pushes two people apart if they stand in the same place. share is how much of it b gives way. */
  private apart(a: Player, b: Player, share: number): boolean {
    const x = b.feet.x - a.feet.x;
    const z = b.feet.z - a.feet.z;
    const far = Math.hypot(x, z);
    const close = RADIUS * 2 + 0.02;
    if (far >= close || Math.abs(a.feet.y - b.feet.y) > 1.2) return false;
    const [dx, dz] = far > 0.01 ? [x / far, z / far] : [1, 0];
    const push = (close - far) * 0.6;
    a.shove.x -= dx * push * (1 - share);
    a.shove.z -= dz * push * (1 - share);
    b.shove.x += dx * push * share;
    b.shove.z += dz * push * share;
    return true;
  }

  private throwPunches(): void {
    const { player } = this;
    this.punches.length = 0;
    this.sinceAssault += TICK;
    const bodies = this.everyone.filter((p) => p.active).map((p) => p.body);
    const officers = this.police.officers.filter((o) => o.active);
    if (!this.driving && player.landing) {
      const hit = inReach(player, [...bodies, ...officers.map((o) => o.body)]);
      if (hit && officers.some((o) => o.body === hit)) {
        this.land(player, hit);
        const push = hit.feet.clone().sub(player.feet).setY(0).normalize();
        if (hit.health < 0.62) hit.knockDown(push.multiplyScalar(2.6).setY(1.8), FIST);
        else hit.stagger(push.multiplyScalar(2.2), FIST);
        this.police.report('hit an officer', player.feet);
        this.alarm('brawl', hit.feet.clone());
      }
      const target = hit && this.everyone.find((p) => p.body === hit);
      if (target) {
        this.land(player, hit);
        target.punched(player, FIST);
        this.alarm('brawl', hit.feet.clone());
        const seen = this.everyone.some((p) => p !== target && p.active && p.body.posture === 'up' && p.body.feet.distanceTo(hit.feet) < WITNESS);
        if (seen && this.sinceAssault > 12) {
          this.sinceAssault = 0;
          this.police.report('assault', player.feet);
        }
      }
    }
    for (const p of this.everyone) {
      if (!p.active || !p.body.landing || !p.foe) continue;
      if (this.driving && p.foe === player) continue;
      if (inReach(p.body, [p.foe]) !== p.foe) continue;
      this.land(p.body, p.foe);
      const push = p.foe.feet.clone().sub(p.body.feet).setY(0).normalize();
      if (p.foe.health <= STRANGER_FIST) p.foe.knockDown(push.multiplyScalar(2.4).setY(1.8), 1);
      else p.foe.stagger(push.multiplyScalar(1.5), STRANGER_FIST);
      if (p.foe === player) this.theft = null;
    }
  }

  private land(from: Player, on: Player): void {
    const at = from.feet.clone().lerp(on.feet, 0.7);
    at.y += 1.45;
    this.punches.push({ at, on });
  }

  /** Cars run people over. If it was the player at the wheel, that is a crime. */
  private runDown(): void {
    const { car, traffic, driving } = this;
    for (const p of this.everyone) {
      const { body } = p;
      if (!p.active || body.posture === 'down' || body.posture === 'out') continue;
      const mine = runsInto(car, car.position.y - RIDE, body.feet);
      const by = mine ? car : traffic.hitting(body);
      if (!by) continue;
      this.spills.push({ at: body.feet.clone(), size: 1.1 });
      body.struck(by.velocity);
      p.toppled(by.position);
      this.alarm('crash', body.feet.clone());
      if (mine && driving) this.police.report('ran over', body.feet, car.ride);
    }
    for (const { active, body } of this.police.officers) {
      if (!active || body.posture === 'down' || body.posture === 'out') continue;
      const mine = runsInto(car, car.position.y - RIDE, body.feet);
      const by = mine ? car : traffic.hitting(body);
      if (!by) continue;
      this.spills.push({ at: body.feet.clone(), size: 1.1 });
      body.struck(by.velocity);
      if (mine && driving) this.police.report('hit an officer', body.feet, car.ride);
    }
  }

  /** Someone on their feet with a clear view of a place. */
  private witnessed(at: Vector3): boolean {
    return this.everyone.some((p) => p.active && p.body.posture === 'up' && p.body.feet.distanceTo(at) < WITNESS * 1.4 && clearLine(this.world, p.body.feet, at));
  }

  /** The police do their part, and what they do to the player happens. */
  private enforce(): void {
    const { police, player, car, world, driving } = this;
    if (driving) {
      for (const c of this.traffic.patrols) {
        if (c.hit > 3 && car.impacts.length > 0 && c.position.distanceTo(car.position) < 6 && car.speed > 6) police.report('hit a patrol car', car.position, car.ride);
      }
    }
    police.tick({ world, player, car, driving });
    if (police.shots.length) this.alarm('gunshot', police.shots[0]!.from.clone());
    if (police.pulls && this.driving) {
      // Out of the car and onto the road.
      const spot = exitBeside(world, car.body, car.position, car.heading, car.halfWidth, car.halfLength, player.shape, player.centreHeight, police.pulls.side);
      if (spot) {
        this.driving = false;
        car.driver = null;
        car.ride.occupant = null;
        player.bailOut(spot, spot.clone().sub(car.position).setY(0).normalize().multiplyScalar(2.2).setY(1.4));
      }
    }
    if (police.released) {
      this.theft = null;
      player.placeAt(PRECINCT);
      player.health = 1;
      player.heading = Math.PI / 2;
    }
  }

  /** Throws and hurts everything near a car that blew up. */
  private explode(source: Car | TrafficCar): void {
    const { player, car, traffic, props } = this;
    const at = source.position.clone();
    if (source === car) at.y -= RIDE;
    this.blasts.push({ at, ride: source.ride });
    if (source === car && this.driving) {
      // Too late to get out.
      this.driving = false;
      car.driver = null;
      player.placeAt(at.clone().setY(at.y + 1.2));
      player.knockDown(new Vector3(car.velocity.x, 9, car.velocity.z), 1);
    }
    source.ride.occupant = null;
    const shove = (to: Vector3, most: number): number => {
      this.push.copy(to).sub(at).setY(0);
      const far = this.push.length();
      const force = Math.max(0, 1 - far / BLAST);
      if (far > 0.1) this.push.multiplyScalar((force * most) / far);
      this.push.y = force * most * 0.55;
      return force;
    };
    for (const c of [car, ...traffic.cars]) {
      if (c === source) {
        c.blast(this.push.set(0, 5.5, 0), 1);
        // Never straight up: one corner goes first.
        c.body.setAngvel({ x: 1.6, y: 0.5, z: 1.1 }, true);
        continue;
      }
      const force = shove(c.position, 8);
      if (force > 0) c.blast(this.push, force * 0.75);
    }
    props.blast(at, BLAST);
    this.alarm('blast', at);
    const everyone = [...this.everyone, ...this.police.officers].filter((p) => p.active).map((p) => p.body);
    if (!this.driving) everyone.push(player);
    for (const p of everyone) {
      if (p.posture === 'down' || p.posture === 'out') continue;
      const force = shove(p.feet, 12);
      if (force <= 0) continue;
      if (p === player) this.theft = null;
      p.knockDown(this.push.clone().setY(2 + force * 5), force * 1.1);
    }
  }
}
