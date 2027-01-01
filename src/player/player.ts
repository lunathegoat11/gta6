import RAPIER from '@dimforge/rapier3d-compat';
import { LIMITS } from '../world/places';
import { MOST, woundAt, type Wound } from './wounds';
import { MathUtils, Quaternion, Vector2, Vector3 } from 'three';
import { GRAVITY, TICK, groups } from '../core/physics';
import { PLAYER, SOLID, THIN, TRAFFIC, VEHICLE } from '../world/solids';
import { RADIUS } from './size';
import { LYING, Tumble } from './tumble';

export { RADIUS };
export const HEIGHT = 1.78;
export const WALK_SPEED = 2.2; // a brisk walk; the walk clip itself covers 1.8
export const RUN_SPEED = 5.8;
const JUMP_SPEED = 6.4; // about 1.1 m high: enough to hop onto a car hood
const COYOTE = 0.1; // seconds you can still jump after leaving an edge
const BUFFER = 0.12; // seconds a jump pressed too early is remembered
const OBSTACLES = groups(PLAYER, SOLID | THIN | VEHICLE | TRAFFIC);
const STEP_DOWN = 0.3; // drops up to this high are walked down, not fallen
const FOOT_INSET = 0.03; // keeps the ground check from brushing walls
const SKIN = 0.02; // gap Rapier keeps around the capsule

const LIGHT = 60; // kilograms the player can shove aside by walking
const SAFE_JUMP = 3; // leaving a car slower than this does no harm, metres per second
const ROAD_RASH = 0.0013; // health lost per (m/s)² above that: 20 mph costs 5%, 40 about 30%, 70 knocks you out
const RUN_OVER = 0.0024; // the same for being hit by a car: 20 mph costs 20%, 40 most of it
const RISE_TIME = 0.8;
const OUT_TIME = 4.8;
const REST = 6; // seconds without harm before health starts to come back
const HEAL = 0.05; // per second

/** up: walking about. down: tumbling. rising: getting to their feet. out: unconscious. */
export type Posture = 'up' | 'down' | 'rising' | 'out';

/** Seconds from the start of a punch until it lands, and until the arm is back. */
export const PUNCH = { lands: 0.3, ends: 0.66 };
const FLINCH = 0.5; // seconds a hit keeps someone from doing much else
const TURN = 11; // how quickly people turn to where they are going, per second
const FASTEST_TURN = 9; // and at most, radians per second

/** What someone does with themselves while standing. */
export type Stance = 'easy' | 'look' | 'guard' | 'dance' | 'house' | 'hiphop';

export interface Command {
  /** Desired direction on the ground, length 0 to 1. */
  x: number;
  z: number;
  run: boolean;
}

/** What the player does with a gun this tick. way is where the camera looks, from its own place. */
export interface Trigger {
  from: Vector3;
  way: Vector3;
  /** Looking down the sights. */
  aim: boolean;
  /** The trigger is held, and whether that has just begun. */
  held: boolean;
  fresh: boolean;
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
  /** 1 when well, 0 when knocked out. */
  health = 1;
  /** False while starving. */
  heals = true;
  /** What is left of a bulletproof vest, 1 when new. */
  armor = 0;
  /** Seconds they go on talking or screaming, for the face. */
  speaking = 0;
  screaming = 0;
  /** Hands up, 0 to 1. */
  yielding = 0;
  posture: Posture = 'up';
  /** Arms out toward a car door, 0 to 1. For drawing. */
  reaching = 0;
  /** Which way they face, as an angle from +z toward +x. */
  heading = 0;
  stance: Stance = 'easy';
  /** Seconds into a punch, or -1. */
  swing = -1;
  /** The punch reaches its target this tick. */
  landing = false;
  /** Seconds since they were last hit without going down. */
  flinch = Infinity;
  /** How far a gun is raised, 0 to 1, and whether there is one in the hand. */
  aiming = 0;
  armed = false;
  /** Which gun, for drawing. */
  gun: 'pistol' | 'smg' | 'shotgun' | 'rifle' = 'pistol';
  /** How far up it points, radians. */
  tilt = 0;
  /** Faces this way whatever the legs do, or null. */
  facing: number | null = null;
  /** Someone has a grip on them this tick. */
  held = false;
  /** Metres to be moved aside in the next tick, by someone standing too close. */
  readonly shove = new Vector3();
  /** How far through getting up, 0 to 1. */
  rise = 0;
  /** Which way the body lies while tumbling. */
  readonly rotation = new Quaternion();
  readonly previousRotation = new Quaternion();
  readonly tumble: Tumble;
  private sinceHurt = REST;
  /** Seconds since they stopped moving for good. */
  outFor = 0;
  /** Where they bleed. Newest last. */
  readonly wounds: Wound[] = [];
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
    this.controller.enableAutostep(0.35, 0.15, true); // curbs and fallen poles yes, car hoods no
    this.tumble = new Tumble(world);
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

