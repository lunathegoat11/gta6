import RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import { TICK, groups } from '../core/physics';
import { PLAYER, SOLID, THIN, TRAFFIC, VEHICLE } from '../world/solids';

export const LYING = 0.28; // height of the body's middle when flat on the ground
const LONGEST = 6; // seconds, in case something keeps nudging the player

/** The player as a loose object: thrown out of a car, rolling until friction wins. */
export class Tumble {
  readonly position = new Vector3();
  readonly rotation = new Quaternion();
  readonly velocity = new Vector3();
  /** Sideways speed lost to hitting something in the last tick, metres per second. */
  knock = 0;
  private body: RAPIER.RigidBody;
  private still = 0;
  private time = 0;

  constructor(world: RAPIER.World) {
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setLinearDamping(0.35).setAngularDamping(1.6).setCcdEnabled(true).setEnabled(false),
    );
    world.createCollider(
      RAPIER.ColliderDesc.capsule(0.5, LYING).setMass(75).setFriction(0.8).setRestitution(0.15)
        .setCollisionGroups(groups(PLAYER, SOLID | THIN | VEHICLE | TRAFFIC)),
      this.body,
    );
  }

  start(centre: Vector3, velocity: Vector3): void {
    this.still = this.time = this.knock = 0;
    this.position.copy(centre);
    this.velocity.copy(velocity);
    this.rotation.identity();
    this.body.setEnabled(true);
    this.body.setTranslation(centre, true);
    this.body.setRotation(this.rotation, true);
    this.body.setLinvel(velocity, true);
    // Feet catch the road first, so the head goes forward.
    this.body.setAngvel({ x: velocity.z * 0.45, y: 0.6, z: -velocity.x * 0.45 }, true);
  }

  stop(): void {
    this.body.setEnabled(false);
  }

  /** Reads the last physics tick. Returns true once the body has come to rest. */
  tick(): boolean {
    const v = this.body.linvel();
    this.knock = Math.hypot(v.x - this.velocity.x, v.z - this.velocity.z);
    this.velocity.set(v.x, v.y, v.z);
    this.position.copy(this.body.translation() as Vector3);
    this.rotation.copy(this.body.rotation() as Quaternion);
    this.time += TICK;
    this.still = this.velocity.length() < 0.8 ? this.still + TICK : 0;
    return this.still > 0.3 || this.time > LONGEST;
  }
}
