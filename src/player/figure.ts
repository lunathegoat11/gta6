import {
  BufferGeometry, CapsuleGeometry, CircleGeometry, Group, LatheGeometry, MathUtils, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  Quaternion, SphereGeometry, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Look } from '../people/looks';
import { paint } from '../vehicle/shapes';
import { HEIGHT, RUN_SPEED, WALK_SPEED, type Player } from './player';
import { LYING } from './tumble';

const UP = new Vector3(0, 1, 0);
const HALF = HEIGHT / 2;
const cloth = new MeshLambertMaterial({ vertexColors: true });

/** A turned shape with rounded ends: [height, radius] from the bottom up, flattened front to back by depth. */
function turned(color: number, profile: [number, number][], depth = 1, sides = 14): BufferGeometry {
  return paint(new LatheGeometry(profile.map(([y, r]) => new Vector2(Math.max(r, 0.001), y)), sides).scale(1, 1, depth), color);
}

function ball(color: number, x: number, y: number, z: number, w: number, h: number, d: number): BufferGeometry {
  return paint(new SphereGeometry(1, 14, 10).scale(w, h, d).translate(x, y, z), color);
}

function part(parent: Group, shapes: BufferGeometry[]): void {
  const mesh = new Mesh(mergeGeometries(shapes), cloth);
  mesh.receiveShadow = true;
  parent.add(mesh);
}

function joint(parent: Group, x: number, y: number): Group {
  const g = new Group();
  g.position.set(x, y, 0);
  parent.add(g);
  return g;
}

function darker(color: number, share: number): number {
  const c = (shift: number) => Math.round(((color >> shift) & 255) * share) << shift;
  return c(16) | c(8) | c(0);
}

function headShapes({ skin, hair, hat }: Look): BufferGeometry[] {
  const shapes = [
    turned(skin, [[1.42, 0.062], [1.5, 0.054], [1.56, 0.056]], 1, 10),
    ball(skin, 0, 1.655, 0.005, 0.083, 0.112, 0.1),
    ball(skin, 0, 1.6, 0.03, 0.06, 0.06, 0.067), // jaw
    ball(darker(skin, 0.86), 0, 1.638, 0.104, 0.014, 0.022, 0.02), // nose
    ball(darker(skin, 0.62), 0, 1.594, 0.09, 0.024, 0.006, 0.008), // mouth
  ];
  for (const s of [-1, 1]) {
    shapes.push(
      ball(darker(skin, 0.92), s * 0.083, 1.65, 0, 0.012, 0.028, 0.018),
      ball(0x17120f, s * 0.034, 1.664, 0.092, 0.011, 0.009, 0.008),
      ball(darker(hair, 0.7), s * 0.035, 1.688, 0.093, 0.02, 0.005, 0.007),
    );
  }
  const cap = new SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
  if (hat) {
    shapes.push(
      paint(cap.scale(0.098, 0.1, 0.112).translate(0, 1.692, 0), hair),
      turned(darker(hair, 0.82), [[1.672, 0.095], [1.676, 0.103], [1.705, 0.103], [1.712, 0.095]], 1.13, 16),
    );
  } else {
    shapes.push(
      paint(cap.scale(0.092, 0.092, 0.108).rotateX(-0.28).translate(0, 1.685, -0.008), hair),
      ball(hair, 0, 1.65, -0.045, 0.086, 0.085, 0.068),
    );
  }
  return shapes;
}

/** A person 1.78 m tall with jointed limbs, animated in code. It faces +z. */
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

  constructor(facing: number, look: Look) {
    this.facing = facing;
    this.root.add(this.body);
    const { coat, skin, pants, shoes } = look;
    part(this.body, [
      // An open jacket over a shirt, tied in slightly at the waist.
      turned(coat, [[0.82, 0.15], [0.83, 0.176], [0.92, 0.168], [1.05, 0.162], [1.2, 0.183], [1.32, 0.194], [1.4, 0.165], [1.45, 0.1], [1.475, 0.06]], 0.62, 18),
      turned(darker(coat, 0.7), [[1.42, 0.085], [1.49, 0.088], [1.5, 0.075]], 0.95, 14), // collar
      turned(pants, [[0.78, 0.05], [0.8, 0.14], [0.88, 0.155], [0.93, 0.14]], 0.68, 16),
      paint(new CapsuleGeometry(0.02, 0.42, 3, 8).scale(1, 1, 0.4).translate(0, 1.12, 0.112), darker(coat, 0.55)),
      ...headShapes(look),
    ]);
    for (const side of [-1, 1]) {
      const hip = joint(this.body, side * 0.09, 0.88);
      part(hip, [turned(pants, [[-0.46, 0.03], [-0.44, 0.062], [-0.3, 0.07], [-0.1, 0.086], [0, 0.088], [0.05, 0.05]])]);
      const knee = joint(hip, 0, -0.42);
      part(knee, [
        turned(pants, [[-0.4, 0.05], [-0.39, 0.062], [-0.15, 0.064], [0, 0.064], [0.04, 0.03]]),
        paint(new CapsuleGeometry(0.046, 0.15, 5, 12).rotateX(Math.PI / 2).scale(1, 0.82, 1).translate(0, -0.415, 0.055), shoes),
        paint(new CapsuleGeometry(0.05, 0.16, 3, 12).rotateX(Math.PI / 2).scale(1, 0.3, 1).translate(0, -0.45, 0.055), darker(shoes, 0.55)),
      ]);
      const shoulder = joint(this.body, side * 0.196, 1.37);
      part(shoulder, [turned(coat, [[-0.32, 0.03], [-0.3, 0.048], [-0.15, 0.05], [-0.02, 0.057], [0.025, 0.05], [0.045, 0.02]])]);
      const elbow = joint(shoulder, 0, -0.29);
      part(elbow, [
        turned(coat, [[-0.24, 0.03], [-0.235, 0.044], [-0.1, 0.046], [0, 0.049], [0.035, 0.025]]),
        ball(skin, 0, -0.285, 0.005, 0.026, 0.052, 0.038),
        ball(skin, -side * 0.024, -0.268, 0.028, 0.011, 0.028, 0.013), // thumb
      ]);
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
      // Both hands out for a car door.
      this.shoulders[i]!.rotation.x = MathUtils.lerp(this.shoulders[i]!.rotation.x, -1.25 - i * 0.25, player.reaching);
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
