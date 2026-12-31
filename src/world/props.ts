import RAPIER from '@dimforge/rapier3d-compat';
import { DynamicDrawUsage, Matrix4, Quaternion, Vector3, type InstancedMesh } from 'three';
import { TICK, colliderFor, groups } from '../core/physics';
import type { Light } from '../traffic/signals';
import type { Car } from '../vehicle/car';
import { Random } from './random';
import type { ShapeBatch } from './shapeBatch';
import { VEHICLE, type Solid } from './solids';

export type PropKind = 'lamp' | 'signal' | 'hydrant' | 'can' | 'bag';

/** One light on a signal pole: its number in the batch of lamps, and who it is for. */
export interface SignalLamp { index: number; light: Light; avenue: boolean }

/** One movable thing as the city builder describes it. y is its underside. */
export interface PropPlan {
  kind: PropKind;
  x: number; y: number; z: number;
  solids: Solid[];
  /** Traffic signals only. */
  lamps?: SignalLamp[];
  /** Which copies in which batches draw it. */
  parts: { batch: ShapeBatch; from: number; to: number }[];
}

interface Rule {
  mass: number;
  /** Bolted down until hit faster than this, metres per second. Loose if missing. */
  snap?: number;
  /** Light things are thrown clear by the car instead of colliding with it, or they jam under it. */
  thrown?: boolean;
  /** Speed the car loses, and how hard the hit feels at 20 m/s. */
  cost: number;
  feel: number;
  /** Half its width, and the height of its middle, for judging when the car reaches it. */
  radius: number;
  middle: number;
}

export const RULES: Record<PropKind, Rule> = {
  lamp: { mass: 150, snap: 8, cost: 1.7, feel: 7, radius: 0.1, middle: 0.5 },
  signal: { mass: 190, snap: 9, cost: 2.1, feel: 8, radius: 0.12, middle: 0.5 },
  hydrant: { mass: 55, snap: 5, thrown: true, cost: 0.9, feel: 4.5, radius: 0.2, middle: 0.45 },
  can: { mass: 13, thrown: true, cost: 0.15, feel: 1.6, radius: 0.3, middle: 0.45 },
  bag: { mass: 6, thrown: true, cost: 0.05, feel: 0.7, radius: 0.32, middle: 0.3 },
};

const CREEP = 0.12; // metres or radians per second

/** Something the car knocked over this tick. */
export interface Knock {
  kind: PropKind;
  /** Where the car touched it. */
  point: Vector3;
  /** Where it stood, at ground level. */
  base: Vector3;
  direction: Vector3;
  speed: number;
  feel: number;
  broke: boolean;
}

export interface Footprint { x: number; z: number; r: number }

export class Prop {
  readonly body: RAPIER.RigidBody;
  readonly home: Vector3;
  readonly rule: Rule;
  readonly position = new Vector3();
  readonly rotation = new Quaternion();
  readonly previousPosition = new Vector3();
  readonly previousRotation = new Quaternion();
  readonly locals: Matrix4[][];
  anchored: boolean;
  active = false;
  /** Ticks until this can count as a fresh hit. */
  quiet = 0;

  constructor(world: RAPIER.World, readonly plan: PropPlan) {
    this.rule = RULES[plan.kind];
    this.home = new Vector3(plan.x, plan.y, plan.z);
    this.anchored = this.rule.snap !== undefined;
    const desc = this.anchored ? RAPIER.RigidBodyDesc.fixed() : RAPIER.RigidBodyDesc.dynamic().setSleeping(true);
    this.body = world.createRigidBody(
      desc.setTranslation(plan.x, plan.y, plan.z).setLinearDamping(0.15).setAngularDamping(plan.kind === 'bag' ? 3 : 0.5),
    );
    const size = (s: Solid) => s.w * s.h * s.d;
    const total = plan.solids.reduce((sum, s) => sum + size(s), 0);
    const touches = this.rule.thrown ? 0xffff & ~VEHICLE : 0xffff;
    for (const s of plan.solids) {
      world.createCollider(
        colliderFor({ ...s, x: s.x - plan.x, y: s.y - plan.y, z: s.z - plan.z })
          .setCollisionGroups(groups(s.layer, touches))
          .setMass((this.rule.mass * size(s)) / total)
          .setFriction(0.6).setRestitution(0.25),
        this.body,
      );
    }
    this.position.copy(this.home);
    this.previousPosition.copy(this.home);
    const toLocal = new Matrix4().makeTranslation(-plan.x, -plan.y, -plan.z);
    this.locals = plan.parts.map(({ batch, from, to }) =>
      batch.matrices.slice(from, to).map((m) => new Matrix4().multiplyMatrices(toLocal, m)));
  }

  /** How fast it moves or turns, whichever is more. */
  get speed(): number {
    return Math.max(this.previousPosition.distanceTo(this.position), this.previousRotation.angleTo(this.rotation)) / TICK;
  }

