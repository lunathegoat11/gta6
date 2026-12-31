import RAPIER from '@dimforge/rapier3d-compat';
import { Euler, MathUtils, Vector2, Vector3, type PerspectiveCamera } from 'three';
import { CAMERA_ONLY, SOLID } from '../world/solids';
import type { Input } from './input';
import { groups } from './physics';

const SENSITIVITY = 0.0022;
const LENS = 0.25; // clearance kept from walls, larger than the near plane's corners

/** Orbits the player and moves closer when something is in the way. */
export class FollowCamera {
  yaw: number;
  private pitch = -0.17;
  private wanted = 4.4;
  private distance = 4.4;
  private pivotY: number | null = null;
  private delta = new Vector2();
  private look = new Euler(0, 0, 0, 'YXZ');
  private back = new Vector3();
  private ball = new RAPIER.Ball(LENS);

  constructor(private camera: PerspectiveCamera, private world: RAPIER.World, yaw: number) {
    this.yaw = yaw;
  }

  /** Call before moving the player, so movement uses this frame's view direction. */
  turn(input: Input): void {
    input.takeLook(this.delta);
    this.yaw -= this.delta.x * SENSITIVITY;
    this.pitch = MathUtils.clamp(this.pitch - this.delta.y * SENSITIVITY, -1.25, 0.6);
    this.wanted = MathUtils.clamp(this.wanted * Math.exp(input.takeScroll() * 0.001), 2, 8);
  }

  /** feet is the player's drawn position. Returns the distance to the player. */
  follow(feet: Vector3, dt: number): number {
    // Height follows with a slight lag, which hides the pop of stepping up a curb.
    const height = feet.y + 1.55;
    this.pivotY = this.pivotY === null ? height : MathUtils.damp(this.pivotY, height, 18, dt);
    this.pivotY = MathUtils.clamp(this.pivotY, height - 0.4, height + 0.4);

    this.look.set(this.pitch, this.yaw, 0);
    this.camera.quaternion.setFromEuler(this.look);
    this.back.set(0, 0, 1).applyQuaternion(this.camera.quaternion);
    const pivot = { x: feet.x, y: this.pivotY, z: feet.z };

    const hit = this.world.castShape(
      pivot, { x: 0, y: 0, z: 0, w: 1 }, this.back, this.ball, 0, this.wanted, true,
      undefined, groups(0xffff, SOLID | CAMERA_ONLY),
    );
    const free = hit ? Math.max(0.05, hit.time_of_impact - 0.02) : this.wanted;
    // Pull in at once so walls never cross the view; ease back out.
    this.distance = free < this.distance ? free : MathUtils.damp(this.distance, free, 6, dt);
    this.camera.position.copy(this.back).multiplyScalar(this.distance).add(pivot as Vector3);
    return this.distance;
  }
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
    this.look.y -= this.delta.x * SENSITIVITY;
    this.look.x = MathUtils.clamp(this.look.x - this.delta.y * SENSITIVITY, -1.56, 1.56);
    this.camera.quaternion.setFromEuler(this.look);
    this.speed = MathUtils.clamp(this.speed * Math.exp(-input.takeScroll() * 0.001), 2, 60);

    this.wish.set(input.right, 0, -input.forward).applyQuaternion(this.camera.quaternion);
    this.wish.y += input.axis(['KeyE'], ['KeyQ']);
    if (this.wish.lengthSq() > 0) this.wish.normalize().multiplyScalar(this.speed * (input.fast ? 3 : 1));
    this.velocity.lerp(this.wish, 1 - Math.exp(-10 * dt));
    const p = this.camera.position.addScaledVector(this.velocity, dt);
    p.set(MathUtils.clamp(p.x, -220, 220), MathUtils.clamp(p.y, 0.6, 160), MathUtils.clamp(p.z, -220, 220));
  }
}
