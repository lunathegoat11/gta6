import {
  BoxGeometry, Color, DynamicDrawUsage, Euler, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3,
} from 'three';
import { GRAVITY } from '../core/physics';

interface Bit {
  position: Vector3;
  velocity: Vector3;
  turn: Euler;
  spin: Vector3;
  size: Vector3;
  ground: number;
  age: number;
  life: number;
  resting: boolean;
}

/** Glass, trim and litter. They bounce once or twice, lie there a while, then shrink away. */
export class Debris {
  readonly mesh: InstancedMesh;
  private bits: Bit[] = [];
  private next = 0;
  private matrix = new Matrix4();
  private rotation = new Quaternion();
  private scale = new Vector3();
  private alive = 0;

  constructor(private max: number) {
    this.mesh = new InstancedMesh(new BoxGeometry(), new MeshStandardMaterial(), max);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    const none = new Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) {
      this.mesh.setMatrixAt(i, none);
      this.mesh.setColorAt(i, new Color(0xffffff)); // reserves the color buffer
      this.bits.push({
        position: new Vector3(), velocity: new Vector3(), turn: new Euler(), spin: new Vector3(), size: new Vector3(),
        ground: 0, age: 1, life: 0, resting: true,
      });
    }
  }

  throw(at: Vector3, velocity: Vector3, spin: Vector3, w: number, h: number, d: number, color: Color, ground: number, life: number): void {
    const i = this.next;
    this.next = (i + 1) % this.max;
    const b = this.bits[i]!;
    b.position.copy(at);
    b.velocity.copy(velocity);
    b.spin.copy(spin);
    b.turn.set(spin.x, spin.y, spin.z);
    b.size.set(w, h, d);
    Object.assign(b, { ground, age: 0, life, resting: false });
    this.mesh.setColorAt(i, color);
    this.mesh.instanceColor!.needsUpdate = true;
  }

  update(dt: number): void {
    this.alive = 0;
    this.bits.forEach((b, i) => {
      if (b.age >= b.life) return;
      b.age += dt;
      this.alive++;
      const shrinking = b.life - b.age < 0.4;
      if (b.resting && !shrinking) return;
      if (!b.resting) {
        b.velocity.y -= GRAVITY * dt;
        b.position.addScaledVector(b.velocity, dt);
        b.turn.x += b.spin.x * dt;
        b.turn.y += b.spin.y * dt;
        b.turn.z += b.spin.z * dt;
        const floor = b.ground + b.size.y / 2 + 0.01;
        if (b.position.y < floor) {
          b.position.y = floor;
          if (b.velocity.y > -1.5) {
            b.resting = true;
            b.turn.x = b.turn.z = 0; // lies flat
          }
          b.velocity.set(b.velocity.x * 0.55, -b.velocity.y * 0.3, b.velocity.z * 0.55);
          b.spin.multiplyScalar(0.5);
        }
      }
      const left = Math.max(0, Math.min(1, (b.life - b.age) / 0.4));
      this.matrix.compose(b.position, this.rotation.setFromEuler(b.turn), this.scale.copy(b.size).multiplyScalar(left));
      this.mesh.setMatrixAt(i, this.matrix);
      this.mesh.instanceMatrix.needsUpdate = true;
    });
    this.mesh.visible = this.alive > 0;
  }
}
