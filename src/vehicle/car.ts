import RAPIER from '@dimforge/rapier3d-compat';
import { MathUtils, Quaternion, Vector3 } from 'three';
import { TICK, groups } from '../core/physics';
import { PLAYER, SOLID, THIN, VEHICLE } from '../world/solids';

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
  driftGrip: 0.26, // rear grip while the handbrake is held
  catchSlide: 5, // how firmly a slide is straightened once the handbrake is off
  spring: 32,
};

export const WHEEL_RADIUS = 0.34;
/** Height of the body's origin above the road when parked. */
export const RIDE = 0.7;
export const HALF_WIDTH = 0.9;
export const HALF_LENGTH = 2.15;
const SPRING_LENGTH = 0.35;

/** Front left, front right, rear left, rear right. The car faces +z, so its left is +x. */
export const WHEELS = [
  { x: 0.78, z: 1.35, front: true },
  { x: -0.78, z: 1.35, front: true },
  { x: 0.78, z: -1.3, front: false },
  { x: -0.78, z: -1.3, front: false },
] as const;

export interface Pedals {
  /** 1 forward, -1 brake and reverse. */
  throttle: number;
  /** 1 left, -1 right. */
  steer: number;
  handbrake: boolean;
}

const PARKED: Pedals = { throttle: 0, steer: 0, handbrake: true };

/** Physics side of a drivable car, stepped at a fixed rate. */
export class Car {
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
  braking = false;
  driver: Pedals | null = null;
  readonly body: RAPIER.RigidBody;
  readonly vehicle: RAPIER.DynamicRayCastVehicleController;
  private left = new Vector3();
  private lastVelocity = new Vector3();