  /** Puts the player back on the street after hide(). */
  show(): void {
    this.body.setEnabled(true);
  }

  /** Puts the player on their feet at a new place. */
  placeAt(feet: Vector3): void {
    this.feet.copy(feet);
    this.previous.copy(feet);
    this.velocity.set(0, 0, 0);
    this.actual.set(0, 0);
    this.grounded = false;
    this.jumpWanted = 0;
    this.posture = 'up';
    this.reaching = 0;
    this.swing = -1;
    this.landing = false;
    this.tumble.stop();
    this.body.setEnabled(true);
    this.body.setTranslation({ x: feet.x, y: feet.y + this.centre, z: feet.z }, true);
  }

  /** Leaves a moving car at the given place. The faster it was going, the more it hurts. */
  bailOut(feet: Vector3, velocity: Vector3): void {
    this.placeAt(feet);
    this.body.setEnabled(false);
    this.posture = 'down';
    this.tumble.start(new Vector3(feet.x, feet.y + 0.85, feet.z), velocity);
    this.lieAsTumbling();
    this.previous.copy(this.feet);
    this.previousRotation.copy(this.rotation);
    const speed = Math.hypot(velocity.x, velocity.z);
    this.hurt(ROAD_RASH * Math.max(0, speed - SAFE_JUMP) ** 2);
  }

  /** Moves the player while something else decides where, such as climbing into a car. */
  slideTo(x: number, y: number, z: number): void {
    this.previous.copy(this.feet);
    this.velocity.set((x - this.feet.x) / TICK, 0, (z - this.feet.z) / TICK);
    this.actual.set(this.velocity.x, this.velocity.z);
    this.feet.set(x, y, z);
    this.grounded = true;
    this.body.setNextKinematicTranslation({ x, y: y + this.centre, z });
  }

  /** Knocked down by a car moving at this velocity. */
  struck(velocity: Vector3): void {
    const speed = Math.hypot(velocity.x, velocity.z);
    this.knockDown(new Vector3(velocity.x * 0.95, 2 + speed * 0.16, velocity.z * 0.95), RUN_OVER * speed * speed);
  }

  /** Thrown off their feet. harm is the health it costs. */
  knockDown(velocity: Vector3, harm: number): void {
    this.placeAt(this.feet.clone());
    this.body.setEnabled(false);
    this.posture = 'down';
    this.reaching = 0;
    this.tumble.start(new Vector3(this.feet.x, this.feet.y + 0.9, this.feet.z), velocity);
    this.lieAsTumbling();
    this.previous.copy(this.feet);
    this.previousRotation.copy(this.rotation);
    this.hurt(harm);
  }

  hurt(amount: number): void {
    if (amount <= 0 || this.posture === 'out') return;
    if (this.armor > 0) {
      const taken = Math.min(this.armor, amount * 0.75);
      this.armor -= taken;
      amount -= taken;
    }
    this.health = Math.max(0, this.health - amount);
    this.sinceHurt = 0;
  }