  read(): void {
    this.position.copy(this.body.translation() as Vector3);
    this.rotation.copy(this.body.rotation() as Quaternion);
  }

  settle(): void {
    this.previousPosition.copy(this.position);
    this.previousRotation.copy(this.rotation);
  }
}

/**
 * Street things that can be knocked about. Those standing still cost nothing: their bodies sleep
 * and their drawing data is left alone.
 */
export class Props {
  private outlines = new Map<Prop, Footprint[]>();
  private flat: Footprint[] = [];
  /** Emptied at the start of each tick. */
  readonly knocks: Knock[] = [];
  /** True while something has moved since the shadows were last drawn. */
  shadowsStale = false;
  readonly all: Prop[];
  private byBody = new Map<number, Prop>();
  private moving = new Set<Prop>();
  private rnd = new Random(77);
  private local = new Vector3();
  private middle = new Vector3();
  private contact = new Vector3();
  private toCar = new Quaternion();
  private side = new Vector3();
  private at = new Vector3();
  private turn = new Quaternion();
  private matrix = new Matrix4();
  private one = new Vector3(1, 1, 1);

  constructor(world: RAPIER.World, plans: PropPlan[], private meshes = new Map<ShapeBatch, InstancedMesh[]>()) {
    this.world = world;
    this.all = plans.map((plan) => new Prop(world, plan));
    for (const p of this.all) this.byBody.set(p.body.handle, p);
    for (const mesh of [...meshes.values()].flat()) {
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false; // its bounds change whenever something is knocked away
    }
  }
  private world: RAPIER.World;

  get movingCount(): number {
    return this.moving.size;
  }

  /** One physics tick. Call after car.tick() and before world.step(); then call read(). */
  tick(car: Car): void {
    this.knocks.length = 0;
    for (const p of this.moving) p.settle();
    const { velocity } = car;
    const speed = Math.hypot(velocity.x, velocity.z);
    this.toCar.copy(car.rotation).invert();
    const reach = car.halfLength + 1.2 + speed * TICK;
    for (const p of this.all) {
      if (p.quiet > 0) p.quiet--;
      if (!p.anchored && !p.rule.thrown) continue;
      if (Math.abs(p.position.x - car.position.x) > reach || Math.abs(p.position.z - car.position.z) > reach) continue;
      this.meet(p, car);
    }
  }

  /** Breaks or throws a prop if the car reaches it this tick. */
  private meet(p: Prop, car: Car): void {
    const { rule } = p;
    this.middle.set(0, rule.middle, 0).applyQuaternion(p.rotation).add(p.position);
    // Judged in the car's own frame, where its outline is a plain box.
    this.local.copy(this.middle).sub(car.position).applyQuaternion(this.toCar);
    const { x, y, z } = this.local;
    if (Math.abs(y) > 0.95) return;
    this.contact.set(
      Math.max(-car.halfWidth, Math.min(car.halfWidth, x)), 0, Math.max(-car.halfLength, Math.min(car.halfLength, z)),
    );
    const gap = Math.hypot(x - this.contact.x, z - this.contact.z) - rule.radius;
    this.contact.y = Math.max(-0.25, Math.min(0.25, y));
    this.contact.applyQuaternion(car.rotation).add(car.position);

    const v = car.body.velocityAtPoint(this.contact);
    const own = p.anchored ? { x: 0, y: 0, z: 0 } : p.body.linvel();
    const dx = v.x - own.x;
    const dz = v.z - own.z;
    const speed = Math.hypot(dx, dz);
    if (speed < 0.3 || gap > speed * TICK * 1.5) return;
    // Only while closing in; something already flung ahead is left alone.
    const ox = this.middle.x - car.position.x;
    const oz = this.middle.z - car.position.z;
    if (dx * ox + dz * oz <= 0) return;
    if (p.anchored && speed < rule.snap!) return;

    const direction = new Vector3(dx / speed, 0, dz / speed);
    const broke = p.anchored;
    if (broke) this.release(p);
    if (rule.thrown) this.fling(p, car, v, speed);
    if (p.quiet === 0 && speed > 1) {
      car.slow(direction, rule.cost * Math.min(1, speed / 10), this.contact);
      this.knocks.push({
        kind: p.plan.kind, point: this.contact.clone(), base: p.home.clone(), direction, speed, broke,
        feel: rule.feel * Math.min(1.4, speed / 20),
      });
    }
    p.quiet = 20;
  }

