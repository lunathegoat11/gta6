import RAPIER from '@dimforge/rapier3d-compat';
import { MathUtils, Quaternion, Vector3 } from 'three';
import { GRAVITY, TICK, groups } from '../core/physics';
import { edgeToward, exitBeside } from './beside';
import { Ride, SIZES, WHEEL } from './ride';
import { PLAYER, SOLID, THIN, TRAFFIC, VEHICLE } from '../world/solids';

/** Handling numbers, gathered in one place for tuning. Metres, kilograms, seconds. */
export const TUNING = {
  mass: 1250,
  topSpeed: 38,
  reverseSpeed: 11,
  engine: 9000, // newtons at standstill, fading to nothing at top speed
  reverse: 6500,
  brake: 62, // impulse per wheel per tick
  handbrake: 45,
  coast: 5, // slowing down with no pedal pressed
  steerSlow: 0.62, // radians of wheel angle when crawling
  steerFast: 0.07, // and at top speed
  steerRate: 5.5,
  grip: 0.9,
  rearGrip: 0.9,
  slideGrip: 0.55, // friction of rear tires that are scrubbing instead of rolling
  letGo: 9, // how fast the rear breaks loose when the handbrake is pulled, per second
  bite: 1.5, // how fast it grips again after release: about two thirds of a second
  bitePower: 0.6, // slower while still on the gas and turning, so a slide can be held
  spinSpeed: 25, // surface speed of rear tires spun up by gas and handbrake together
  powerSpin: 9, // extra wheelspin that keeps a slide going on the gas alone
  counterSteer: 0.95, // how much the front wheels turn into a slide on their own
  driftAngle: 0.72, // with the gas on, slides settle near this angle (41 degrees) instead of spinning
  spinLimit: 2.6, // fastest rotation in a slide, radians per second
  catchSlide: 5, // how firmly the car straightens once its tires grip again
  spring: 32,
  minorHit: 1.2, // speed change below this does no harm, metres per second
  // Health lost per (m/s)² beyond a knock the bumper takes. Into a wall: nothing at 5 mph, 3% at 20, a third at 40, most of it at 60.
  fragility: 0.0015,
  bumper: 1.6,
  crashTime: 0.13, // seconds that count as one crash
  belt: 7, // m/s of a crash that the driver walks away from unhurt
  injury: 0.0013, // health lost by the driver per (m/s)² beyond that
  tipFrom: 7, // hits harder than this at a corner lift that side of the car
  tip: 0.7, // share of the hit turned into lift
  limp: 0.45, // engine power left when wrecked
};

export const WHEEL_RADIUS = WHEEL;
/** Height of the body's origin above the road when parked. */
export const RIDE = 0.7;
const SPRING_LENGTH = 0.35;

interface Wheel { x: number; z: number; front: boolean }

export interface Pedals {
  /** 1 forward, -1 brake and reverse. */
  throttle: number;
  /** 1 left, -1 right. */
  steer: number;
  handbrake: boolean;
}

/** One tick's worth of collision, strongest first in what it reports. */
export interface Impact {
  point: Vector3;
  /** Unit vector of the push on the car. */
  direction: Vector3;
  /** How much the car's speed changed, metres per second. */
  strength: number;
  /** Half the width of the contact: 0 for a post, about 0.9 for a flat wall. */
  spread: number;
  /** Speed this same crash had already taken in the ticks before. */
  before?: number;
}

/** Nobody at the wheel of a car still rolling. */
export const ROLLING: Pedals = { throttle: 0, steer: 0, handbrake: false };

const PARKED: Pedals = { throttle: 0, steer: 0, handbrake: true };

