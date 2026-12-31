import RAPIER from '@dimforge/rapier3d-compat';
import { MathUtils, Vector2, Vector3 } from 'three';
import { GRAVITY, TICK, groups } from '../core/physics';
import { PLAYER, SOLID, THIN, VEHICLE } from '../world/solids';

export const RADIUS = 0.3;
export const HEIGHT = 1.78;
export const WALK_SPEED = 3.2;
export const RUN_SPEED = 6.6;
const JUMP_SPEED = 6.4; // about 1.1 m high: enough to hop onto a car hood
const COYOTE = 0.1; // seconds you can still jump after leaving an edge
const BUFFER = 0.12; // seconds a jump pressed too early is remembered
const EDGE = 210;
const OBSTACLES = groups(PLAYER, SOLID | THIN | VEHICLE);
const STEP_DOWN = 0.3; // drops up to this high are walked down, not fallen
const FOOT_INSET = 0.03; // keeps the ground check from brushing walls
const SKIN = 0.02; // gap Rapier keeps around the capsule

export interface Command {
  /** Desired direction on the ground, length 0 to 1. */
  x: number;
  z: number;
  run: boolean;
}

/** Physics side of the player, stepped at a fixed rate. Positions are at the feet. */
export class Player {
  readonly feet = new Vector3();
  readonly previous = new Vector3();
  /** Speed the player is trying to move at. */
  readonly velocity = new Vector3();
  /** Ground speed after collisions, for animation. */
  readonly actual = new Vector2();
  grounded = false;
  private sinceGround = 1;
  private jumpWanted = 0;
  private body: RAPIER.RigidBody;
  private collider: RAPIER.Collider;
  private controller: RAPIER.KinematicCharacterController;
  private centre = HEIGHT / 2 + SKIN;

  private foot = new RAPIER.Ball(RADIUS - FOOT_INSET);

  constructor(private world: RAPIER.World, private spawn: Vector3) {
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(spawn.x, spawn.y + this.centre, spawn.z),
    );
    this.collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(HEIGHT / 2 - RADIUS, RADIUS).setCollisionGroups(OBSTACLES),
      this.body,
    );
    this.controller = world.createCharacterController(SKIN);
    this.controller.enableAutostep(0.35, 0.15, false); // curbs yes, car hoods no
    this.controller.setMaxSlopeClimbAngle(MathUtils.degToRad(50));
    this.feet.copy(spawn);
    this.previous.copy(spawn);
  }

  /** Shape and centre height, for checking whether the player fits somewhere. */
  get shape(): RAPIER.Shape {
    return this.collider.shape;
  }
  get centreHeight(): number {
    return this.centre;
  }

  /** Removes the player from the street while they sit in a car. */
  hide(): void {
    this.body.setEnabled(false);
  }

  /** Puts the player on their feet at a new place. */
  placeAt(feet: Vector3): void {
    this.feet.copy(feet);
    this.previous.copy(feet);
    this.velocity.set(0, 0, 0);
    this.actual.set(0, 0);
    this.grounded = false;
    this.jumpWanted = 0;
    this.body.setEnabled(true);
    this.body.setTranslation({ x: feet.x, y: feet.y + this.centre, z: feet.z }, true);
  }

  jump(): void {
    this.jumpWanted = BUFFER;
  }

  /** One physics tick. Call before world.step(). */
  tick(command: Command): void {
    this.previous.copy(this.feet);
    const v = this.velocity;
    const speed = command.run ? RUN_SPEED : WALK_SPEED;
    // Quick to respond on the ground, little steering in the air.
    const grip = 1 - Math.exp(-(this.grounded ? 14 : 3) * TICK);
    v.x += (command.x * speed - v.x) * grip;
    v.z += (command.z * speed - v.z) * grip;

    if (command.x === 0 && command.z === 0 && Math.hypot(v.x, v.z) < 0.05) v.x = v.z = 0;

    this.sinceGround = this.grounded ? 0 : this.sinceGround + TICK;
    this.jumpWanted -= TICK;
    if (this.jumpWanted > 0 && this.sinceGround < COYOTE) {
      v.y = JUMP_SPEED;
      this.jumpWanted = 0;
      this.sinceGround = COYOTE;
    } else if (this.grounded) {
      v.y = 0; // pushing down here makes Rapier drop about 2% of moves; settle() keeps contact
    } else {
      v.y = Math.max(v.y - GRAVITY * TICK, -40);
    }

    const wanted = { x: v.x * TICK, y: v.y * TICK, z: v.z * TICK };
    // Asked to move by nothing, Rapier's step-up launches the player, so don't ask.
    let moved: { x: number; y: number; z: number } = wanted;
    if (wanted.x || wanted.y || wanted.z) {
      this.controller.computeColliderMovement(this.collider, wanted, undefined, OBSTACLES);
      moved = this.controller.computedMovement();
    }
    if (v.y > 0 && moved.y < wanted.y * 0.5) v.y = 0; // bumped its head
    // Kept apart from velocity: feeding collisions back in stops the player at every curb.
    this.actual.set(moved.x / TICK, moved.z / TICK);

    this.feet.x = MathUtils.clamp(this.feet.x + moved.x, -EDGE, EDGE);
    this.feet.y += moved.y;
    this.feet.z = MathUtils.clamp(this.feet.z + moved.z, -EDGE, EDGE);
    this.grounded = v.y <= 0 && this.settle(this.grounded ? STEP_DOWN : 0.03);
    if (this.feet.y < -5) {
      this.feet.copy(this.spawn);
      this.previous.copy(this.spawn);
      v.set(0, 0, 0);
    }
    this.body.setNextKinematicTranslation({ x: this.feet.x, y: this.feet.y + this.centre, z: this.feet.z });
  }

  /** Looks for ground within reach below the feet and, if there is some, stands on it. */
  private settle(reach: number): boolean {
    const { x, y, z } = this.feet;
    const hit = this.world.castShape(
      { x, y: y + SKIN + RADIUS, z }, { x: 0, y: 0, z: 0, w: 1 }, { x: 0, y: -1, z: 0 }, this.foot,
      0, reach + SKIN + FOOT_INSET, true, undefined, OBSTACLES, this.collider,
    );
    if (!hit) return false;
    this.feet.y -= Math.max(0, hit.time_of_impact - SKIN - FOOT_INSET);
    return true;
  }
}
