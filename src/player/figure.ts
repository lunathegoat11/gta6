import {
  BoxGeometry, CircleGeometry, Group, MathUtils, Mesh, MeshBasicMaterial, MeshLambertMaterial, Quaternion, Vector3,
} from 'three';
import { HEIGHT, RUN_SPEED, WALK_SPEED, type Player } from './player';
import { LYING } from './tumble';

const COAT = 0x44613f;
const SKIN = 0xb07a55;
const JEANS = 0x2c3650;
const BEANIE = 0xd9632b;
const SHOE = 0xe8e2d2;

const UP = new Vector3(0, 1, 0);
const HALF = HEIGHT / 2;

const cube = new BoxGeometry();

function part(parent: Group, color: number, w: number, h: number, d: number, y: number, z = 0): void {
  const mesh = new Mesh(cube, new MeshLambertMaterial({ color }));
  mesh.scale.set(w, h, d);
  mesh.position.set(0, y, z);
  mesh.receiveShadow = true;
  parent.add(mesh);
}

function joint(parent: Group, x: number, y: number): Group {
  const g = new Group();
  g.position.set(x, y, 0);
  parent.add(g);
  return g;
}

/** Blocky stand-in body, 1.78 m tall, animated in code. It faces +z. */
export class Figure {
  readonly root = new Group();
  readonly shadow: Mesh;
  private body = new Group();
  private hips: Group[] = [];
  private knees: Group[] = [];
  private shoulders: Group[] = [];
  private elbows: Group[] = [];
  private stride = 0;
  private effort = 0;
  private air = 0;
  private facing: number;
  private drawnY: number | null = null;
  private flail = 0;
  private upright = new Quaternion();
  private lying = new Quaternion();
  private middle = new Vector3();

