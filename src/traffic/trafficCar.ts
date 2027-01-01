import RAPIER from '@dimforge/rapier3d-compat';
import { MathUtils, Quaternion, Vector3 } from 'three';
import { TICK, groups } from '../core/physics';
import { TRAFFIC } from '../world/solids';
import { Ride, SIZES, WHEEL } from '../vehicle/ride';
import { BRIDGE, bridgeHeight, roadHeight } from '../world/places';
import type { Random } from '../world/random';
import type { Spot, Track } from './roads';

export { WHEEL };
export const AXLE = 1.35; // from the middle of the car to either axle, for steering

/** Something a driver might have to stop for, as a circle seen from above. */
export interface Obstacle {
  x: number; z: number; r: number;
  /** Height of the ground it is on: what is under the bridge is in nobody's way up there. */
  y: number;
  vx: number; vz: number;
  /** Where it is now, when the circle marks where it is about to be. */
  fromX: number; fromZ: number;
  owner: object | null;
  /** Won't drive off by itself, so it's worth going around. */
  dead: boolean;
}

/** Driving habits. Metres and seconds. */
const D = {
  accel: 2.4,
  brake: 3.4, // comfortable
  panic: 10, // the hardest anyone brakes
  jerk: 24, // how fast the foot moves to the brake; this is what makes drivers human
  space: 2, // gap left to the car in front when stopped
  headway: 1.1, // seconds behind the car in front
  margin: 0.26, // room left on each side
  crash: 1.8, // a sudden change of speed above this ends normal driving
};

/** How quickly a lane change moves sideways, in metres per metre driven. */
const NORMAL = 0.22;
const SHARP = 0.75;
const SQUEEZE = 2.5; // at walking pace, wheels turned all the way

const LEVEL = 3.5; // things further up or down than this are on another road
const SAMPLES = 40;
const STRIDE = 1.5;
const path = { x: new Float32Array(SAMPLES), z: new Float32Array(SAMPLES), dx: new Float32Array(SAMPLES), dz: new Float32Array(SAMPLES) };
const spot: Spot = { x: 0, z: 0, dx: 0, dz: 0 };

/**
 * driving: following the lane. backing: making room to get around something.
 * loose: hit, and at the mercy of physics. wrecked: not going anywhere again. parked: in one piece, nobody in it.
 * chasing: police, steered from outside. off: not in the city at all.
 */
export type State = 'driving' | 'backing' | 'chasing' | 'loose' | 'wrecked' | 'parked' | 'off';

/** A car with a driver who follows lanes. The body is a real one, so it can be hit, spun and rolled. */
export class TrafficCar {
  readonly position = new Vector3();
  readonly rotation = new Quaternion();
  readonly previousPosition = new Vector3();
  readonly previousRotation = new Quaternion();
  readonly velocity = new Vector3();
  readonly forward = new Vector3(0, 0, 1);
  readonly body: RAPIER.RigidBody;
  halfLength = 2.3;
  halfWidth = 0.9;
  state: State = 'driving';
  /** Where it belongs along the curb, if it is a parked car and not part of the traffic. */
  home: { x: number; z: number; heading: number } | null = null;
  /** Runs from the law: fast, and blind to red lights. */
  reckless = false;
  /** One of those that stay on the highway. */
  highway = false;
  /** Belongs to the police, who look after it themselves. */
  patrol = false;
  /** It blew up this tick. */
  exploded = false;
  /** Speed the driver is going for, and how sharply the car is turning (positive is left). */
  speed = 0;
  bend = 0;
  braking = false;
  /** 1 left, -1 right, 0 off. Both flash on a wreck. */
  blinker = 0;
  track!: Track;
  /** Distance along the track. */
  s = 0;
  /** How hard it was hit in the last tick, metres per second, and which way. */
  hit = 0;
  readonly hitFrom = new Vector3();
  /** Seconds without getting anywhere, red lights not counted. */
  stuckFor = 0;
  private route: Track[] = [];
  /** Distance left of the track while changing lanes, and how much of it goes per metre driven. */
  private shift = 0;
  private slope = NORMAL;
  /** Where the shift is heading: 0, or to one side of something standing in a crossing. */
  private dodge = 0;
  private wantsLeft = false;
  private accel = 0;
  private wantedAccel = 0;
  /** Police: the point to steer at, and the speed to go for; negative is backing up. */
  private aim = new Vector3();
  private pace = 0;
  private blockedFor = 0;
  private blockerGap = Infinity;
  private waitingFor: TrafficCar | null = null;
  private atRed = false;
  private sinceChange = 0;
  /** Seconds in the current state. */
  time = 0;
  private sent = new Vector3();
  private colliders: RAPIER.Collider[] = [];
  private temper: number;