  /** An explosion: light things fly, and poles close by snap. Call between tick() and world.step(). */
  blast(at: Vector3, reach: number): void {
    for (const p of this.all) {
      const away = this.middle.copy(p.position).sub(at).setY(0);
      const far = away.length();
      if (far > reach || (p.anchored && far > reach * 0.45)) continue;
      const force = 1 - far / reach;
      const direction = far > 0.1 ? away.clone().divideScalar(far) : new Vector3(1, 0, 0);
      const broke = p.anchored;
      if (broke) this.release(p);
      const speed = (p.rule.thrown ? 17 : 5) * force;
      p.body.setLinvel({ x: direction.x * speed, y: speed * 0.6, z: direction.z * speed }, true);
      p.body.setAngvel({ x: direction.z * speed * 0.5, y: 0, z: -direction.x * speed * 0.5 }, true);
      p.quiet = 20;
      if (broke) this.knocks.push({ kind: p.plan.kind, point: p.position.clone(), base: p.home.clone(), direction, speed, feel: 0, broke });
    }
  }

  private release(p: Prop): void {
    p.anchored = false;
    p.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
  }

  private fling(p: Prop, car: Car, v: { x: number; z: number }, speed: number): void {
    const { rnd } = this;
    this.side.set(1, 0, 0).applyQuaternion(car.rotation);
    // Off to whichever side of the nose it was on.
    const out = (this.local.x / car.halfWidth) * speed * 0.35 + rnd.range(-0.06, 0.06) * speed;
    const push = rnd.range(1.08, 1.25);
    const lift = p.quiet > 0 ? 0.3 : Math.min(8, speed * rnd.range(0.16, 0.3));
    p.body.setLinvel({ x: v.x * push + this.side.x * out, y: lift, z: v.z * push + this.side.z * out }, true);
    const spin = Math.min(14, speed * 0.7);
    p.body.setAngvel(
      { x: rnd.range(-spin, spin), y: rnd.range(-spin, spin) * 0.5, z: rnd.range(-spin, spin) }, true,
    );
  }

  /** Copies the results of world.step(). */
  read(): void {
    for (const p of this.moving) p.active = false;
    this.world.forEachActiveRigidBody((body) => {
      const p = this.byBody.get(body.handle);
      if (!p || p.anchored) return;
      if (!this.moving.has(p)) {
        p.settle();
        this.moving.add(p);
      }
      p.active = true;
      p.read();
    });
  }

  /** Circles on the ground covering everything a car can't drive over: poles that have fallen. */
  footprints(): readonly Footprint[] {
    // Only what moved needs working out again.
    for (const p of this.moving) this.outline(p);
    if (this.outlines.size === 0) for (const p of this.all) this.outline(p);
    this.flat.length = 0;
    for (const circles of this.outlines.values()) this.flat.push(...circles);
    return this.flat;
  }

  private outline(p: Prop): void {
    if (p.rule.thrown) return;
    const circles: Footprint[] = [];
    if (!p.anchored) {
      for (let y = 0; y <= 7.5; y += 1.25) {
        this.at.set(0, y, 0).applyQuaternion(p.rotation).add(p.position);
        if (this.at.y < 1.6) circles.push({ x: this.at.x, z: this.at.z, r: 0.25 });
      }
    }
    this.outlines.set(p, circles);
  }

  /** Moves the drawn copies. blend is how far this frame is between two physics ticks. */
  draw(blend: number): void {
    if (this.moving.size === 0) return;
    for (const p of this.moving) {
      this.at.lerpVectors(p.previousPosition, p.position, blend);
      this.turn.slerpQuaternions(p.previousRotation, p.rotation, blend);
      this.place(p);
      if (!p.active) this.moving.delete(p); // asleep: this was its last update
      // A lamp leaning on a car creeps for ever. That isn't worth new shadows.
      if (!p.active || p.speed > CREEP) this.shadowsStale = true;
    }
  }

  private place(p: Prop): void {
    const whole = new Matrix4().compose(this.at, this.turn, this.one);
    p.plan.parts.forEach(({ batch, from }, part) => {
      for (const mesh of this.meshes.get(batch) ?? []) {
        p.locals[part]!.forEach((local, i) => mesh.setMatrixAt(from + i, this.matrix.multiplyMatrices(whole, local)));
        mesh.instanceMatrix.needsUpdate = true;
      }
    });
  }

  /** Puts the street back as it was, except where that would land on someone or something in occupied. */
  reset(occupied: Vector3[] = []): void {
    for (const p of this.all) {
      if (occupied.some((o) => Math.hypot(o.x - p.home.x, o.z - p.home.z) < 2.8)) continue;
      p.body.setTranslation(p.home, true);
      p.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      p.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      p.anchored = p.rule.snap !== undefined;
      if (p.anchored) p.body.setBodyType(RAPIER.RigidBodyType.Fixed, false);
      else p.body.sleep();
      p.read();
      p.settle();
      this.at.copy(p.position);
      this.turn.copy(p.rotation);
      this.place(p);
      this.moving.delete(p);
      this.outline(p);
    }
    this.shadowsStale = true;
  }
}