/** Physics side of a drivable car, stepped at a fixed rate. */
export class Car {
  /** How well any tire holds the road today: 1 when it is dry. */
  static road = 1;
  readonly position = new Vector3();
  readonly rotation = new Quaternion();
  readonly previousPosition = new Vector3();
  readonly previousRotation = new Quaternion();
  readonly velocity = new Vector3();
  readonly forward = new Vector3();
  /** Speed along the car's nose; negative when reversing. */
  speed = 0;
  /** Sideways and forward acceleration, smoothed, for body lean. */
  sideForce = 0;
  pushForce = 0;
  steering = 0;
  /** 0 when the rear tires grip, 1 when they have fully let go. */
  slide = 0;
  /** Speed of the rear tires' surface: zero when locked, above road speed when spinning. */
  rearSpin = 0;
  /** How hard each tire is scrubbing the road, 0 to 1. Order as in wheels. */
  readonly skid = [0, 0, 0, 0];
  braking = false;
  driver: Pedals | null = null;
  /** Which car this is: its looks, its damage and who sits in it. Changes when the player steals another. */
  ride: Ride;
  halfWidth = 0.96;
  halfLength = 2.36;
  /** Front left, front right, rear left, rear right. The car faces +z, so its left is +x. */
  readonly wheels: Wheel[] = [];
  /** It blew up this tick. */
  exploded = false;
  /** Hits taken this tick. Emptied by the next one. */
  readonly impacts: Impact[] = [];
  /** What this tick's crash costs whoever sits inside, in health. */
  whiplash = 0;
  /** Velocity just before the crash. */
  readonly beforeCrash = new Vector3();
  /** The crash under way: how much speed it has taken so far, and for how long it has been going on. */
  crash = 0;
  private crashFor = Infinity;
  /** Set while bodywork is grinding along something: how fast, and where. */
  scrapeSpeed = 0;
  readonly scrapeAt = new Vector3();
  readonly body: RAPIER.RigidBody;
  readonly vehicle: RAPIER.DynamicRayCastVehicleController;
  private left = new Vector3();
  private push = new Vector3();
  private shells: RAPIER.Collider[] = [];
  /** Weight compared with the car all the numbers above were tuned for. */
  private heft = 1;
  private beforeStep = new Vector3();
  private jolt = new Vector3();
  private lastVelocity = new Vector3();
  /** How fast the direction of travel is turning, radians per second. */
  private pathTurn = 0;