  constructor(private world: RAPIER.World, public ride: Ride, private rnd: Random) {
    this.temper = rnd.range(0.86, 1.14);
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setLinearDamping(0.1).setAngularDamping(0.6).setCcdEnabled(true),
    );
    this.refit(ride);
  }

  get health(): number {
    return this.ride.health;
  }

  /** Becomes another car: size, weight and looks. */
  refit(ride: Ride): void {
    this.ride = ride;
    const { length, width, height, mass, axle } = SIZES[ride.kind];
    const van = ride.kind === 'van' || ride.kind === 'ambulance' || ride.kind === 'suv';
    this.halfLength = length / 2;
    this.halfWidth = width / 2;
    this.body.setAdditionalMassProperties(
      mass, { x: 0, y: 0.45, z: 0 }, { x: mass * 1.9, y: mass * 2, z: mass * 0.65 }, { x: 0, y: 0, z: 0, w: 1 }, true,
    );
    for (const c of this.colliders) this.world.removeCollider(c, true);
    const low = 0.22;
    const waist = van ? height : 1;
    const add = (desc: RAPIER.ColliderDesc) => this.world.createCollider(
      desc.setDensity(0).setRestitution(0.08).setCollisionGroups(groups(TRAFFIC, 0xffff)), this.body,
    );
    this.colliders = [
      add(RAPIER.ColliderDesc.roundCuboid(width / 2 - 0.08, (waist - low) / 2 - 0.08, length / 2 - 0.08, 0.08)
        .setTranslation(0, (waist + low) / 2, 0)),
    ];
    if (!van) this.colliders.push(add(RAPIER.ColliderDesc.cuboid(0.75, 0.2, 1.1).setTranslation(0, 1.2, -0.25)));
    // Balls for wheels let a car that has been hit slide up a curb instead of stopping dead at it.
    for (const x of [-1, 1]) for (const z of [-axle, axle]) {
      this.colliders.push(add(RAPIER.ColliderDesc.ball(WHEEL).setTranslation(x * (width / 2 - 0.2), WHEEL, z)));
    }
  }

  /** Leaves the car standing with nobody in it. */
  park(at: Vector3, turn: Quaternion, velocity: Vector3): void {
    this.body.setTranslation(at, true);
    this.body.setRotation(turn, true);
    this.body.setLinvel(velocity, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.state = velocity.lengthSq() > 1 ? 'loose' : this.ride.burnt ? 'wrecked' : 'parked';
    this.time = this.stuckFor = this.blinker = this.bend = this.speed = this.hit = 0;
    this.braking = false;
    this.waitingFor = null;
    this.grip(0.55, RAPIER.CoefficientCombineRule.Average);
    this.copyBody();
    this.sent.copy(this.velocity);
    this.previousPosition.copy(this.position);
    this.previousRotation.copy(this.rotation);
  }

  /** Back to its place along the curb, good as new. */
  goHome(): void {
    const { x, z, heading } = this.home!;
    this.ride.renew();
    this.ride.occupant = null;
    this.park(new Vector3(x, 0.01, z), new Quaternion().setFromAxisAngle(UP, heading), new Vector3());
    this.body.sleep();
  }

  /** Stopped by someone at the door. Left alone, the driver pulls away again after a moment. */
  hold(): void {
    this.letGo();
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.velocity.set(0, 0, 0);
    this.sent.set(0, 0, 0);
  }

  /** Thrown by an explosion. Call between tick() and world.step(). */
  blast(push: Vector3, harm: number): void {
    this.letGo();
    const { mass } = SIZES[this.ride.kind];
    // sent stays as it was, so read() sees the push as a hit from that side.
    this.body.applyImpulse({ x: push.x * mass, y: push.y * mass, z: push.z * mass }, true);
    this.body.applyTorqueImpulse({ x: push.z * mass * 0.3, y: 0, z: -push.x * mass * 0.3 }, true);
    this.ride.hurt(harm);
  }

  /** Puts the car on a lane, already moving. */
  place(track: Track, s: number, speed: number): void {
    this.track = track;
    this.s = s;
    this.route.length = 0;
    this.enter();
    track.at(s, spot);
    this.rotation.setFromAxisAngle(UP, Math.atan2(spot.dx, spot.dz));
    this.body.setTranslation({ x: spot.x, y: roadHeight(spot.x, spot.z, Math.abs(spot.dz) > 0.7) + 0.01, z: spot.z }, true);
    this.body.setRotation(this.rotation, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.speed = speed;
    this.body.setLinvel({ x: spot.dx * speed, y: 0, z: spot.dz * speed }, true);
    this.ride.renew();
    this.ride.occupant = 'stranger';
    this.ride.face += 7;
    this.home = null;
    this.shift = this.dodge = this.bend = this.accel = this.wantedAccel = this.hit = 0;
    this.takeWheel();
    this.copyBody();
    this.previousPosition.copy(this.position);
    this.previousRotation.copy(this.rotation);
  }

  private takeWheel(): void {
    this.state = 'driving';
    this.stuckFor = this.blockedFor = this.time = this.sinceChange = 0;
    this.blockerGap = Infinity;
    this.waitingFor = null;
    this.grip(0, RAPIER.CoefficientCombineRule.Min);
  }

  /** The driver moves the car directly, so tires only need friction once nobody is driving. */
  private grip(friction: number, rule: RAPIER.CoefficientCombineRule): void {
    for (const c of this.colliders) {
      c.setFriction(friction);
      c.setFrictionCombineRule(rule);
    }
  }

  letGo(): void {
    // Whoever was steering, the tires have to drag again, or the car slides on as if on ice.
    if (this.state === 'driving' || this.state === 'backing' || this.state === 'chasing') this.grip(0.55, RAPIER.CoefficientCombineRule.Average);
    this.state = 'loose';
    this.time = 0;
    this.speed = 0;
    this.braking = true;
  }

  /** Decides where to go after the current track. */
  private enter(): void {
    const { track, rnd } = this;
    if (track.kind === 'lane') {
      const mixed = track.exits.some((e) => e.kind === 'turn') && track.exits.some((e) => e.kind === 'straight');
      // Cars further right who want to turn have to work their way over to the left lane first.
      this.wantsLeft = !mixed && track.left !== null && track.exits[0]!.kind === 'straight' && rnd.chance(0.45);
    }
    this.extend();
  }

  private extend(): void {
    let total = this.track.length - this.s + this.route.reduce((sum, t) => sum + t.length, 0);
    while (total < 75 || this.route.length === 0) {
      const last = this.route[this.route.length - 1] ?? this.track;
      const turn = last.exits.find((e) => e.kind === 'turn');
      const next = turn && last.exits.some((e) => e.kind === 'straight')
        ? (this.rnd.chance(0.6) ? turn : last.exits.find((e) => e.kind === 'straight')!)
        : this.rnd.pick(last.exits);
      this.route.push(next);
      total += next.length;
    }
  }

  /** The spot this far ahead on the way the driver means to go. */
  private ahead(distance: number): Spot {
    let s = this.s + distance;
    let track = this.track;
    for (let i = 0; s > track.length && i < this.route.length; i++) {
      s -= track.length;
      track = this.route[i]!;
    }
    track.at(s, spot);
    const aside = toward(this.shift, this.dodge, this.slope * Math.max(0, distance));
    spot.x += spot.dz * aside;
    spot.z -= spot.dx * aside;
    return spot;
  }

  /**
   * Looks down the road and decides how hard to accelerate or brake. Called ten times a second.
   * The formula is the Intelligent Driver Model, a standard one for car-following.
   */
  look(obstacles: Obstacle[], count: number, every: number): void {
    if (this.state !== 'driving') return;
    this.extend();
    const v = this.speed;
    const toEnd = this.track.length - this.s;
    const haste = this.temper * (this.reckless ? 1.75 : 1);
    let cruise = this.track.limit * haste;
    if (this.dodge !== 0) cruise = Math.min(cruise, 2.5);
    if (Math.abs(this.shift - this.dodge) > 0.5 && this.slope > NORMAL) cruise = Math.min(cruise, this.slope === SQUEEZE ? 1.5 : 4);
    let distance = toEnd;
    for (const t of this.route) {
      if (distance > 45) break;
      cruise = Math.min(cruise, Math.sqrt((t.limit * haste) ** 2 + 5 * Math.max(0, distance)));
      distance += t.length;
    }
    let accel = follow(v, cruise, Infinity, 0);

    const reach = Math.min(SAMPLES * STRIDE, 10 + v * 1.4 + (v * v) / 6);
    const n = Math.floor(reach / STRIDE);
    const start = this.halfLength * 0.6;
    for (let i = 0; i < n; i++) {
      const p = this.ahead(start + i * STRIDE);
      path.x[i] = p.x;
      path.z[i] = p.z;
      path.dx[i] = p.dx;
      path.dz[i] = p.dz;
    }

    // Everything that sits in the strip of road the car is about to cover.
    const toLine = toEnd - this.halfLength;
    const beforeLine = this.track.kind === 'lane' && toLine > -0.8;
    const box = beforeLine ? toEnd + (this.route[0]?.length ?? 0) + this.halfLength * 2 + 1 : 0;
    // Two cars each waiting for the other: the one that has waited longer goes first.
    const facing = this.waitingFor;
    const yielding = facing && facing.waitingFor === this && this.stuckFor > 4 && this.stuckFor >= facing.stuckFor ? facing : null;
    let blocker: Obstacle | null = null;
    let boxFull = false;
    let lead = 0;
    this.blockerGap = Infinity;
    for (let k = 0; k < count; k++) {
      const o = obstacles[k]!;
      if (o.owner === this || (o.owner !== null && o.owner === yielding) || Math.abs(o.y - this.position.y) > LEVEL) continue;
      const ox = o.x - this.position.x;
      const oz = o.z - this.position.z;
      if (ox * ox + oz * oz > (reach + 4) ** 2) continue;
      if ((o.fromX - this.position.x) * this.forward.x + (o.fromZ - this.position.z) * this.forward.z < 0) continue;
      const wide = o.r + this.halfWidth + D.margin;
      let best = wide * wide;
      let at = -1;
      for (let i = 0; i < n; i++) {
        const d = (o.x - path.x[i]!) ** 2 + (o.z - path.z[i]!) ** 2;
        if (d < best) {
          best = d;
          at = i;
        } else if (at >= 0 && d > best + 9) break;
      }
      if (at < 0) continue;
      const along = start + at * STRIDE;
      const gap = Math.max(0.05, along - o.r - this.halfLength);
      const away = o.vx * path.dx[at]! + o.vz * path.dz[at]!;
      if (box > 0 && along > toEnd && along < box && away < 1.5) boxFull = true;
      const a = follow(v, cruise, gap, away);
      if (a < accel) accel = a;
      if (gap < this.blockerGap) {
        this.blockerGap = gap;
        blocker = o;
        lead = away;
      }
    }

    // Lights, and not entering a crossing that can't be left again.
    this.atRed = false;
    if (beforeLine && !this.reckless) {
      const light = this.track.signal?.light(this.track.avenue) ?? 'green';
      const canStop = (v * v) / (2 * Math.max(0.1, toLine)) < 4.2;
      if (light === 'red' || (light === 'amber' && canStop) || (boxFull && canStop)) {
        this.atRed = light !== 'green';
        accel = Math.min(accel, follow(v, cruise, Math.max(0.05, toLine), 0, 0.7, 0.7));
      }
    }
    this.wantedAccel = accel;

    // Going nowhere?
    const still = v < 0.5;
    const inTheWay = blocker !== null && this.blockerGap < 9 && lead < 0.5;
    this.blockedFor = still && inTheWay && blocker!.dead ? this.blockedFor + every : 0;
    this.stuckFor = still && !this.atRed ? this.stuckFor + every : 0;

    if (!yielding) this.waitingFor = still && inTheWay && blocker!.owner instanceof TrafficCar ? blocker!.owner : null;

    this.sinceChange += every;
    this.blinker = this.shift !== 0 && Math.abs(this.shift) > 0.4 ? -Math.sign(this.shift)
      : this.wantsLeft && toEnd > 20 ? 1
      : this.route[0]?.kind === 'turn' && toEnd < 30 || this.track.kind === 'turn' ? 1 : 0;
    if (this.track.kind !== 'lane') {
      if (this.blockedFor > 1.5 || (inTheWay && this.stuckFor > 7)) this.goAroundInCrossing(obstacles, count);
      return;
    }
    if (this.blockedFor > 1 || (inTheWay && this.stuckFor > 7)) return this.goAround(obstacles, count);
    if (Math.abs(this.shift) > 0.1) return;
    if (this.sinceChange > 2 && this.wantsLeft && toEnd > 22 && toEnd < this.track.length - 6 && v > 2) {
      this.change(this.track.left, obstacles, count, NORMAL);
    } else if (
      this.sinceChange > 7 && blocker && this.blockerGap < 24 && lead < cruise * 0.6 && toEnd > 40 && v > 3
      && this.route[0]?.kind !== 'turn'
    ) {
      if (!this.change(this.track.left, obstacles, count, NORMAL, this.blockerGap + 14)) {
        this.change(this.track.right, obstacles, count, NORMAL, this.blockerGap + 14);
      }
    }
  }

  /** Pulls out around something that isn't going to move, backing up first if it's too close to steer past. */
  private goAround(obstacles: Obstacle[], count: number): void {
    const close = this.blockerGap < 5;
    if (Math.abs(this.shift) > 0.1) {
      // Already pulling out, but not sharply enough.
      this.slope = close ? SQUEEZE : SHARP;
      return;
    }
    if (close && (this.track.left || this.track.right) && this.roomBehind(obstacles, count) > 3) {
      this.state = 'backing';
      this.time = 0;
      return;
    }
    const slope = close ? SQUEEZE : SHARP;
    if (!this.change(this.track.left, obstacles, count, slope)) this.change(this.track.right, obstacles, count, slope);
  }

  /** Crossings have no lanes to change to, so this looks for any way past. */
  private goAroundInCrossing(obstacles: Obstacle[], count: number): void {
    if (this.blockerGap < 4 && this.roomBehind(obstacles, count) > 3) {
      this.state = 'backing';
      this.time = 0;
      return;
    }
    const before = this.dodge;
    this.slope = SQUEEZE;
    for (const side of [2.4, -2.4, 3.2, -3.2, 4.2, -4.2]) {
      this.dodge = side;
      if (this.clearAhead(14, obstacles, count)) {
        this.blockedFor = 0;
        return;
      }
    }
    this.dodge = before;
  }

  private clearAhead(distance: number, obstacles: Obstacle[], count: number): boolean {
    for (let d = this.halfLength; d < distance; d += STRIDE) {
      const { x, z } = this.ahead(d);
      for (let k = 0; k < count; k++) {
        const o = obstacles[k]!;
        const wide = o.r + this.halfWidth + 0.15;
        if (o.owner !== this && Math.abs(o.y - this.position.y) < LEVEL && (o.x - x) ** 2 + (o.z - z) ** 2 < wide * wide) return false;
      }
    }
    return true;
  }

  private roomBehind(obstacles: Obstacle[], count: number): number {
    let room = Infinity;
    for (let k = 0; k < count; k++) {
      const o = obstacles[k]!;
      if (o.owner === this || Math.abs(o.y - this.position.y) > LEVEL) continue;
      const x = o.x - this.position.x;
      const z = o.z - this.position.z;
      const back = -(x * this.forward.x + z * this.forward.z);
      if (back < 0 || Math.abs(x * this.forward.z - z * this.forward.x) > o.r + this.halfWidth + 0.15) continue;
      room = Math.min(room, back - o.r - this.halfLength);
    }
    return room;
  }

  /** Starts a move to a parallel lane if there is a gap in it. free is how much clear road it must offer. */
  private change(to: Track | null, obstacles: Obstacle[], count: number, slope: number, free = 0): boolean {
    if (!to) return false;
    const s = to.nearest(this.position.x, this.position.z, this.s);
    const p = to.at(s, spot);
    const { x, z, dx, dz } = p;
    const ahead = Math.max(free, 5 + this.speed * 0.8);
    for (let k = 0; k < count; k++) {
      const o = obstacles[k]!;
      if (o.owner === this || Math.abs(o.y - this.position.y) > LEVEL) continue;
      const ox = o.x - x;
      const oz = o.z - z;
      if (Math.abs(ox * dz - oz * dx) > o.r + this.halfWidth + 0.2) continue;
      const rel = ox * dx + oz * dz;
      const speed = o.vx * dx + o.vz * dz;
      const gap = Math.abs(rel) - o.r - this.halfLength;
      if (rel >= 0 ? gap < ahead : gap < 2.5 + speed * 0.3 + Math.max(0, speed - this.speed) * 2.2) return false;
    }
    // How far left of the new lane the car is right now.
    this.shift = (this.position.x - x) * dz - (this.position.z - z) * dx;
    this.slope = slope;
    this.track = to;
    this.s = s;
    this.route.length = 0;
    this.wantsLeft = this.wantsLeft && !to.exits.some((e) => e.kind === 'turn');
    if (!this.wantsLeft && to.exits.length > 1 && to.exits.some((e) => e.kind === 'straight')) {
      this.route.push(to.exits.find((e) => e.kind === 'turn')!);
    }
    this.extend();
    this.sinceChange = this.blockedFor = 0;
    return true;
  }

  /** One physics tick, before world.step(). */
  tick(obstacles: Obstacle[], count: number): void {
    this.previousPosition.copy(this.position);
    this.previousRotation.copy(this.rotation);
    this.time += TICK;
    this.exploded = false;
    if (this.state === 'off') return;
    this.exploded = this.ride.tick(TICK) === 'exploded';
    if (this.ride.burning && (this.state === 'driving' || this.state === 'backing' || this.state === 'chasing')) this.letGo();
    if (this.state === 'driving') {
      const step = D.jerk * TICK;
      this.accel += MathUtils.clamp(this.wantedAccel - this.accel, -step, step * 0.5);
      this.speed = Math.max(0, this.speed + this.accel * TICK);
      if (this.speed === 0) this.accel = Math.max(this.accel, 0);
      this.braking = this.accel < -0.8 || this.speed < 0.3;
      this.steer();
    } else if (this.state === 'chasing') {
      this.chase();
    } else if (this.state === 'backing') {
      this.speed = Math.max(-1.7, this.speed - 2 * TICK);
      this.bend = 0;
      this.blockerGap -= this.speed * TICK;
      if (this.blockerGap > 7 || this.time > 5 || this.roomBehind(obstacles, count) < 1) {
        this.state = 'driving';
        this.speed = this.accel = 0;
      }
    } else {
      this.sent.copy(this.velocity);
      return;
    }
    const spin = this.speed * this.bend;
    // The rear axle follows the nose; the middle of the car swings out a little in front of it.
    this.sent.copy(this.forward).setY(0).normalize().multiplyScalar(this.speed);
    this.sent.x += this.forward.z * spin * AXLE;
    this.sent.z -= this.forward.x * spin * AXLE;
    // On the ramps of the bridge the wheels climb as fast as the car drives.
    const climb = onBridge(this.position) ? (bridgeHeight(this.position.x + 1) - bridgeHeight(this.position.x - 1)) / 2 * this.sent.x : 0;
    this.sent.y = climb ? climb - 0.3 : Math.min(0.5, this.velocity.y);
    this.body.setLinvel(this.sent, true);
    const tilt = this.body.angvel();
    this.body.setAngvel({ x: tilt.x, y: spin, z: tilt.z }, true);
  }

  /** Police: goes for a point at a speed, without following a lane. Keep calling it. */
  steerFor(x: number, z: number, pace: number): void {
    if (this.state === 'off') return;
    if (this.state !== 'chasing') {
      this.takeWheel();
      this.state = 'chasing';
    }
    this.aim.set(x, 0, z);
    this.pace = pace;
  }

  /** Takes the car out of the city until it is needed again. */
  stow(): void {
    this.body.setEnabled(false);
    this.body.setTranslation({ x: 0, y: -80, z: 0 }, false);
    this.state = 'off';
    this.speed = this.hit = 0;
    this.position.set(0, -80, 0);
    this.previousPosition.copy(this.position);
    this.velocity.set(0, 0, 0);
  }

  /** Brings it back somewhere on a road, on its way. */
  deploy(ride: Ride, x: number, z: number, heading: number, speed: number): void {
    this.body.setEnabled(true);
    this.refit(ride);
    const turn = new Quaternion().setFromAxisAngle(UP, heading);
    this.park(new Vector3(x, roadHeight(x, z, Math.abs(Math.cos(heading)) > 0.7) + 0.06, z), turn, new Vector3(Math.sin(heading) * speed, 0, Math.cos(heading) * speed));
    this.steerFor(x + Math.sin(heading) * 20, z + Math.cos(heading) * 20, speed);
    this.speed = speed;
  }

  private chase(): void {
    const braking = Math.abs(this.pace) < Math.abs(this.speed) || this.pace * this.speed < 0;
    const step = (braking ? 11 : 6.5) * TICK;
    this.speed += MathUtils.clamp(this.pace - this.speed, -step, step);
    this.braking = braking && Math.abs(this.speed) > 0.5;
    const back = this.speed < -0.1 ? -1 : 1;
    const x = this.aim.x - (this.position.x - this.forward.x * AXLE);
    const z = this.aim.z - (this.position.z - this.forward.z * AXLE);
    const far = Math.hypot(x, z) || 1;
    const across = (x * this.forward.z - z * this.forward.x) / far;
    const along = x * this.forward.x + z * this.forward.z;
    // Tires only hold so much: the faster, the wider the turn.
    const lock = Math.min(0.2, 8.5 / (this.speed * this.speed + 1));
    const bend = along < 0 ? Math.sign(across) * lock : MathUtils.clamp((2 * across) / far, -lock, lock);
    this.bend = MathUtils.damp(this.bend, bend * back, 9, TICK);
  }

  /** Aims the front wheels at a point further down the lane. */
  private steer(): void {
    const reach = 3 + Math.abs(this.speed) * 0.32;
    const p = this.ahead(reach);
    const x = p.x - (this.position.x - this.forward.x * AXLE);
    const z = p.z - (this.position.z - this.forward.z * AXLE);
    const far = Math.hypot(x, z);
    const across = (x * this.forward.z - z * this.forward.x) / far; // sine of the angle to it, left positive
    const along = x * this.forward.x + z * this.forward.z;
    const lock = this.slope === SQUEEZE && Math.abs(this.shift - this.dodge) > 0.5 ? 0.42 : 0.21;
    const aim = along < 0 ? Math.sign(across) * lock : MathUtils.clamp((2 * across) / far, -lock, lock);
    this.bend = MathUtils.damp(this.bend, aim, 9, TICK);
  }

  /** After world.step(): follow the track, or notice that something hit the car. */
  read(): void {
    this.hit = 0;
    if (this.state === 'off' || this.body.isSleeping()) return;
    this.copyBody();
    const x = this.velocity.x - this.sent.x;
    const z = this.velocity.z - this.sent.z;
    this.hit = Math.hypot(x, z);
    // Police drive on after knocks that would shake anyone else.
    if (this.hit > (this.state === 'chasing' ? D.crash * 2.6 : D.crash)) {
      this.hitFrom.set(x / this.hit, 0, z / this.hit);
      this.ride.hurt((this.patrol ? 0.0045 : 0.009) * Math.max(0, this.hit - 1.6) ** 2);
      this.letGo();
      return;
    }
    if (this.state === 'chasing' && this.hit > 0.4) {
      this.speed = this.velocity.dot(this.forward);
      if (this.hit > D.crash) this.ride.hurt(0.0012 * this.hit * this.hit);
    }
    if (this.state !== 'driving' && this.state !== 'backing') return;
    if (this.hit > 0.4) this.speed = Math.max(0, this.velocity.dot(this.forward)); // a nudge
    const before = this.s;
    this.s = this.track.nearest(this.position.x, this.position.z, this.s);
    const moved = Math.max(0, this.s - before) * this.slope;
    this.shift = toward(this.shift, this.dodge, moved);
    if (this.s < this.track.length) return;
    this.s -= this.track.length;
    this.track = this.route.shift()!;
    if (this.dodge !== 0 && this.track.kind === 'lane') this.dodge = 0;
    this.enter();
  }

  private copyBody(): void {
    this.position.copy(this.body.translation() as Vector3);
    this.rotation.copy(this.body.rotation() as Quaternion);
    this.velocity.copy(this.body.linvel() as Vector3);
    this.forward.set(0, 0, 1).applyQuaternion(this.rotation);
  }

  /** How close to level the car sits: 1 on its wheels, -1 on its roof. */
  get upright(): number {
    return 1 - 2 * (this.rotation.x ** 2 + this.rotation.z ** 2);
  }

  /** After a crash, once everything has stopped moving: drive on, or give up. */
  recover(tracks: Track[]): void {
    if (this.state !== 'loose' || this.patrol) return;
    const resting = this.velocity.length() < 0.4;
    if (!resting) {
      if (this.time < 15) return;
    } else if (this.time < 2.2 + this.temper) return;
    if (this.ride.occupant === null && this.health > 0.55 && this.upright > 0.95) {
      this.state = 'parked';
      this.time = 0;
      this.braking = false;
      return;
    }
    let best: Track | null = null;
    let offset = 0;
    let along = 0;
    if (resting && this.upright > 0.95 && this.health > 0.55) {
      let nearest = 4.5;
      for (const t of tracks) {
        const s = t.nearest(this.position.x, this.position.z, t.length / 2);
        if (s < 0 || s > t.length - 1) continue;
        const p = t.at(s, spot);
        const away = Math.hypot(p.x - this.position.x, p.z - this.position.z);
        if (away > nearest || p.dx * this.forward.x + p.dz * this.forward.z < 0.4) continue;
        nearest = away;
        best = t;
        along = s;
        offset = (this.position.x - p.x) * p.dz - (this.position.z - p.z) * p.dx;
      }
    }
    if (!best || this.ride.occupant === null) {
      this.state = 'wrecked';
      return;
    }
    this.track = best;
    this.s = along;
    this.route.length = 0;
    this.enter();
    this.shift = offset;
    this.dodge = 0;
    this.slope = 0.5;
    this.accel = this.wantedAccel = this.bend = this.speed = 0;
    this.takeWheel();
  }
}

const UP = new Vector3(0, 1, 0);

const onBridge = (p: { x: number; y: number; z: number }): boolean => Math.abs(p.z - BRIDGE.z) < BRIDGE.wide && p.y > bridgeHeight(p.x) - 1.5;

function toward(from: number, to: number, step: number): number {
  return Math.abs(to - from) <= step ? to : from + Math.sign(to - from) * step;
}

/** Acceleration that keeps a safe distance to something gap metres ahead moving at speed lead. */
function follow(v: number, cruise: number, gap: number, lead: number, space = D.space, headway = D.headway): number {
  const free = 1 - (v / Math.max(0.1, cruise)) ** 4;
  const want = space + Math.max(0, v * headway + (v * (v - lead)) / (2 * Math.sqrt(D.accel * D.brake)));
  return Math.max(-D.panic, D.accel * (Math.max(-1.4, free) - (want / gap) ** 2));
}
