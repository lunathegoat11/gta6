import { Color, Euler, InstancedMesh, Matrix4, Quaternion, Vector3, type BufferGeometry } from 'three';
import type { Look, Part } from './look';

export interface Turn { x?: number; y?: number; z?: number }

/** What a batch draws: a plain shape in one of the city's materials, or a model from the street kit. */
export type Source = { shape: () => BufferGeometry; material: string } | { model: string };

/** Collects many copies of one thing, then draws them all in a single call for each of its materials. */
export class ShapeBatch {
  readonly matrices: Matrix4[] = [];
  private colors: Color[] = [];

  /** Only names what to draw, so the city can be laid out without a graphics card. */
  constructor(private source: Source, private castShadow = true) {}

  /** Position is the centre of the shape; size scales the unit geometry. */
  add(x: number, y: number, z: number, w: number, h: number, d: number, color: number | Color, turn: Turn = {}): void {
    const rotation = new Quaternion().setFromEuler(new Euler(turn.x ?? 0, turn.y ?? 0, turn.z ?? 0, 'YXZ'));
    this.matrices.push(new Matrix4().compose(new Vector3(x, y, z), rotation, new Vector3(w, h, d)));
    this.colors.push(new Color(color));
  }

  /** Same as add, but y is the underside: handy for things standing on something. */
  stand(x: number, base: number, z: number, w: number, h: number, d: number, color: number, turn?: Turn): void {
    this.add(x, base + h / 2, z, w, h, d, color, turn);
  }

  /** A model: y is where it stands and yaw the way it faces, 0 being +z. */
  put(x: number, y: number, z: number, yaw = 0, color: number | Color = 0xffffff, w = 1, h = 1, d = 1): void {
    this.add(x, y, z, w, h, d, color, { y: yaw });
  }

  build(look: Look): InstancedMesh[] {
    if (this.matrices.length === 0) return [];
    const parts: Part[] = 'model' in this.source ? look.parts(this.source.model)
      : [{ geometry: this.source.shape(), material: look.material(this.source.material) }];
    return parts.map(({ geometry, material }) => {
      const mesh = new InstancedMesh(geometry, material, this.matrices.length);
      this.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
      this.colors.forEach((c, i) => mesh.setColorAt(i, c));
      mesh.userData['casts'] = this.castShadow && !material.transparent; // sunlight.ts decides in which frames
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.computeBoundingSphere();
      return mesh;
    });
  }
}
