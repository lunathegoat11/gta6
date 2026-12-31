import {
  AnimationClip, AnimationMixer, CircleGeometry, Group, Mesh, MeshBasicMaterial, MathUtils, Quaternion, Vector3,
  type AnimationAction, type Object3D,
} from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import type { Player } from './player';

/** Mixamo exports in centimetres; the game works in metres. */
const SCALE = 0.01;
const WALK_AT = 0.5; // metres per second before the walk clip takes over from idle
const LYING = 0.2;

/**
 * The player as a rigged Mixamo character. Same surface as Figure, so the game can swap between them.
 * Plays the walk clip while moving and the idle clip while standing. Falls back to nothing if the files fail to load.
 */
export class RiggedFigure {
  readonly root = new Group();
  readonly shadow: Mesh;
  private mixer: AnimationMixer;
  private walk: AnimationAction;
  private idle: AnimationAction;
  private facing: number;
  private drawnY: number | null = null;
  private effort = 0;
  private lying = new Quaternion();
  private middle = new Vector3();

  private constructor(model: Object3D, walkClip: AnimationClip, idleClip: AnimationClip, facing: number) {
    model.scale.setScalar(SCALE);
    this.root.add(model);
    this.facing = facing;
    this.mixer = new AnimationMixer(model);
    this.walk = this.mixer.clipAction(walkClip);
    this.idle = this.mixer.clipAction(idleClip);
    this.walk.play();
    this.idle.play();
    this.walk.setEffectiveWeight(0);
    this.idle.setEffectiveWeight(1);
    this.shadow = new Mesh(
      new CircleGeometry(0.45, 20).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.34, depthWrite: false }),
    );
  }

  /** Loads the skinned walk file and the idle clip. Rejects if either fails, and the caller keeps the old figure. */
  static async load(facing: number): Promise<RiggedFigure> {
    const loader = new FBXLoader();
    const [skinned, idle] = await Promise.all([loader.loadAsync('/anim/xbot_walk.fbx'), loader.loadAsync('/anim/idle.fbx')]);
    const walkClip = skinned.animations[0];
    const idleClip = idle.animations[0];
    if (!walkClip || !idleClip) throw new Error('Mixamo clip missing');
    return new RiggedFigure(skinned, walkClip, idleClip, facing);
  }

  /** Standing or walking. at is the smoothed position between physics ticks; ground is the height below it. */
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
    const walking = MathUtils.smoothstep(this.effort, WALK_AT * 0.5, WALK_AT * 1.5);
    this.walk.setEffectiveWeight(walking);
    this.idle.setEffectiveWeight(1 - walking);
    // Walk speed follows how fast they are going, so the feet keep up with the ground.
    this.walk.timeScale = MathUtils.clamp(this.effort / 1.4, 0.6, 2.2);
    this.mixer.update(dt);
    this.root.position.set(at.x, this.drawnY, at.z);
    this.root.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), this.facing);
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