  constructor(private world: RAPIER.World, x: number, z: number, heading: number, ride = new Ride('coupe', 0xb23a2e)) {
    this.ride = ride;
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, RIDE + 0.05, z)
        .setRotation(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), heading))
        .setAngularDamping(0.4)
        .setCanSleep(false)
        .setCcdEnabled(true), // stops it passing through walls at speed
    );
    this.vehicle = world.createVehicleController(this.body);
    this.vehicle.indexUpAxis = 1;
    this.vehicle.setIndexForwardAxis = 2;
    for (let i = 0; i < 4; i++) {
      this.vehicle.addWheel({ x: 0, y: -0.17, z: 0 }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, SPRING_LENGTH, WHEEL_RADIUS);
      this.vehicle.setWheelSuspensionStiffness(i, TUNING.spring);
      this.vehicle.setWheelSuspensionCompression(i, 3.4);
      this.vehicle.setWheelSuspensionRelaxation(i, 4.6);
      this.vehicle.setWheelMaxSuspensionTravel(i, 0.3);
      this.vehicle.setWheelSideFrictionStiffness(i, 1);
    }
    this.refit(ride);
    // Rapier freezes a new body for good if wheels act on it before its first step.
    world.step();
    this.beforeStep.copy(this.body.linvel() as Vector3);
    this.read();
    this.previousPosition.copy(this.position);
    this.previousRotation.copy(this.rotation);
  }

  get health(): number {
    return this.ride.health;
  }

  /** Becomes another car: size, weight and wheels. It stays where it is until setPose(). */
  refit(ride: Ride): void {
    this.ride = ride;
    const { width, length, height, mass, axle } = SIZES[ride.kind];
    this.halfWidth = width / 2;
    this.halfLength = length / 2;
    this.heft = mass / TUNING.mass;
    // Weight sits low, which is what keeps it on its wheels in hard turns.
    this.body.setAdditionalMassProperties(
      mass, { x: 0, y: -0.32 + (height - 1.4) * 0.2, z: 0.05 }, { x: mass * 1.75, y: mass * 1.8, z: mass * 0.6 },
      { x: 0, y: 0, z: 0, w: 1 }, true,
    );
    for (const c of this.shells) this.world.removeCollider(c, true);
    const touches = groups(VEHICLE, SOLID | THIN | PLAYER | VEHICLE | TRAFFIC);
    const shell = (hx: number, hy: number, hz: number, y: number, dz: number) =>
      this.world.createCollider(
        RAPIER.ColliderDesc.roundCuboid(hx - 0.08, hy - 0.08, hz - 0.08, 0.08)
          .setTranslation(0, y, dz).setDensity(0).setFriction(0.25).setRestitution(0.1).setCollisionGroups(touches),
        this.body,
      );
    const tall = (height - RIDE - 0.18) / 2;
    this.shells = [
      shell(this.halfWidth, 0.3, this.halfLength, 0, 0),
      ride.kind === 'van' || ride.kind === 'ambulance' || ride.kind === 'suv' ? shell(0.86, tall, this.halfLength - 0.75, tall + 0.18, -0.6) : shell(0.7, 0.3, 0.95, 0.5, -0.45),
    ];
    this.wheels.length = 0;
    for (const front of [true, false]) for (const side of [1, -1]) {
      const w = { x: side * (this.halfWidth - 0.12), z: front ? axle : -axle, front };
      const i = this.wheels.push(w) - 1;
      this.vehicle.setWheelChassisConnectionPointCs(i, { x: w.x, y: -0.17, z: w.z });
      this.vehicle.setWheelMaxSuspensionForce(i, mass * 60);
    }
  }

  /** One physics tick. Call before world.step(), and read() after it. */
  tick(): void {
    this.exploded = this.ride.tick(TICK) === 'exploded';
    this.previousPosition.copy(this.position);
    this.previousRotation.copy(this.rotation);
    this.impacts.length = 0;
    this.whiplash = 0;
    this.crashFor += TICK;
    const T = TUNING;
    const { throttle, steer, handbrake } = this.driver ?? PARKED;
    const { speed: quick, grip } = SIZES[this.ride.kind];
    const topSpeed = T.topSpeed * quick;
    const fast = Math.min(1, Math.abs(this.speed) / topSpeed);

    // Full lock when parking, a few degrees at speed.
    const lock = MathUtils.lerp(T.steerFast, T.steerSlow, (1 - fast) ** 2.4);
    const drift = this.driver && this.speed > 3 ? this.slipAngle : 0;
    // In a slide the driver gets more lock, and the front wheels follow the direction of travel.
    const aim = steer * MathUtils.lerp(lock, Math.max(lock, 0.3), this.slide) + drift * T.counterSteer * this.slide;
    this.steering = MathUtils.damp(
      this.steering, MathUtils.clamp(aim, -T.steerSlow, T.steerSlow), T.steerRate * (steer === 0 ? 1.6 : 1), TICK,
    );

    // Rear tires let go quickly and find their grip again gradually.
    if (this.driver && handbrake) this.slide = Math.min(1, this.slide + T.letGo * TICK);
    else {
      const holding = throttle > 0 && steer !== 0 && Math.abs(drift) > 0.15;
      this.slide = Math.max(0, this.slide - (holding ? T.bitePower : T.bite) * TICK);
    }

    let engine = 0;
    let brake = 0;
    // Fades once health is below half. A burnt-out car has none.
    const power = this.ride.burnt ? 0 : SIZES[this.ride.kind].power * MathUtils.lerp(T.limp, 1, Math.min(1, this.health * 2));
    if (throttle > 0) {
      if (this.speed < -1) brake = T.brake;
      else engine = T.engine * power * throttle * Math.max(0, 1 - (this.speed / topSpeed) ** 2);
    } else if (throttle < 0) {
      if (this.speed > 1) brake = T.brake;
      else engine = -T.reverse * Math.sign(power) * Math.max(0, 1 - Math.abs(this.speed) / T.reverseSpeed);
    } else {
      brake = T.coast;
    }
    // The handbrake locks the rear wheels, but with gas they spin instead, so the car keeps moving.
    const spinning = handbrake && throttle !== 0 && brake === 0;
    const locked = handbrake && !spinning;
    let surface = this.speed;
    if (locked) surface = 0;
    else if (spinning) surface = throttle * (throttle > 0 ? T.spinSpeed : T.reverseSpeed);
    else if (throttle > 0) surface += T.powerSpin * this.slide;
    this.rearSpin = MathUtils.damp(this.rearSpin, surface, locked ? 25 : 9, TICK);
    this.braking = this.driver !== null && (brake === T.brake || locked);

    this.wheels.forEach((w, i) => {
      this.vehicle.setWheelSteering(i, w.front ? this.steering : 0);
      // Rapier handles tires that grip; scrub() takes over as the rear ones let go.
      const hold = w.front ? 1 : 1 - this.slide;
      // Mostly rear-wheel drive; some at the front keeps it easy to straighten out.
      this.vehicle.setWheelEngineForce(i, spinning ? 0 : engine * this.heft * (w.front ? 0.15 : 0.35) * hold);
      this.vehicle.setWheelBrake(i, (locked && !w.front ? T.handbrake : brake * (w.front ? 1.15 : 0.85)) * hold * this.heft);
      this.vehicle.setWheelFrictionSlip(i, (w.front ? T.grip : T.rearGrip * hold) * grip * Car.road);
    });
    const slip = Math.abs(this.velocity.dot(this.left));
    if (this.driver && this.wheelsDown > 2) {
      const spin = this.body.angvel();
      let turn = spin.y;
      if (!handbrake && slip > 1.5) turn *= Math.exp(-T.catchSlide * (1 - this.slide) * TICK);
      if (throttle > 0 && this.slide > 0 && this.speed > 3) {
        // Rotation may keep up with the bend, but only add to the slide until it reaches its angle.
        // Steering into the bend holds the full angle, letting go halves it, steering away swings it over.
        const outward = -Math.sign(drift);
        const angle = T.driftAngle * (steer === 0 ? 0.5 : steer * outward > 0 ? 1 : 0);
        const most = this.pathTurn * outward + (angle - Math.abs(drift)) * 5;
        if (turn * outward > most) turn = MathUtils.damp(turn, most * outward, 14, TICK);
      }
      if (Math.abs(turn) > T.spinLimit) turn = MathUtils.damp(turn, Math.sign(turn) * T.spinLimit, 8, TICK);
      this.body.setAngvel({ x: spin.x, y: turn, z: spin.z }, true);
    }
    this.vehicle.updateVehicle(TICK, undefined, groups(VEHICLE, SOLID | VEHICLE | TRAFFIC), (c) => c.parent()?.handle !== this.body.handle);
    if (this.slide > 0) this.scrub();
    const v = this.body.linvel();
    // With the brake on and nobody in it, a car on a curb must not creep.
    if (!this.driver && Math.hypot(v.x, v.z) < 0.3 && this.wheelsDown > 1) this.body.setLinvel({ x: 0, y: v.y, z: 0 }, true);
    this.beforeStep.copy(this.body.linvel() as Vector3);
  }

  /**
   * Friction of rear tires that are sliding. It pushes against the direction the rubber scrubs over
   * the road: backward for a locked wheel, mostly forward for a spinning one. That is what lets the
   * gas pedal carry a drift.
   */
  private scrub(): void {
    this.wheels.forEach((w, i) => {
      const contact = this.vehicle.wheelContactPoint(i);
      if (w.front || !contact || !this.vehicle.wheelIsInContact(i)) return;
      const v = this.body.velocityAtPoint(contact);
      const along = this.rearSpin - (v.x * this.forward.x + v.z * this.forward.z);
      const across = -(v.x * this.left.x + v.z * this.left.z);
      const load = this.vehicle.wheelSuspensionForce(i) ?? 0;
      const push = (TUNING.slideGrip * this.slide * load * TICK) / Math.max(1, Math.hypot(along, across));
      this.push.set(0, 0, 0).addScaledVector(this.forward, along * push).addScaledVector(this.left, across * push);
      this.body.applyImpulseAtPoint(this.push, contact, true);
    });
  }

  /** Copies the result of world.step(). */
  read(): void {
    this.position.copy(this.body.translation() as Vector3);
    this.rotation.copy(this.body.rotation() as Quaternion);
    this.velocity.copy(this.body.linvel() as Vector3);
    this.forward.set(0, 0, 1).applyQuaternion(this.rotation);
    this.left.set(1, 0, 0).applyQuaternion(this.rotation);
    this.speed = this.velocity.dot(this.forward);
    const flat = Math.hypot(this.velocity.x, this.velocity.z);
    const bend = this.velocity.x * this.lastVelocity.z - this.velocity.z * this.lastVelocity.x;
    this.pathTurn = MathUtils.damp(this.pathTurn, flat > 2 ? bend / (flat * flat * TICK) : 0, 10, TICK);
    const change = this.lastVelocity.sub(this.velocity).multiplyScalar(-1 / TICK);
    this.sideForce = MathUtils.damp(this.sideForce, MathUtils.clamp(change.dot(this.left), -25, 25), 9, TICK);
    this.pushForce = MathUtils.damp(this.pushForce, MathUtils.clamp(change.dot(this.forward), -25, 25), 9, TICK);
    this.lastVelocity.copy(this.velocity);
    this.measureSkids();
    this.readContacts();
  }

  /**
   * Finds out what the car hit. Tires and gravity have already had their say in tick(), so any
   * further change of speed across world.step() came from bodywork touching something.
   */
  private readContacts(): void {
    this.scrapeSpeed = 0;
    this.jolt.copy(this.velocity).sub(this.beforeStep);
    this.jolt.y += GRAVITY * TICK;
    const strength = this.jolt.length();
    if (strength < 0.02) return;

    const point = new Vector3();
    const points: Vector3[] = [];
    let weight = 0;
    for (const shell of this.shells) {
      this.world.contactPairsWith(shell, (other) => {
        this.world.contactPair(shell, other, (manifold) => {
          for (let i = 0; i < manifold.numSolverContacts(); i++) {
            const at = manifold.solverContactPoint(i);
            if (!at || manifold.solverContactDist(i) > 0.03) continue;
            const p = new Vector3(at.x, at.y, at.z);
            points.push(p);
            point.add(p);
            weight++;
          }
        });
      });
    }
    if (weight === 0) return;
    point.divideScalar(weight);
    const direction = this.jolt.clone().divideScalar(strength);

    const v = this.body.velocityAtPoint(point);
    this.push.set(v.x, v.y, v.z);
    this.push.addScaledVector(direction, -this.push.dot(direction));
    this.scrapeSpeed = this.push.length();
    this.scrapeAt.copy(point);

    if (strength < TUNING.minorHit) return;
    this.hurt(strength);
    const spread = Math.max(...points.map((p) => p.distanceTo(point)));
    this.impacts.push({ point, direction, strength, spread, before: this.crash - strength });
    this.tipOver(point, direction, strength);
  }

  /**
   * Bumpers ride up on what they hit. A square hit lifts nothing; a fast one on a corner
   * rolls the car, and a hard enough one puts it on its roof.
   */
  private tipOver(point: Vector3, direction: Vector3, strength: number): void {
    const T = TUNING;
    if (strength < T.tipFrom || direction.y > 0.6 || this.wheelsDown < 2) return;
    const side = MathUtils.clamp(this.push.copy(point).sub(this.position).dot(this.left) / this.halfWidth, -1, 1);
    if (Math.abs(side) < 0.35) return;
    const lift = T.mass * this.heft * (strength - T.tipFrom * 0.5) * T.tip * Math.abs(side);
    this.body.applyImpulse({ x: 0, y: lift * 0.55, z: 0 }, true);
    this.push.copy(this.forward).multiplyScalar(lift * this.halfWidth * Math.sign(side));
    this.body.applyTorqueImpulse(this.push, true);
  }

  /**
   * One crash takes a few ticks, and what counts is the speed lost over all of them: twice as fast is
   * more than four times as bad.
   */
  private hurt(strength: number): void {
    const T = TUNING;
    if (this.crashFor > T.crashTime) {
      this.crash = this.crashFor = 0;
      this.beforeCrash.copy(this.beforeStep);
    }
    const before = this.crash;
    this.crash += strength;
    const cost = (from: number, by: number) => by * (Math.max(0, this.crash - from) ** 2 - Math.max(0, before - from) ** 2);
    this.ride.hurt(cost(T.bumper, T.fragility));
    this.whiplash += cost(T.belt, T.injury);
  }

  /** Lost speed from breaking or throwing something light, which Rapier isn't asked to work out. */
  slow(direction: Vector3, speed: number, point: Vector3): void {
    this.push.copy(direction).multiplyScalar(-speed * TUNING.mass); // the same push slows a heavy car less
    this.body.applyImpulse(this.push, true);
    this.beforeStep.copy(this.body.linvel() as Vector3);
    if (speed < 0.5) return;
    this.ride.hurt(0.0016 * (speed * 4) ** 2);
    this.impacts.push({ point: point.clone(), direction: direction.clone().negate(), strength: speed * 4, spread: 0 });
  }

  /** Thrown by an explosion: a sudden change of velocity, and the harm it does. Call between tick() and world.step(). */
  blast(push: Vector3, harm: number): void {
    const mass = TUNING.mass * this.heft;
    this.body.applyImpulse(this.push.copy(push).multiplyScalar(mass), true);
    this.body.applyTorqueImpulse(this.push.set(push.z, 0, -push.x).multiplyScalar(mass * 0.35), true);
    this.beforeStep.copy(this.body.linvel() as Vector3);
    this.ride.hurt(harm);
    const strength = Math.min(18, push.length() * 1.6);
    const direction = push.clone().setY(0);
    if (strength < 1 || direction.lengthSq() < 0.01) return;
    direction.normalize();
    const point = edgeToward(this.position, this.forward, this.halfWidth, this.halfLength, direction, -1);
    this.impacts.push({ point, direction, strength, spread: 0.8 });
  }

  private measureSkids(): void {
    this.wheels.forEach((w, i) => {
      this.skid[i] = 0;
      const contact = this.vehicle.wheelContactPoint(i);
      if (!contact || !this.vehicle.wheelIsInContact(i)) return;
      const v = this.body.velocityAtPoint(contact);
      const along = v.x * this.forward.x + v.z * this.forward.z;
      const across = v.x * this.left.x + v.z * this.left.z;
      const angle = w.front ? this.steering : 0;
      const sideways = Math.abs(across * Math.cos(angle) - along * Math.sin(angle));
      const slipping = w.front ? 0 : Math.abs(this.rearSpin - along) * this.slide;
      this.skid[i] = MathUtils.smoothstep(Math.hypot(sideways, slipping), 1.6, 5);
    });
  }

  /** Angle between where the car points and where it is going; positive when sliding to its left. */
  get slipAngle(): number {
    const across = this.velocity.dot(this.left);
    return Math.hypot(across, this.speed) < 1.5 ? 0 : Math.atan2(across, Math.abs(this.speed));
  }

  get heading(): number {
    return Math.atan2(this.forward.x, this.forward.z);
  }

  get wheelsDown(): number {
    return this.wheels.filter((_, i) => this.vehicle.wheelIsInContact(i)).length;
  }

  get upsideDown(): boolean {
    return this.wheelsDown < 2 && this.rotation.x ** 2 + this.rotation.z ** 2 > 0.12; // leaning over 40 degrees
  }

  /** Puts the car back on its wheels where it stands, good as new unless told otherwise. */
  setUpright(mend = true): void {
    const { x, y, z } = this.position;
    if (mend) return this.placeAt(x, y + 0.8, z, this.heading);
    this.setPose(new Vector3(x, y + 0.8, z), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), this.heading), new Vector3());
  }

  /** Moves the car somewhere else, standing still and good as new. */
  placeAt(x: number, y: number, z: number, heading: number): void {
    this.ride.renew();
    this.setPose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), heading), new Vector3());
  }

  /** Moves the car as it is, damage and all. */
  setPose(at: Vector3, turn: Quaternion, velocity: Vector3): void {
    this.body.setTranslation(at, true);
    this.body.setRotation(turn, true);
    this.body.setLinvel(velocity, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.slide = this.rearSpin = this.steering = this.scrapeSpeed = 0;
    this.lastVelocity.copy(velocity);
    this.beforeStep.copy(velocity).y -= GRAVITY * TICK;
    this.read();
    this.impacts.length = 0;
    this.previousPosition.copy(this.position);
    this.previousRotation.copy(this.rotation);
  }

  /** Somewhere beside the car where a person fits, best side first, or null if boxed in. */
  findExit(shape: RAPIER.Shape, centreHeight: number): Vector3 | null {
    return exitBeside(this.world, this.body, this.position, this.heading, this.halfWidth, this.halfLength, shape, centreHeight);
  }
}
