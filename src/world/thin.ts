import { InstancedMesh, Matrix4, Vector3, type Camera, type Object3D } from 'three';

const WORTH = 15000; // triangles in all its copies from which a batch is worth thinning out
const EVERY = 0.4; // seconds
const MOVES = 9; // metres the camera has to have moved
const TURNS = 0.2; // or radians it has turned, where things behind it are left out
const CLOSE = 42; // metres within which everything stays, for its shadow

interface Batch { mesh: InstancedMesh; all: Float32Array; tint: Float32Array | null; at: Float32Array; count: number }

/**
 * Draws only the copies of things that are near enough to be seen. The city is made of a few dozen models, each drawn
 * thousands of times in one go, and one go can't leave out what is half a mile away by itself.
 */
export class Thinner {
  private batches: Batch[] = [];
  private last = new Vector3(Infinity, 0, 0);
  private since = 9;
  private way = new Vector3();
  private was = new Vector3();

  /** reach is how far small things can be seen, metres. skip: batches whose copies get moved about. */
  constructor(city: Object3D, private reach: number, skip: ReadonlySet<Object3D>, private ahead = false) {
    const m = new Matrix4();
    city.traverse((o) => {
      const mesh = o as InstancedMesh;
      if (!mesh.isInstancedMesh || skip.has(mesh) || mesh.count < 12) return;
      const g = mesh.geometry;
      const triangles = (g.getIndex()?.count ?? g.getAttribute('position')?.count ?? 0) / 3;
      if (triangles * mesh.count < WORTH || triangles < 24) return; // plain boxes are cheap, and often whole houses
      const at = new Float32Array(mesh.count * 2);
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m);
        at[i * 2] = m.elements[12]!;
        at[i * 2 + 1] = m.elements[14]!;
      }
      mesh.frustumCulled = false;
      this.batches.push({ mesh, at, count: mesh.count, all: (mesh.instanceMatrix.array as Float32Array).slice(), tint: mesh.instanceColor ? (mesh.instanceColor.array as Float32Array).slice() : null });
    });
  }

  update(camera: Camera, dt: number): void {
    this.since += dt;
    const { way } = this;
    camera.getWorldDirection(way).setY(0).normalize();
    const turned = this.ahead && way.angleTo(this.was) > TURNS;
    if (this.since < (turned ? 0.12 : EVERY) || (!turned && this.last.distanceTo(camera.position) < MOVES)) return;
    this.since = 0;
    this.was.copy(way);
    this.last.copy(camera.position);
    const { x, z } = camera.position;
    const most = this.reach ** 2;
    for (const { mesh, all, tint, at, count } of this.batches) {
      const to = mesh.instanceMatrix.array as Float32Array;
      const color = mesh.instanceColor?.array as Float32Array | undefined;
      let n = 0;
      for (let i = 0; i < count; i++) {
        const [dx, dz] = [at[i * 2]! - x, at[i * 2 + 1]! - z];
        const far = dx * dx + dz * dz;
        if (far > most || (this.ahead && far > CLOSE * CLOSE && dx * way.x + dz * way.z < 0.35 * Math.sqrt(far))) continue;
        for (let k = 0; k < 16; k++) to[n * 16 + k] = all[i * 16 + k]!;
        if (tint && color) for (let k = 0; k < 3; k++) color[n * 3 + k] = tint[i * 3 + k]!;
        n++;
      }
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
}
