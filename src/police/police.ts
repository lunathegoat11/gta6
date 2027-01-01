import type RAPIER from '@dimforge/rapier3d-compat';
import { MathUtils, Vector3 } from 'three';
import { TICK } from '../core/physics';
import type { Player } from '../player/player';
import type { Traffic } from '../traffic/traffic';
import type { TrafficCar } from '../traffic/trafficCar';
import { distanceTo, exitBeside } from '../vehicle/beside';
import { RIDE, type Car } from '../vehicle/car';
import { Ride } from '../vehicle/ride';
import type { Random } from '../world/random';
import { fly, type Shot } from '../weapons/bullet';
import { Helicopter } from './helicopter';
import { Officer, clearLine } from './officer';
import { curbFor, type Room } from '../world/ways';
import { ROAD_COUNT, onRoad, route, spotOn } from './streets';
import { Wanted, type Crime } from './wanted';

export const PATROLS = 6;
const OFFICERS = 14;
/** Patrol cars on duty for each number of stars, seconds between shots, and how far shots stray, radians. */
const FORCE = [0, 2, 3, 4, 5, 6, 6];
const HASTE = [9, 9, 9, 1.15, 0.9, 0.7, 0.55];
/** Helicopters, vans of the special unit, and seconds between a gunner's bursts. */
const HELICOPTERS = [0, 0, 0, 0, 1, 2, 2];
const SWAT_VANS = [0, 0, 0, 0, 1, 2, 5];
const BURSTS = [0, 0, 0, 0, 2.6, 1.7, 1.2];
const STRAY = [0, 0, 0, 0.05, 0.042, 0.032, 0.027];
const SHOOTS_FROM = 3;
const RAMS_FROM = 3;
const WHITE = 0xdfe3e8;
const BLACK = 0x0c0d0f;
const EVERY = 3.2; // seconds between two cars joining in
const CUFFS = 1.5; // seconds of holding on to someone to arrest them
const DOOR = 1.1; // and to get them out of a car
const BUSTED = 3.6; // seconds the arrest is shown
const BULLET = 0.075; // health
const UNKNOWN_CAR = 15; // metres from which they notice who sits in a car they aren't looking for

interface Patrol {
  car: TrafficCar;
  /** Officers still inside. */
  crew: number;
  stuck: number;
  backing: number;
  /** Seconds knocked about. */
  shaken: number;
  /** Which side they pass on, and where they look when searching. */
  side: number;
  beat: Vector3;
  door: number;
  /** Out of action: wrecked, burning or taken. */
  lost: boolean;
  idle: number;
}

/** What the police need to know about the world each tick. */
export interface Scene { world: RAPIER.World; player: Player; car: Car; driving: boolean }

/** Everything the police do: who is wanted, who goes after them, and how it ends. */
export class Police {
  readonly wanted = new Wanted();
  readonly officers: Officer[];
  readonly patrols: Patrol[];
  readonly helicopters = [new Helicopter(0), new Helicopter(1)];
  /** Fired this tick. */
  readonly shots: Shot[] = [];
  /** Counts down while an arrest is on screen; 0 otherwise. */
  busted = 0;
  /** Progress of an arrest, 0 to 1. */
  cuffs = 0;
  /** Set for one tick: the player is to be pulled out of the car. */
  pulls: { side: number } | null = null;
  /** Set for one tick: the arrest is over and the player goes free. */
  released = false;
  /** Whether nobody can see a place. The game knows where the camera looks; without one, far is enough. */
  hidden: (x: number, z: number) => boolean;
  private known: Ride | null = null;
  private ticks = 0;
  private sinceCar = EVERY;
  private grip = 0;
  private at = new Vector3();
  private aim = new Vector3();
  private goal = new Vector3();