  /** Bleeds from a place in the world, size in metres. */
  wound(at: Vector3, size: number): void {
    const [x, z] = [at.x - this.feet.x, at.z - this.feet.z];
    const [sin, cos] = [Math.sin(this.heading), Math.cos(this.heading)];
    const up = this.posture === 'up' ? at.y - this.feet.y : 1.15;
    this.wounds.push(woundAt(new Vector3(x * cos - z * sin, up, x * sin + z * cos), size));
    if (this.wounds.length > MOST) this.wounds.shift();
  }

  /** Slow recovery. Call every tick, driving or not. */
  recover(): void {
    this.sinceHurt += TICK;
    if (this.heals && this.sinceHurt > REST && this.posture !== 'out') this.health = Math.min(1, this.health + HEAL * TICK);
    if (this.health >= 1 && this.wounds.length > 0) this.wounds.length = 0;
  }

  /** Feet stand for the lowest point while lying down. */
  private lieAsTumbling(): void {
    const { x, z } = this.tumble.velocity;
    if (x * x + z * z > 4) this.heading = Math.atan2(x, z);
    this.feet.copy(this.tumble.position);
    this.feet.y -= LYING;
    this.rotation.copy(this.tumble.rotation);
  }

  private tickTumble(): void {
    this.previousRotation.copy(this.rotation);
    const atRest = this.tumble.tick();
    this.lieAsTumbling();
    // Walls and parked cars add to it. Sliding along the road loses far less than this per tick.
    if (this.tumble.knock > 2) this.hurt(0.0022 * this.tumble.knock ** 2);
    if (!atRest) return;
    if (this.health <= 0) {
      this.posture = 'out';
      this.outFor = 0;
      return;
    }
    this.placeAt(this.roomToStand());
    this.posture = 'rising';
    this.rise = 0;
  }

  /** The nearest place to where the player lies that a standing person fits. */
  private roomToStand(): Vector3 {
    const spot = new Vector3();
    for (const away of [0, 0.4, 0.8, 1.3, 2]) {
      for (let i = 0; i < (away ? 8 : 1); i++) {
        spot.copy(this.feet);
        spot.x += Math.cos((i * Math.PI) / 4) * away;
        spot.z += Math.sin((i * Math.PI) / 4) * away;
        const down = this.world.castRay(
          new RAPIER.Ray({ x: spot.x, y: this.feet.y + 1, z: spot.z }, { x: 0, y: -1, z: 0 }), 4, true, undefined,
          groups(PLAYER, SOLID),
        );
        if (!down) continue;
        spot.y = this.feet.y + 1 - down.timeOfImpact + 0.03;
        const blocked = this.world.intersectionWithShape(
          { x: spot.x, y: spot.y + this.centre, z: spot.z }, { x: 0, y: 0, z: 0, w: 1 }, this.shape, undefined, OBSTACLES,
          this.collider,
        );
        if (!blocked) return spot;
      }
    }
    return spot.copy(this.feet);
  }

  /** Throws a punch, unless one is under way. */
  punch(): boolean {
    if (this.posture !== 'up' || this.swing >= 0 || !this.grounded || this.flinch < FLINCH) return false;
    this.swing = 0;
    return true;
  }

  /** Takes a hit standing up. push is the velocity it adds. */
  stagger(push: Vector3, harm: number): void {
    this.flinch = 0;
    this.swing = -1;
    this.velocity.x += push.x;
    this.velocity.z += push.z;
    this.hurt(harm);
  }

  /** Turns toward a heading, quickly but never at once. */
  turnTo(heading: number): void {
    const off = Math.atan2(Math.sin(heading - this.heading), Math.cos(heading - this.heading));
    this.heading += MathUtils.clamp(off * (1 - Math.exp(-TURN * TICK)), -FASTEST_TURN * TICK, FASTEST_TURN * TICK);
  }

