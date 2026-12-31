import {
  Color, Euler, InstancedMesh, Matrix4, Quaternion, Vector3,
  type BufferGeometry, type Material,
} from 'three';

export interface Turn { x?: number; y?: number; z?: number }

/** Collects many copies of one shape, then draws them all in a single call. */
export class ShapeBatch {
  readonly matrices: Matrix4[] = [];
  private colors: Color[] = [];

  constructor(private geometry: BufferGeometry, private material: Material, private castShadow = true) {}

  /** Position is the centre of the shape; size scales the unit geometry. */
  add(x: number, y: number, z: number, w: number, h: number, d: number, color: number, turn: Turn = {}): void {
    const rotation = new Quaternion().setFromEuler(new Euler(turn.x ?? 0, turn.y ?? 0, turn.z ?? 0, 'YXZ'));
    this.matrices.push(new Matrix4().compose(new Vector3(x, y, z), rotation, new Vector3(w, h, d)));
    this.colors.push(new Color(color));
  }

  /** Same as add, but y is the underside: handy for things standing on something. */
  stand(x: number, base: number, z: number, w: number, h: number, d: number, color: number, turn?: Turn): void {
    this.add(x, base + h / 2, z, w, h, d, color, turn);
  }

  build(): InstancedMesh {
    const mesh = new InstancedMesh(this.geometry, this.material, this.matrices.length);
    this.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    this.colors.forEach((c, i) => mesh.setColorAt(i, c));
    mesh.castShadow = this.castShadow;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.computeBoundingSphere();
    return mesh;
  }
}