  constructor(world: RAPIER.World, private traffic: Traffic, private rnd: Random, rooms: readonly Room[] = []) {
    this.officers = Array.from({ length: OFFICERS }, (_, i) => new Officer(world, i, rooms));
    this.patrols = traffic.patrols.map((car, i) => ({
      car, crew: 0, stuck: 0, backing: 0, shaken: 0, side: i % 2 ? 1 : -1, beat: new Vector3(), door: 0, lost: false, idle: 0,
    }));
    this.hidden = (x, z) => Math.hypot(x - this.at.x, z - this.at.z) > 60;
  }

  get stars(): number {
    return this.wanted.stars;
  }

  /** Patrol cars after the player right now. */
  get cars(): TrafficCar[] {
    return this.patrols.filter((p) => this.onDuty(p)).map((p) => p.car);
  }

  private onDuty(p: Patrol): boolean {
    return p.car.state !== 'off' && !p.lost;
  }

  /** A crime somebody saw. */
  report(crime: Crime = 'other', at = this.at, ride: Ride | null = null): void {
    if (this.busted > 0) return;
    if (this.wanted.stars === 0) this.sinceCar = EVERY - 0.8;
    this.wanted.report(crime, at);
    if (ride) this.known = ride;
  }

  /** Forgets everything and sends everyone home at once. */
  reset(): void {
    this.wanted.clear();
    this.busted = this.cuffs = this.grip = 0;
    this.known = null;
    for (const o of this.officers) if (o.active) o.vanish();
    for (const h of this.helicopters) h.stow();
    for (const p of this.patrols) this.stow(p);
  }

  private stow(p: Patrol): void {
    p.car.stow();
    p.lost = false;
    p.crew = p.stuck = p.backing = p.shaken = p.idle = 0;
  }

  /** One physics tick, before world.step(). */
  tick(scene: Scene): void {
    const { player, car, driving } = scene;
    this.ticks++;
    this.shots.length = 0;
    this.pulls = null;
    this.released = false;
    this.at.copy(driving ? car.position : player.feet);
    if (driving) this.at.y -= RIDE;
    if (this.busted > 0) {
      this.busted -= TICK;
      if (this.busted <= 0) {
        this.reset();
        this.released = true;
      }
      return;
    }
    if (player.posture === 'out' && !driving) this.wanted.clear();
    const { wanted } = this;
    if (wanted.stars > 0) {
      if (this.ticks % 6 === 0) this.look(scene);
      if (this.watched) wanted.spotted(this.at);
      else wanted.hide(this.at);
      this.sinceCar += TICK;
      if (this.sinceCar > EVERY && this.cars.length < FORCE[wanted.stars]!) this.send();
    }
    for (const p of this.patrols) if (p.car.state !== 'off') this.drive(p, scene);
    this.fly(scene);
    this.command(scene);
    this.arrest(scene);
  }

  private get watched(): boolean {
    return this.eyes > 0;
  }
  private eyes = 0;

  /** Who sees the player. */
  private look({ world, car, driving }: Scene): void {
    const { at } = this;
    const strange = driving && this.known !== null && car.ride !== this.known;
    this.eyes = 0;
    const spots = (from: Vector3, dx: number, dz: number, range: number, behind: number): boolean => {
      const x = at.x - from.x;
      const z = at.z - from.z;
      const far = Math.hypot(x, z);
      if (far > (strange ? UNKNOWN_CAR : range)) return false;
      if (far > behind && (x * dx + z * dz) / far < -0.15) return false;
      return clearLine(world, from, at);
    };
    for (const p of this.patrols) {
      if (this.onDuty(p) && p.crew > 0 && spots(p.car.position, p.car.forward.x, p.car.forward.z, 85, 18)) this.eyes++;
    }
    for (const o of this.officers) {
      o.sees = o.able && spots(o.body.feet, Math.sin(o.body.heading), Math.cos(o.body.heading), 60, 10);
      if (o.sees) this.eyes++;
    }
    for (const h of this.helicopters) if (h.sees) this.eyes++;
    if (this.eyes > 0 && driving) this.known = car.ride;
    if (this.eyes > 0 && !driving) this.known = null;
  }

