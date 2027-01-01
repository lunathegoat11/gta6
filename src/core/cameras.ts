import RAPIER from '@dimforge/rapier3d-compat';
import { Euler, MathUtils, Vector2, Vector3, type PerspectiveCamera } from 'three';
import type { Car } from '../vehicle/car';
import { CAMERA_ONLY, SOLID, VEHICLE } from '../world/solids';
import type { Input } from './input';
import { groups } from './physics';
import { settings } from './settings';

const SPEED = 0.0022;
const LENS = 0.25; // clearance kept from walls, larger than the near plane's corners

const ball = new RAPIER.Ball(LENS);

/** How far the camera can back away from a point before touching something. */
function clearDistance(
  world: RAPIER.World, from: Vector3, back: Vector3, wanted: number, ignore?: RAPIER.RigidBody,
): number {
  const hit = world.castShape(
    from, { x: 0, y: 0, z: 0, w: 1 }, back, ball, 0, wanted, true,
    undefined, groups(0xffff, SOLID | CAMERA_ONLY | VEHICLE), undefined, ignore,
  );
  return hit ? Math.max(0.05, hit.time_of_impact - 0.02) : wanted;
}

/** Orbits the player and moves closer when something is in the way. */
export class FollowCamera {
  yaw: number;
  private pitch = -0.17;
  private wanted = 4.4;
  private distance = 4.4;
  /** Slower while looking down the sights. */
  steady = 1;
  private pivotY: number | null = null;
  private delta = new Vector2();
  private look = new Euler(0, 0, 0, 'YXZ');
  private back = new Vector3();
  private pivot = new Vector3();
  private side = new Vector3();

  constructor(private camera: PerspectiveCamera, private world: RAPIER.World, yaw: number) {
    this.yaw = yaw;
  }

  /** The gun jumps in the hand. */
  kick(up: number, aside: number): void {
    this.pitch = Math.min(0.6, this.pitch + up);
    this.yaw += aside;
  }

  /** Start again behind someone, for example after they get out of a car. */
  reset(yaw: number): void {
    this.yaw = yaw;
    this.pitch = -0.17;
    this.pivotY = null;
    this.distance = this.wanted;
  }

  /** Call before moving the player, so movement uses this frame's view direction. */
  turn(input: Input): void {
    input.takeLook(this.delta);
    this.yaw -= this.delta.x * SPEED * settings.mouse * this.steady;
    this.pitch = MathUtils.clamp(this.pitch - this.delta.y * SPEED * settings.mouse * this.steady * (settings.invert ? -1 : 1), -1.25, 0.6);
    this.wanted = MathUtils.clamp(this.wanted * Math.exp(input.takeScroll() * 0.001), 2, 8);
  }

  /** How far it has moved in over the shoulder, 0 to 1. */
  close = 0;

  /** feet is the player's drawn position. aiming brings it in over the right shoulder. Returns the distance to the player. */
  follow(feet: Vector3, dt: number, aiming = false): number {
    const before = this.close;
    this.close = MathUtils.damp(this.close, aiming ? 1 : 0, 11, dt);
    this.pitch += (this.close - before) * 0.13; // from looking down on them to looking level
    // Height follows with a slight lag, which hides the pop of stepping up a curb.
    const height = feet.y + 1.55;
    this.pivotY = this.pivotY === null ? height : MathUtils.damp(this.pivotY, height, 18, dt);
    this.pivotY = MathUtils.clamp(this.pivotY, height - 0.4, height + 0.4);

    this.look.set(this.pitch, this.yaw, 0);
    this.camera.quaternion.setFromEuler(this.look);
    this.back.set(0, 0, 1).applyQuaternion(this.camera.quaternion);
    this.pivot.set(feet.x, this.pivotY, feet.z);
    if (this.close > 0.01) {
      // Sideways first, as far as walls allow, then back.
      this.side.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      this.pivot.addScaledVector(this.side, clearDistance(this.world, this.pivot, this.side, 0.62 * this.close));
    }
    const wanted = MathUtils.lerp(this.wanted, Math.min(this.wanted, 2), this.close);
    const free = clearDistance(this.world, this.pivot, this.back, wanted);
    // Pull in at once so walls never cross the view; ease back out.
    this.distance = free < this.distance ? free : MathUtils.damp(this.distance, free, 6, dt);
    this.camera.position.copy(this.back).multiplyScalar(this.distance).add(this.pivot);
    return this.distance;
  }
}

const DRIVE_PITCH = -0.2;

/** Trails the car, swings wide in slides and returns behind it when the mouse is left alone. */
export class ChaseCamera {
  private yaw = 0;
  private lookYaw = 0;
  private pitch = DRIVE_PITCH;
  private wanted = 6.4;
  private distance = 6.4;
  private idle = 10;
  private delta = new Vector2();
  private look = new Euler(0, 0, 0, 'YXZ');
  private back = new Vector3();
  private pivot = new Vector3();
  /** Field of view widens with speed. */
  fov = 62;

  constructor(private camera: PerspectiveCamera, private world: RAPIER.World) {}

  start(car: Car): void {
    this.yaw = car.heading + Math.PI;
    this.lookYaw = 0;
    this.pitch = DRIVE_PITCH;
    this.distance = 3;
    this.fov = 62;
  }

