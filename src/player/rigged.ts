import {
  AnimationClip, AnimationMixer, CircleGeometry, Color, Group, Material, Mesh, MeshBasicMaterial, MathUtils, Quaternion, Vector3,
  type Object3D,
} from 'three';
import { clone as cloneRig } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import type { Look } from '../people/looks';
import { RUN_SPEED, WALK_SPEED, type Player } from './player';

/** Mixamo exports in centimetres; the game works in metres. */
const SCALE = 0.01;
const LYING = 0.2;

/** The shared Mixamo character and its four clips. Loaded once, copied for everyone who needs a body. */
export interface RigAssets {
  model: Object3D;
  idle: AnimationClip;
  walk: AnimationClip;
  run: AnimationClip;
  fall: AnimationClip;
}

let assets: Promise<RigAssets> | null = null;

/** Loads the Mixamo files. Rejects if any is missing; callers then keep the drawn figures. */
export function loadRig(): Promise<RigAssets> {
  assets ??= (async () => {
    const loader = new FBXLoader();
    const [body, idle, run, fall] = await Promise.all([
      loader.loadAsync('/anim/xbot_walk.fbx'),
      loader.loadAsync('/anim/idle.fbx'),
      loader.loadAsync('/anim/run.fbx'),
      loader.loadAsync('/anim/fall.fbx'),
    ]);
    const walk = body.animations[0];
    const [i, r, f] = [idle.animations[0], run.animations[0], fall.animations[0]];
    if (!walk || !i || !r || !f) throw new Error('Mixamo clip missing');
    body.scale.setScalar(SCALE);
    return { model: body, idle: i, walk, run: r, fall: f };
  })();
  assets.catch(() => { assets = null; });
  return assets;
}

/**
 * A rigged Mixamo character. Same surface as Figure, so the game can swap between them.
 * Blends idle, walk and run by speed, and the falling clip while in the air.
 */
export class RiggedFigure {
  readonly root = new Group();
  readonly shadow: Mesh;
  private mixer: AnimationMixer;
  private idle;
  private walk;
  private run;
  private fall;
  private facing: number;
  private drawnY: number | null = null;
  private effort = 0;
  private air = 0;
  private lying = new Quaternion();
  private middle = new Vector3();
  private up = new Vector3(0, 1, 0);

  /** A body of its own, tinted by look: coat colour for the body, trouser colour for the joints. */
  constructor(rig: RigAssets, facing: number, look?: Look) {
    const model = cloneRig(rig.model);
    if (look) tint(model, look);
    this.root.add(model);
    this.facing = facing;
    this.mixer = new AnimationMixer(model);
    this.idle = this.mixer.clipAction(rig.idle);
    this.walk = this.mixer.clipAction(rig.walk);
    this.run = this.mixer.clipAction(rig.run);
    this.fall = this.mixer.clipAction(rig.fall);
    for (const action of [this.idle, this.walk, this.run, this.fall]) {
      action.play();
      action.setEffectiveWeight(0);
    }
    this.idle.setEffectiveWeight(1);
    this.shadow = new Mesh(
      new CircleGeometry(0.45, 20).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.34, depthWrite: false }),
    );
  }

  /** Standing, walking, running or falling. at is the smoothed position between physics ticks; ground is the height below it. */
  update(player: Player, at: Vector3, ground: number, dt: number): void {
    const { velocity: v, grounded } = player;
    const speed = player.actual.length();
    if (Math.hypot(v.x, v.z) > 0.4) {
      const turn = Math.atan2(v.x, v.z) - this.facing;
      const shortest = Math.atan2(Math.sin(turn), Math.cos(turn));
      this.facing += shortest * (1 - Math.exp(-12 * dt));
    }
    this.drawnY = this.drawnY === null || !grounded ? at.y : MathUtils.damp(this.drawnY, at.y, 22, dt);
    this.effort = MathUtils.damp(this.effort, speed, 12, dt);
    this.air = MathUtils.damp(this.air, grounded ? 0 : 1, 14, dt);
    const moving = MathUtils.smoothstep(this.effort, WALK_SPEED * 0.4, WALK_SPEED);
    const running = MathUtils.smoothstep(this.effort, WALK_SPEED, RUN_SPEED);
    const ground_ = 1 - this.air;
    this.idle.setEffectiveWeight((1 - moving) * ground_);
    this.walk.setEffectiveWeight(moving * (1 - running) * ground_);
    this.run.setEffectiveWeight(running * ground_);
    this.fall.setEffectiveWeight(this.air);
    // Feet keep pace with the ground covered.
    this.walk.timeScale = MathUtils.clamp(this.effort / WALK_SPEED, 0.5, 1.6);
    this.run.timeScale = MathUtils.clamp(this.effort / RUN_SPEED, 0.7, 1.4);
    this.mixer.update(dt);
    this.root.position.set(at.x, this.drawnY, at.z);
    this.root.quaternion.setFromAxisAngle(this.up, this.facing);
    this.placeShadow(at, ground);
  }

  /** Knocked out: the body lies in the turn of the player's body. */
  updateDown(_player: Player, at: Vector3, turn: Quaternion, ground: number, dt: number): void {
    this.mixer.update(dt);
    this.lying.copy(turn);
    this.middle.copy(at).setY(at.y + LYING);
    this.root.position.copy(this.middle);
    this.root.quaternion.copy(this.lying);
    this.placeShadow(at, ground);
  }

  private placeShadow(at: Vector3, ground: number): void {
    const lift = Math.max(0, at.y - ground);
    this.shadow.position.set(at.x, ground + 0.035, at.z);
    this.shadow.scale.setScalar(1 + lift * 0.3);
    (this.shadow.material as MeshBasicMaterial).opacity = 0.34 / (1 + lift * 1.5);
  }
}

/** Gives a copied body its own materials, so one person's colours never change another's. */
function tint(model: Object3D, look: Look): void {
  model.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const copy = (m: Material): Material & { color?: Color } => m.clone() as Material & { color?: Color };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(copy) : copy(mesh.material);
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of list as (Material & { color?: Color })[]) {
      m.color?.set(m.name.includes('Joints') ? look.pants : look.coat);
    }
  });
}