  /** One more car joins in, from a road nobody is looking at. */
  private send(): void {
    const p = this.patrols.find((q) => q.car.state === 'off');
    if (!p) return;
    const { rnd, wanted } = this;
    let best: { x: number; z: number; heading: number } | null = null;
    let nearest = Infinity;
    for (let i = 0; i < 24; i++) {
      const s = spotOn(rnd.int(0, ROAD_COUNT - 1), rnd.range(0.06, 0.94));
      const far = Math.hypot(s.x - wanted.last.x, s.z - wanted.last.z);
      if (far < 45 || far > nearest || !this.hidden(s.x, s.z) || this.traffic.blocked(s.x, s.z, 5, p.car, null)) continue;
      [best, nearest] = [s, far];
    }
    if (!best) return;
    this.sinceCar = 0;
    const swat = this.cars.filter((c) => c.ride.kind === 'van').length < SWAT_VANS[wanted.stars]!;
    const big = !swat && wanted.stars >= 5 && this.cars.filter((c) => c.ride.kind === 'suv').length < 2;
    const next = route(best, wanted.last)[0]!;
    if ((next.x - best.x) * Math.sin(best.heading) + (next.z - best.z) * Math.cos(best.heading) < 0) best.heading += Math.PI;
    p.car.deploy(new Ride(swat ? 'van' : big ? 'suv' : 'police', swat || big ? BLACK : WHITE, 'officer', this.ticks % 97), best.x, best.z, best.heading, 9);
    Object.assign(p, { crew: swat ? 4 : 2, stuck: 0, backing: 0, shaken: 0, door: 0, lost: false, idle: 0 });
    p.beat.copy(wanted.last);
  }

  /** Decides where one patrol car goes and how fast. */
  private drive(p: Patrol, scene: Scene): void {
    const { car } = p;
    const { wanted, at } = this;
    if (!p.lost && (car.ride.burnt || car.ride.burning || car.health < 0.12 || (car.ride.occupant !== 'officer' && p.crew > 0))) {
      p.lost = true;
      p.crew = 0;
    }
    if (p.lost) {
      p.idle += TICK;
      if (p.idle > 12 && !car.ride.burning && this.hidden(car.position.x, car.position.z)) this.stow(p);
      return;
    }
    if (car.state === 'loose') {
      p.shaken += TICK;
      if (p.shaken < 0.7 || car.velocity.length() > 3) return;
      if (car.upright < 0.85) {
        if (p.shaken > 3) p.lost = true;
        return;
      }
    }
    p.shaken = 0;
    const from = car.position;
    const target = this.goal;
    const theirs = scene.car.velocity;
    const fleeing = scene.driving && theirs.length() > 2;
    let pace: number;
    let direct = false;
    if (wanted.stars === 0) {
      // Off duty: anywhere, as long as it is away.
      if (p.crew > 0 && from.distanceTo(p.beat) < 14) this.pickBeat(p, at, 200);
      target.copy(p.beat);
      pace = p.crew > 0 ? 9 : 0;
      p.idle += TICK;
      if (p.idle > 5 && from.distanceTo(at) > 55 && this.hidden(from.x, from.z)) return this.stow(p);
      if (p.crew === 0 && !this.officers.some((o) => o.active && o.car === car) && p.idle > 20) p.lost = true;
    } else {
      p.idle = 0;
      const top = 17 + wanted.stars * 2.2;
      // From three stars on, reports are so good that they simply keep coming.
      if (wanted.searching && wanted.stars < 3) {
        if (from.distanceTo(p.beat) < 13 || p.beat.distanceTo(wanted.last) > wanted.area + 45) this.pickBeat(p, wanted.last, wanted.area);
        target.copy(p.beat);
        pace = 10;
      } else {
        curbFor(wanted.last, from, target);
        p.beat.copy(wanted.last);
        const far = from.distanceTo(target);
        direct = far < 34 && clearLine(scene.world, from, target, 0.9);
        const rams = fleeing && wanted.stars >= RAMS_FROM && direct && far < 26;
        if (rams) target.addScaledVector(theirs, Math.min(0.9, far / 24)).setY(0);
        if (fleeing) pace = rams ? Math.min(top + 5, theirs.length() + 7) : Math.min(top, theirs.length() + (far - 10) * 0.7);
        else pace = direct ? Math.min(top, Math.sqrt(Math.max(0, far - 8) * 9)) : top;
        // Close enough, and the player isn't going anywhere: everybody out.
        if (!fleeing && direct && far < 20 && car.speed < 1.2 && p.crew > 0) this.unload(p, scene);
      }
      if (p.crew === 0) pace = 0;
    }
    this.steer(p, target, Math.max(0, pace), direct, fleeing ? scene.car : null);
  }