  follow(car: Car, at: Vector3, input: Input, dt: number): void {
    input.takeLook(this.delta);
    this.idle = this.delta.lengthSq() > 0 ? 0 : this.idle + dt;
    this.lookYaw -= this.delta.x * SPEED * settings.mouse;
    this.pitch = MathUtils.clamp(this.pitch - this.delta.y * SPEED * settings.mouse * (settings.invert ? -1 : 1), -1.2, 0.25);
    this.wanted = MathUtils.clamp(this.wanted * Math.exp(input.takeScroll() * 0.001), 4.5, 12);

    // Follow partly where the car is going, partly where it points, so drifts show the car's side.
    const speed = Math.hypot(car.velocity.x, car.velocity.z);
    let target = car.heading;
    if (car.speed > 4) target += wrap(Math.atan2(car.velocity.x, car.velocity.z) - car.heading) * 0.5;
    this.yaw += wrap(target + Math.PI - this.yaw) * (1 - Math.exp(-(3 + speed * 0.12) * dt));
    if (this.idle > 1.2 && speed > 2) {
      const ease = 1 - Math.exp(-3 * dt);
      this.lookYaw -= wrap(this.lookYaw) * ease;
      this.pitch += (DRIVE_PITCH - this.pitch) * ease;
    }

    this.look.set(this.pitch, this.yaw + this.lookYaw, 0);
    this.camera.quaternion.setFromEuler(this.look);
    this.back.set(0, 0, 1).applyQuaternion(this.camera.quaternion);
    this.pivot.copy(at).setY(at.y + 0.95);
    const rush = Math.min(1, speed / 35);
    const free = clearDistance(this.world, this.pivot, this.back, this.wanted + rush * 1.4, car.body);
    this.distance = free < this.distance ? free : MathUtils.damp(this.distance, free, 5, dt);
    this.camera.position.copy(this.back).multiplyScalar(this.distance).add(this.pivot);
    this.fov = MathUtils.damp(this.fov, 62 + rush * 14, 4, dt);
  }
}

/** Shortest way around the circle. */
function wrap(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/** Free camera for looking around the city while building it. */
export class FlyCamera {
  private look = new Euler(0, 0, 0, 'YXZ');
  private velocity = new Vector3();
  private wish = new Vector3();
  private delta = new Vector2();
  private speed = 14;

  constructor(private camera: PerspectiveCamera) {}

  /** Take over from wherever the camera is now. */
  start(): void {
    this.look.setFromQuaternion(this.camera.quaternion, 'YXZ');
    this.velocity.set(0, 0, 0);
  }

  update(input: Input, dt: number): void {
    input.takeLook(this.delta);
    this.look.y -= this.delta.x * SPEED * settings.mouse;
    this.look.x = MathUtils.clamp(this.look.x - this.delta.y * SPEED * settings.mouse, -1.56, 1.56);
    this.camera.quaternion.setFromEuler(this.look);
    this.speed = MathUtils.clamp(this.speed * Math.exp(-input.takeScroll() * 0.001), 2, 60);

    this.wish.set(input.right, 0, -input.forward).applyQuaternion(this.camera.quaternion);
    this.wish.y += input.axis(['KeyE'], ['KeyQ']);
    if (this.wish.lengthSq() > 0) this.wish.normalize().multiplyScalar(this.speed * (input.fast ? 3 : 1));
    this.velocity.lerp(this.wish, 1 - Math.exp(-10 * dt));
    const p = this.camera.position.addScaledVector(this.velocity, dt);
    p.set(MathUtils.clamp(p.x, -240, 640), MathUtils.clamp(p.y, 0.6, 160), MathUtils.clamp(p.z, -320, 320));
  }
}

/** Looks at whoever is speaking, over the shoulder of whoever listens. */
export class TalkCamera {
  private at = new Vector3();
  private on = new Vector3();
  private want = new Vector3();
  private aim = new Vector3();
  private fresh = true;

  constructor(private camera: PerspectiveCamera, private world: RAPIER.World) {}

  end(): void {
    this.fresh = true;
  }

  /** Both at their feet. tall is the height of the speaker's eyes above theirs. */
  frame(speaker: Vector3, listener: Vector3, tall: number, dt: number): void {
    const { want, aim } = this;
    aim.copy(listener).sub(speaker).setY(0);
    if (aim.lengthSq() < 0.01) aim.set(0, 0, 1);
    aim.normalize();
    // A little to the side, so that it isn't a passport photo.
    const [c, s] = [Math.cos(0.42), Math.sin(0.42)];
    this.back.set(aim.x * c + aim.z * s, 0.03, aim.z * c - aim.x * s).normalize();
    aim.copy(speaker);
    aim.y += tall - 0.07;
    const free = clearDistance(this.world, aim, this.back, 1.75);
    want.copy(aim).addScaledVector(this.back, free);
    if (this.fresh) {
      this.at.copy(want);
      this.on.copy(aim);
      this.fresh = false;
    }
    const ease = 1 - Math.exp(-5 * dt);
    this.at.lerp(want, ease);
    this.on.lerp(aim, ease);
    this.camera.position.copy(this.at);
    // The face belongs in the upper half: the text box takes the lower one.
    this.camera.lookAt(this.want.copy(this.on).setY(this.on.y - 0.3));
  }
  private back = new Vector3();
}