  constructor(private world: RAPIER.World, x: number, z: number, heading: number) {
    const { mass } = TUNING;
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, RIDE + 0.05, z)
        .setRotation(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), heading))
        // Weight sits low, which is what keeps it on its wheels in hard turns.
        .setAdditionalMassProperties(
          mass, { x: 0, y: -0.32, z: 0.05 }, { x: mass * 1.75, y: mass * 1.8, z: mass * 0.6 }, { x: 0, y: 0, z: 0, w: 1 },
        )
        .setAngularDamping(0.4)
        .setCanSleep(false)
        .setCcdEnabled(true), // stops it passing through walls at speed
    );
    const touches = groups(VEHICLE, SOLID | THIN | PLAYER | VEHICLE);
    const shell = (hx: number, hy: number, hz: number, y: number, dz: number) =>
      world.createCollider(
        RAPIER.ColliderDesc.roundCuboid(hx - 0.08, hy - 0.08, hz - 0.08, 0.08)
          .setTranslation(0, y, dz).setDensity(0).setFriction(0.25).setRestitution(0.1).setCollisionGroups(touches),
        this.body,
      );
    shell(HALF_WIDTH, 0.3, HALF_LENGTH, 0, 0);
    shell(0.74, 0.3, 1.05, 0.52, -0.3);

    this.vehicle = world.createVehicleController(this.body);
    this.vehicle.indexUpAxis = 1;
    this.vehicle.setIndexForwardAxis = 2;
    WHEELS.forEach((w, i) => {
      this.vehicle.addWheel(
        { x: w.x, y: -0.17, z: w.z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, SPRING_LENGTH, WHEEL_RADIUS,
      );
      this.vehicle.setWheelSuspensionStiffness(i, TUNING.spring);
      this.vehicle.setWheelSuspensionCompression(i, 3.4);
      this.vehicle.setWheelSuspensionRelaxation(i, 4.6);
      this.vehicle.setWheelMaxSuspensionTravel(i, 0.3);
      this.vehicle.setWheelMaxSuspensionForce(i, mass * 60);
      this.vehicle.setWheelSideFrictionStiffness(i, 1);
    });
    // Rapier freezes a new body for good if wheels act on it before its first step.
    world.step();
    this.read();
    this.previousPosition.copy(this.position);
    this.previousRotation.copy(this.rotation);
  }

  /** One physics tick. Call before world.step(), and read() after it. */
  tick(): void {
    this.previousPosition.copy(this.position);
    this.previousRotation.copy(this.rotation);
    const T = TUNING;
    const { throttle, steer, handbrake } = this.driver ?? PARKED;
    const fast = Math.min(1, Math.abs(this.speed) / T.topSpeed);

    // Full lock when parking, a few degrees at speed.
    const lock = MathUtils.lerp(T.steerFast, T.steerSlow, (1 - fast) ** 2.4);
    this.steering = MathUtils.damp(this.steering, steer * lock, T.steerRate * (steer === 0 ? 1.6 : 1), TICK);

    let engine = 0;
    let brake = 0;
    if (throttle > 0) {
      if (this.speed < -1) brake = T.brake;
      else engine = T.engine * throttle * Math.max(0, 1 - (this.speed / T.topSpeed) ** 2);
    } else if (throttle < 0) {
      if (this.speed > 1) brake = T.brake;
      else engine = -T.reverse * Math.max(0, 1 - Math.abs(this.speed) / T.reverseSpeed);
    } else {
      brake = T.coast;
    }
    this.braking = this.driver !== null && (brake === T.brake || handbrake);

    WHEELS.forEach((w, i) => {
      const drifting = handbrake && !w.front;
      this.vehicle.setWheelSteering(i, w.front ? this.steering : 0);
      // Mostly rear-wheel drive; some at the front keeps it easy to straighten out.
      this.vehicle.setWheelEngineForce(i, drifting ? 0 : engine * (w.front ? 0.15 : 0.35));
      this.vehicle.setWheelBrake(i, drifting ? T.handbrake : brake * (w.front ? 1.15 : 0.85));
      this.vehicle.setWheelFrictionSlip(i, drifting ? T.driftGrip : w.front ? T.grip : T.rearGrip);
    });
    const slip = Math.abs(this.velocity.dot(this.left));
    if (!handbrake && slip > 1.5 && this.wheelsDown > 2) {
      const spin = this.body.angvel();
      this.body.setAngvel({ x: spin.x, y: spin.y * Math.exp(-T.catchSlide * TICK), z: spin.z }, true);
    }
    this.vehicle.updateVehicle(TICK, undefined, groups(VEHICLE, SOLID | VEHICLE), (c) => c.parent()?.handle !== this.body.handle);
  }

  /** Copies the result of world.step(). */
  read(): void {
    this.position.copy(this.body.translation() as Vector3);
    this.rotation.copy(this.body.rotation() as Quaternion);
    this.velocity.copy(this.body.linvel() as Vector3);
    this.forward.set(0, 0, 1).applyQuaternion(this.rotation);
    this.left.set(1, 0, 0).applyQuaternion(this.rotation);
    this.speed = this.velocity.dot(this.forward);
    const change = this.lastVelocity.sub(this.velocity).multiplyScalar(-1 / TICK);
    this.sideForce = MathUtils.damp(this.sideForce, MathUtils.clamp(change.dot(this.left), -25, 25), 9, TICK);
    this.pushForce = MathUtils.damp(this.pushForce, MathUtils.clamp(change.dot(this.forward), -25, 25), 9, TICK);
    this.lastVelocity.copy(this.velocity);
  }

  get heading(): number {
    return Math.atan2(this.forward.x, this.forward.z);
  }

  get wheelsDown(): number {
    return WHEELS.filter((_, i) => this.vehicle.wheelIsInContact(i)).length;
  }

  /** Puts the car back on its wheels where it stands. */
  setUpright(): void {
    this.body.setTranslation({ x: this.position.x, y: this.position.y + 0.8, z: this.position.z }, true);
    this.body.setRotation(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), this.heading), true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.lastVelocity.set(0, 0, 0);
    this.read();
    this.previousPosition.copy(this.position);
    this.previousRotation.copy(this.rotation);
  }

  /** Somewhere beside the car where a person fits, best side first, or null if boxed in. */
  findExit(shape: RAPIER.Shape, centreHeight: number): Vector3 | null {
    const spots = [[1.45, 0.1], [-1.45, 0.1], [0, -2.75], [0, 2.75], [1.45, -1.6], [-1.45, -1.6]] as const;
    for (const [side, along] of spots) {
      const spot = this.position.clone().addScaledVector(this.left, side).addScaledVector(this.forward, along);
      const from = { x: spot.x, y: this.position.y + 0.6, z: spot.z };
      const ground = this.world.castRay(
        new RAPIER.Ray(from, { x: 0, y: -1, z: 0 }), 4, true, undefined, groups(PLAYER, SOLID),
      );
      if (!ground) continue;
      spot.y = from.y - ground.timeOfImpact + 0.03;
      // The way there must be clear too, so nobody steps out through a wall.
      const way = new Vector3(spot.x - this.position.x, 0, spot.z - this.position.z);
      const wall = this.world.castRay(
        new RAPIER.Ray({ x: this.position.x, y: this.position.y + 0.4, z: this.position.z }, way), 1, true,
        undefined, groups(PLAYER, SOLID),
      );
      const blocked = this.world.intersectionWithShape(
        { x: spot.x, y: spot.y + centreHeight, z: spot.z }, { x: 0, y: 0, z: 0, w: 1 }, shape,
        undefined, groups(PLAYER, SOLID | THIN | VEHICLE),
      );
      if (!wall && !blocked) return spot;
    }
    return null;
  }
}