  private pickBeat(p: Patrol, around: Vector3, within: number): void {
    for (let i = 0; i < 12; i++) {
      const s = spotOn(this.rnd.int(0, ROAD_COUNT - 1), this.rnd.next());
      p.beat.set(s.x, 0, s.z);
      const far = Math.hypot(s.x - around.x, s.z - around.z);
      if (far < within + 15 && p.car.position.distanceTo(p.beat) > 18) return;
    }
  }

  /** Follows the roads to a goal, around whatever is in the way. */
  private steer(p: Patrol, goal: Vector3, pace: number, direct: boolean, prey: Car | null): void {
    const { car } = p;
    const from = car.position;
    const { aim } = this;
    if (direct) aim.copy(goal);
    else {
      const way = route(from, goal);
      let i = 0;
      while (i < way.length - 1 && Math.hypot(way[i]!.x - from.x, way[i]!.z - from.z) < 9 + car.speed * 0.45) i++;
      const next = way[i]!;
      aim.copy(next);
      // A point some way ahead on the road, not the far corner itself, keeps the car off the sidewalk.
      const mine = onRoad((from.x + next.x) / 2, (from.z + next.z) / 2);
      const far = Math.hypot(next.x - from.x, next.z - from.z);
      const ahead = 12 + car.speed * 0.5;
      if (far > ahead) {
        const [dx, dz] = [(next.x - from.x) / far, (next.z - from.z) / far];
        const along = onRoad(from.x + dx * ahead, from.z + dz * ahead);
        if (along.road === mine.road || along.off < 4) aim.set(along.x, 0, along.z);
      }
      // Slow into corners.
      const turn = (aim.x - from.x) * car.forward.x + (aim.z - from.z) * car.forward.z;
      const bend = Math.acos(MathUtils.clamp(turn / (Math.hypot(aim.x - from.x, aim.z - from.z) || 1), -1, 1));
      const corner = i < way.length - 1 || way.length > 1 ? Math.hypot(way[Math.min(i, way.length - 1)]!.x - from.x, way[Math.min(i, way.length - 1)]!.z - from.z) : Infinity;
      pace = Math.min(pace, MathUtils.lerp(pace, 7, Math.min(1, bend / 0.8)), 8 + corner * 0.55);
    }

    if (p.backing > 0) {
      p.backing -= TICK;
      car.steerFor(aim.x, aim.z, -5.5);
      return;
    }
    // Look down the way for a gap to drive through.
    const [x, z] = [aim.x - from.x, aim.z - from.z];
    const far = Math.hypot(x, z) || 1;
    const reach = Math.min(far, 7 + car.speed * 0.75);
    if (pace > 0.5) {
      let found = false;
      for (const off of [0, 2.3, -2.3, 4.4, -4.4, 6.2, -6.2]) {
        const [ox, oz] = [(z / far) * off * p.side, (-x / far) * off * p.side];
        const [tx, tz] = [(x / far) * reach + ox, (z / far) * reach + oz];
        let clear = true;
        for (let s = 4; s <= reach && clear; s += 1.8) {
          const t = s / reach;
          clear = !this.traffic.blocked(from.x + tx * t, from.z + tz * t, 1.12, car, prey);
        }
        if (!clear) continue;
        found = true;
        if (off !== 0) {
          aim.set(from.x + tx, 0, from.z + tz);
          pace = Math.min(pace, 13);
        }
        break;
      }
      if (!found) pace = Math.min(pace, 3.5);
    }
    p.stuck = pace > 2 && car.velocity.length() < 0.8 ? p.stuck + TICK : Math.max(0, p.stuck - TICK);
    if (p.stuck > 1.1) {
      p.stuck = 0;
      p.backing = this.rnd.range(1, 1.8);
      p.side = -p.side;
    }
    car.steerFor(aim.x, aim.z, pace);
  }

