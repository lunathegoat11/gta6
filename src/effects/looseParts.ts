import { Euler, Group, MathUtils, Mesh, Quaternion, Vector3, type BufferGeometry, type Material } from 'three';
import { GRAVITY } from '../core/physics';

const MOST = 14;
const STAYS = 60; // seconds

/** A hood, bumper, door or mirror on its way from a car to the road. */
export interface Fallen {
  parts: { geometry: BufferGeometry; material: Material }[];
  at: Vector3;
  turn: Quaternion;
  velocity: Vector3;
}

interface Piece {
  root: Group; velocity: Vector3; spin: Vector3; age: number; thick: number; resting: boolean;
  flat: Quaternion;
}

/** Big pieces of cars. They tumble, skid to a halt and lie there until the street is swept. */
export class LooseParts {
  readonly group = new Group();
  private pieces: Piece[] = [];
  private turn = new Quaternion();
  private e = new Euler();
  private size = new Vector3();

  add({ parts, at, turn, velocity }: Fallen): void {
    if (this.pieces.length >= MOST) this.remove(this.pieces[0]!);
    const root = new Group();
    root.position.copy(at);
    root.quaternion.copy(turn);
    for (const { geometry, material } of parts) {
      const m = new Mesh(geometry, material);
      m.receiveShadow = true;
      root.add(m);
    }
    const box = parts[0]!.geometry.boundingBox ?? (parts[0]!.geometry.computeBoundingBox(), parts[0]!.geometry.boundingBox!);
    const { x, y, z } = box.getSize(this.size);
    // It ends up on its largest side: doors fall over, hoods and bumpers lie as they are.
    const heading = new Euler().setFromQuaternion(turn, 'YXZ').y;
    const tip = x < y && x < z ? Math.PI / 2 : 0;
    const flat = new Quaternion().setFromEuler(new Euler(Math.random() * 0.06, heading + MathUtils.randFloatSpread(1.4), tip * (Math.random() < 0.5 ? 1 : -1), 'YXZ'));
    this.pieces.push({
      root, flat, velocity: velocity.clone(), age: 0, resting: false, thick: Math.min(x, y, z) / 2,
      spin: new Vector3(MathUtils.randFloatSpread(6), MathUtils.randFloatSpread(5), MathUtils.randFloatSpread(6)),
    });
    this.group.add(root);
  }

  private remove(p: Piece): void {
    p.root.removeFromParent();
    for (const m of p.root.children) (m as Mesh).geometry.dispose();
    this.pieces.splice(this.pieces.indexOf(p), 1);
  }

  /** ground finds the height of the road under a place. */
  update(dt: number, ground: (at: Vector3, lift: number) => number): void {
    for (const p of [...this.pieces]) {
      p.age += dt;
      if (p.age > STAYS) this.remove(p);
      if (p.resting) continue;
      const { position, quaternion } = p.root;
      p.velocity.y -= GRAVITY * dt;
      position.addScaledVector(p.velocity, dt);
      const floor = ground(position, 0.6) + p.thick + 0.02;
      if (position.y > floor) {
        quaternion.multiply(this.turn.setFromEuler(this.e.set(p.spin.x * dt, p.spin.y * dt, p.spin.z * dt)));
        continue;
      }
      position.y = floor;
      if (p.velocity.y < 0) p.velocity.y *= -0.22;
      const drag = Math.exp(-3.4 * dt);
      p.velocity.x *= drag;
      p.velocity.z *= drag;
      p.spin.multiplyScalar(0.6);
      quaternion.slerp(p.flat, 1 - Math.exp(-11 * dt));
      if (p.velocity.lengthSq() < 0.08 && quaternion.angleTo(p.flat) < 0.02) p.resting = true;
    }
  }
}