  /** How fast they are moving toward a place, metres per second. */
  closing(on: Vector3): number {
    const x = on.x - this.feet.x;
    const z = on.z - this.feet.z;
    return (this.velocity.x * x + this.velocity.z * z) / (Math.hypot(x, z) || 1);
  }

  private act(): void {
    this.flinch += TICK;
    this.landing = false;
    if (this.swing < 0) return;
    const before = this.swing;
    this.swing += TICK;
    this.landing = before < PUNCH.lands && this.swing >= PUNCH.lands;
    if (this.swing >= PUNCH.ends) this.swing = -1;
  }

  jump(): void {
    if (this.posture !== 'up') return;
    this.jumpWanted = BUFFER;
  }

  /** One physics tick. Call before world.step(). */
  tick(command: Command): void {
    this.previous.copy(this.feet);
    if (this.posture === 'down') return this.tickTumble();
    if (this.posture === 'out') {
      this.outFor += TICK;
      if (this.outFor < OUT_TIME) return;
      this.placeAt(this.spawn);
      this.health = 1;
      this.wounds.length = 0;
      return;
    }
    if (this.posture === 'rising') {
      this.rise = Math.min(1, this.rise + TICK / RISE_TIME);
      if (this.rise === 1) this.posture = 'up';
      return;
    }
    const v = this.velocity;
    this.act();
    let speed = command.run ? RUN_SPEED : WALK_SPEED;
    if (this.swing >= 0) speed = Math.min(speed, WALK_SPEED * 0.45);
    if (this.flinch < FLINCH) speed *= 0.3;
    if (this.held) speed *= 0.4;
    this.held = false;
    if (this.facing !== null) {
      speed = Math.min(speed, WALK_SPEED * 1.15);
      this.turnTo(this.facing);
      this.turnTo(this.facing); // twice as quick with a gun up
    } else if (command.x !== 0 || command.z !== 0) this.turnTo(Math.atan2(command.x, command.z));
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

    const wanted = { x: v.x * TICK + this.shove.x, y: v.y * TICK, z: v.z * TICK + this.shove.z };
    this.shove.set(0, 0, 0);
    // Asked to move by nothing, Rapier's step-up launches the player, so don't ask.
    let moved: { x: number; y: number; z: number } = wanted;
    if (wanted.x || wanted.y || wanted.z) {
      this.controller.computeColliderMovement(this.collider, wanted, undefined, OBSTACLES);
      moved = this.controller.computedMovement();
      this.shoveLitter();
    }
    if (v.y > 0 && moved.y < wanted.y * 0.5) v.y = 0; // bumped its head
    // Kept apart from velocity: feeding collisions back in stops the player at every curb.
    this.actual.set(moved.x / TICK, moved.z / TICK);

    this.feet.x = MathUtils.clamp(this.feet.x + moved.x, LIMITS.west + 2, LIMITS.east - 2);
    this.feet.y += moved.y;
    this.feet.z = MathUtils.clamp(this.feet.z + moved.z, LIMITS.north + 2, LIMITS.south - 2);
    this.grounded = v.y <= 0 && this.settle(this.grounded ? STEP_DOWN : 0.03);
    if (this.feet.y < -5) {
      this.feet.copy(this.spawn);
      this.previous.copy(this.spawn);
      v.set(0, 0, 0);
    }
    this.body.setNextKinematicTranslation({ x: this.feet.x, y: this.feet.y + this.centre, z: this.feet.z });
  }

  /** Rapier can do this itself, but then a person walking into a parked car pushes it down the street. */
  private shoveLitter(): void {
    for (let i = 0; i < this.controller.numComputedCollisions(); i++) {
      const hit = this.controller.computedCollision(i);
      const body = hit?.collider?.parent();
      if (!body || !body.isDynamic() || body.mass() > LIGHT) continue;
      const push = body.mass() * 0.35;
      body.applyImpulse({ x: this.velocity.x * push, y: body.mass() * 0.15, z: this.velocity.z * push }, true);
    }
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