  private unload(p: Patrol, scene: Scene): void {
    p.door += TICK;
    if (p.door < 0.45) return;
    p.door = 0;
    const o = this.officers.find((q) => !q.active);
    if (!o) return;
    const { car } = p;
    const middle = car.position.clone().setY(car.position.y + RIDE);
    const heading = Math.atan2(car.forward.x, car.forward.z);
    const spot = exitBeside(scene.world, car.body, middle, heading, car.halfWidth, car.halfLength, o.body.shape, o.body.centreHeight, p.crew % 2 === 0 ? 1 : -1);
    if (!spot) return;
    o.appear(car, spot, car.ride.kind === 'van');
    p.crew--;
    if (p.crew === 0) car.ride.occupant = null;
  }

  /** Tells every officer on foot what to do. */
  private command(scene: Scene): void {
    const { wanted, at } = this;
    const { player, car, driving } = scene;
    const rides = driving && car.velocity.length() > 5;
    for (const o of this.officers) {
      if (!o.active) continue;
      const patrol = this.patrols.find((p) => p.car === o.car && this.onDuty(p));
      const home = patrol?.car.position ?? null;
      const far = o.body.feet.distanceTo(at);
      o.duty = wanted.stars === 0 || (rides && far > 14 && home) ? 'leave' : wanted.searching && (wanted.stars < 3 || far < 5) ? 'search' : 'hunt';
      if (o.duty === 'leave') {
        if (home) this.goal.copy(home);
        else this.goal.copy(o.body.feet).addScaledVector(this.aim.set(Math.sin(o.body.heading), 0, Math.cos(o.body.heading)), 6);
        if (home && patrol && distanceTo(home, patrol.car.forward, patrol.car.halfWidth, patrol.car.halfLength, o.body.feet) < 0.95 && o.able) {
          o.vanish();
          patrol.crew++;
          patrol.car.ride.occupant = 'officer';
          continue;
        }
        if (o.age > 25 && this.hidden(o.body.feet.x, o.body.feet.z) && far > 45) {
          o.vanish();
          continue;
        }
      } else if (o.duty === 'search') {
        // Each looks somewhere else around the place.
        const turn = o.face * 2.4 + Math.floor(wanted.unseen / 7) * 1.9;
        const out = 6 + ((o.face * 5) % 14);
        this.goal.set(wanted.last.x + Math.sin(turn) * out, wanted.last.y, wanted.last.z + Math.cos(turn) * out);
      } else this.goal.copy(wanted.last);
      const target = o.duty === 'hunt' && player.posture !== 'out' ? at : null;
      // Nobody waits for the third star with a gun pointed at them.
      const armed = wanted.stars >= SHOOTS_FROM || (wanted.stars > 0 && !driving && player.armed && player.aiming > 0.5);
      o.tick(this.goal, target, armed, HASTE[Math.max(SHOOTS_FROM, wanted.stars)]!);
      if (o.fires) this.shoot(o, scene);
    }
  }

  /** Up to two helicopters over the roofs. */
  private fly(scene: Scene): void {
    const { wanted, at, rnd } = this;
    this.helicopters.forEach((h, i) => {
      const wants = i < HELICOPTERS[wanted.stars]!;
      if (h.state === 'away' && wants && this.sinceAir > 7) {
        this.sinceAir = 0;
        h.launch(at, rnd.range(-Math.PI, Math.PI));
      }
      h.tick(scene.world, wants ? at : wanted.last, wants, scene.player.posture === 'out' ? 0 : BURSTS[wanted.stars]!);
      if (h.fires) this.bullet(h.position.clone().addScaledVector(this.aim.copy(at).sub(h.position).normalize(), 2.4), 0.03, 0.05, scene);
    });
    this.sinceAir += TICK;
  }
  private sinceAir = 7;