  constructor(facing: number) {
    this.facing = facing;
    this.root.add(this.body);
    part(this.body, COAT, 0.44, 0.6, 0.25, 1.17);
    part(this.body, 0x38502f, 0.46, 0.09, 0.27, 0.88);
    part(this.body, SKIN, 0.12, 0.1, 0.12, 1.5);
    part(this.body, SKIN, 0.21, 0.24, 0.23, 1.62);
    part(this.body, 0x7d5238, 0.05, 0.05, 0.05, 1.61, 0.13); // nose, so you can tell front from back
    part(this.body, BEANIE, 0.24, 0.12, 0.26, 1.72);
    for (const side of [-1, 1]) {
      const hip = joint(this.body, side * 0.11, 0.88);
      part(hip, JEANS, 0.17, 0.46, 0.19, -0.21);
      const knee = joint(hip, 0, -0.42);
      part(knee, JEANS, 0.15, 0.4, 0.17, -0.2);
      part(knee, SHOE, 0.15, 0.09, 0.29, -0.415, 0.05);
      const shoulder = joint(this.body, side * 0.285, 1.42);
      part(shoulder, COAT, 0.13, 0.34, 0.16, -0.14);
      const elbow = joint(shoulder, 0, -0.3);
      part(elbow, COAT, 0.12, 0.26, 0.14, -0.12);
      part(elbow, SKIN, 0.1, 0.1, 0.11, -0.29);
      this.hips.push(hip);
      this.knees.push(knee);
      this.shoulders.push(shoulder);
      this.elbows.push(elbow);
    }
    // City shadows are drawn once and never again, so the player gets a cheap disc instead.
    this.shadow = new Mesh(
      new CircleGeometry(0.42, 20).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ color: 0x000000, transparent: true, depthWrite: false }),
    );
  }

  /** Tumbling, lying still, or getting up again. turn is how the body lies. */
  updateDown(player: Player, at: Vector3, turn: Quaternion, ground: number, dt: number): void {
    const { velocity } = player.tumble;
    const loose = player.posture === 'down' ? Math.min(1, velocity.length() / 6) : 0;
    this.flail += dt * (4 + velocity.length());
    if (player.posture !== 'rising') {
      this.lying.copy(turn);
      this.middle.copy(at).setY(at.y + LYING);
      if (velocity.lengthSq() > 4) this.facing = Math.atan2(velocity.x, velocity.z);
    }
    // The body turns around its middle on the ground and around its feet when standing.
    const up = MathUtils.smootherstep(player.posture === 'rising' ? player.rise : 0, 0.15, 1);
    this.upright.setFromAxisAngle(UP, this.facing);
    this.root.quaternion.slerpQuaternions(this.lying, this.upright, up);
    this.body.position.y = -HALF * (1 - up);
    this.root.position.lerpVectors(this.middle, at, up);
    const crouch = Math.sin(up * Math.PI);
    [0, 1].forEach((i) => {
      const wave = Math.sin(this.flail + i * 2.4) * loose;
      this.hips[i]!.rotation.x = -0.35 * (1 - up) - wave * 0.7 - crouch * 1.2;
      this.knees[i]!.rotation.x = 0.5 * (1 - up) + Math.abs(wave) * 0.9 + crouch * 1.5;
      this.shoulders[i]!.rotation.x = -wave * 1.4 - crouch * 0.6;
      this.shoulders[i]!.rotation.z = (i ? 1 : -1) * (0.06 + 0.5 * (1 - up) + Math.abs(wave) * 0.8);
      this.elbows[i]!.rotation.x = -0.4 - Math.abs(wave);
    });
    this.body.rotation.x = crouch * 0.5;
    this.drawnY = null;
    this.stride = this.effort = 0;
    this.placeShadow(at, ground);
  }

  /** at is the smoothed position between physics ticks; ground is the height below it. */
  update(player: Player, at: Vector3, ground: number, dt: number): void {
    const { velocity: v, grounded } = player;
    const speed = player.actual.length();
    if (Math.hypot(v.x, v.z) > 0.4) {
      const turn = Math.atan2(v.x, v.z) - this.facing;
      const shortest = Math.atan2(Math.sin(turn), Math.cos(turn));
      this.facing += shortest * (1 - Math.exp(-12 * dt));
    }
    // Smooth curb steps on the ground, follow exactly in the air.
    this.drawnY = this.drawnY === null || !grounded ? at.y : MathUtils.damp(this.drawnY, at.y, 22, dt);

    this.effort = MathUtils.damp(this.effort, speed, 12, dt);
    this.air = MathUtils.damp(this.air, grounded ? 0 : 1, 14, dt);
    const running = MathUtils.smoothstep(this.effort, WALK_SPEED, RUN_SPEED);
    const moving = Math.min(1, this.effort / 1.5);
    // Longer strides when running, so steps match the ground covered.
    this.stride += (this.effort * dt * Math.PI) / MathUtils.lerp(0.95, 1.6, running);

    const walk = moving * (1 - this.air);
    const swing = walk * MathUtils.lerp(0.55, 0.95, running);
    [0, 1].forEach((i) => {
      const phase = this.stride + i * Math.PI;
      this.hips[i]!.rotation.x = -Math.sin(phase) * swing - this.air * (i ? 0.9 : 0.15);
      this.knees[i]!.rotation.x =
        Math.max(0, Math.cos(phase)) * walk * MathUtils.lerp(0.7, 1.6, running) + this.air * (i ? 1.2 : 0.5);
      this.shoulders[i]!.rotation.x = Math.sin(phase) * swing * 0.9 + this.air * -0.5;
      this.shoulders[i]!.rotation.z = (i ? 1 : -1) * (0.06 + this.air * 0.5);
      this.elbows[i]!.rotation.x = -0.15 - walk * MathUtils.lerp(0.2, 1.3, running) - this.air * 0.4;
    });
    this.body.rotation.x = walk * running * 0.16;
    this.body.position.y = Math.abs(Math.cos(this.stride)) * walk * 0.05;

    this.root.position.set(at.x, this.drawnY, at.z);
    this.root.rotation.set(0, this.facing, 0);
    this.placeShadow(at, ground);
  }

  private placeShadow(at: Vector3, ground: number): void {
    const lift = Math.max(0, at.y - ground);
    this.shadow.position.set(at.x, ground + 0.035, at.z);
    this.shadow.scale.setScalar(1 + lift * 0.3);
    (this.shadow.material as MeshBasicMaterial).opacity = 0.34 / (1 + lift * 1.5);
  }
}