  private shoot(o: Officer, scene: Scene): void {
    const h = o.body.heading;
    const from = new Vector3(o.body.feet.x + Math.sin(h) * 0.75, o.body.feet.y + 1.42, o.body.feet.z + Math.cos(h) * 0.75);
    this.bullet(from, STRAY[Math.max(SHOOTS_FROM, this.wanted.stars)]!, o.swat ? BULLET * 0.8 : BULLET, scene);
  }

  /** One bullet. Whether it hits is up to where it flies, not to dice alone. */
  bullet(from: Vector3, spread: number, harm: number, { world, player, car, driving }: Scene): void {
    const { rnd } = this;
    const chest = new Vector3(this.at.x, this.at.y + (driving ? 0.95 : 1.15), this.at.z);
    const moving = driving ? car.velocity.length() : player.actual.length();
    const stray = spread * (1 + Math.min(1.6, moving * 0.17));
    const way = chest.sub(from).normalize();
    way.x += rnd.range(-stray, stray);
    way.y += rnd.range(-stray, stray) * 0.8;
    way.z += rnd.range(-stray, stray);
    way.normalize();
    const { far, normal, body, thing } = fly(world, from, way, 95, driving || player.posture === 'out' ? [] : [player]);
    let kind: Shot['hit'] = normal ? 'wall' : null;
    if (body) {
      kind = 'player';
      if (player.health <= harm - Math.min(player.armor, harm * 0.75)) player.knockDown(new Vector3(way.x * 2.2, 1.4, way.z * 2.2), 1);
      else player.hurt(harm);
    } else if (thing !== undefined) {
      const other = thing === car.body.handle ? car : this.traffic.cars.find((c) => c.body.handle === thing);
      if (other) {
        kind = 'car';
        other.ride.hurt(0.018);
        if (other === car && driving && rnd.chance(0.3)) player.hurt(harm * 0.7);
      }
    }
    this.shots.push({ from, to: from.clone().addScaledVector(way, far), normal, hit: kind });
  }

  /** Holding on to the player until the cuffs are on, or getting them out of a car first. */
  private arrest({ player, car, driving }: Scene): void {
    if (this.wanted.stars === 0) {
      this.cuffs = this.grip = 0;
      return;
    }
    const near = this.officers.filter((o) => o.able && o.duty === 'hunt' && Math.abs(o.body.feet.y - this.at.y) < 1);
    if (driving) {
      this.cuffs = 0;
      const at = near.find((o) => distanceTo(car.position, car.forward, car.halfWidth, car.halfLength, o.body.feet) < 0.85);
      this.grip = at && car.velocity.length() < 1.5 ? this.grip + TICK : 0;
      if (at) at.body.reaching = Math.min(1, this.grip * 3);
      if (this.grip > DOOR && at) {
        this.grip = 0;
        const { feet } = at.body;
        this.pulls = { side: (feet.x - car.position.x) * car.forward.z - (feet.z - car.position.z) * car.forward.x < 0 ? -1 : 1 };
      }
      return;
    }
    for (const o of this.officers) o.body.reaching = 0;
    if (player.posture === 'out' || player.posture === 'down') return;
    const hands = near.filter((o) => o.body.feet.distanceTo(player.feet) < 1.35);
    if (hands.length && player.actual.length() < 4.4) {
      player.held = true;
      this.cuffs += (TICK / CUFFS) * (1 + (hands.length - 1) * 0.5) * (player.posture === 'rising' ? 1.6 : 1);
      for (const o of hands) o.body.reaching = 1;
    } else this.cuffs = Math.max(0, this.cuffs - TICK / 0.5);
    if (this.cuffs < 1) return;
    this.cuffs = 0;
    this.busted = BUSTED;
    player.velocity.set(0, 0, 0);
    player.actual.set(0, 0);
  }
}
