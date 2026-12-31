import {
  BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, MeshBasicMaterial, Vector3,
} from 'three';
import type { Car } from './car';

const MAX = 3000; // pieces kept, several hundred metres of rubber
const FADING = 200; // the oldest pieces thin out before they are reused
const PIECE = 0.22; // metres between points along a mark
const HALF_TIRE = 0.105;
const LIFT = 0.025; // above lane paint
const DARKEST = 165; // opacity, out of 255
const RUBBER = 1; // linear, not sRGB: 12 would already match the asphalt

interface Trail {
  active: boolean;
  point: Vector3;
  left: Vector3;
  right: Vector3;
  alpha: number;
}

/**
 * Rubber left on the road. All marks share one mesh with a fixed number of pieces, reused from the
 * oldest, so a long session costs the same single draw call as a short one.
 */
export class SkidMarks {
  readonly mesh: Mesh;
  private positions = new BufferAttribute(new Float32Array(MAX * 4 * 3), 3).setUsage(DynamicDrawUsage);
  private colors = new BufferAttribute(new Uint8Array(MAX * 4 * 4), 4, true).setUsage(DynamicDrawUsage);
  private next = 0;
  private used = 0;
  private trails: Trail[] = [0, 1, 2, 3].map(() => ({
    active: false, point: new Vector3(), left: new Vector3(), right: new Vector3(), alpha: 0,
  }));
  private at = new Vector3();
  private side = new Vector3();
  private newLeft = new Vector3();
  private newRight = new Vector3();

  constructor() {
    const geometry = new BufferGeometry();
    const index = new Uint32Array(MAX * 6);
    for (let i = 0; i < MAX; i++) index.set([0, 1, 2, 2, 1, 3].map((n) => n + i * 4), i * 6);
    geometry.setIndex(new BufferAttribute(index, 1));
    geometry.setAttribute('position', this.positions);
    geometry.setAttribute('color', this.colors);
    geometry.setDrawRange(0, 0);
    this.mesh = new Mesh(geometry, new MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
    }));
    this.mesh.frustumCulled = false; // its bounds change with every skid
    this.mesh.renderOrder = -1; // under the soft shadows of the car and player
  }

  get count(): number {
    return this.used;
  }

  /** Call once per physics tick, after the car has moved. */
  record(car: Car): void {
    car.wheels.forEach((_, i) => {
      const trail = this.trails[i]!;
      const strength = car.skid[i]!;
      const contact = strength > 0.08 ? car.vehicle.wheelContactPoint(i) : null;
      if (!contact) {
        trail.active = false;
        return;
      }
      this.at.set(contact.x, contact.y + LIFT, contact.z);
      const alpha = Math.round(strength * DARKEST);
      if (!trail.active) {
        // The first piece grows out of nothing, so marks don't start with a hard edge.
        this.edges(car.forward, trail.left, trail.right);
        trail.point.copy(this.at);
        trail.alpha = 0;
        trail.active = true;
        return;
      }
      const moved = this.side.copy(this.at).sub(trail.point);
      if (Math.abs(moved.y) > 0.08 || moved.lengthSq() > 4) {
        trail.active = false; // up a curb, or the car was reset: don't draw a ramp
        return;
      }
      if (moved.lengthSq() < PIECE * PIECE) return;
      this.edges(moved, this.newLeft, this.newRight);
      this.addPiece(trail, alpha);
      trail.left.copy(this.newLeft);
      trail.right.copy(this.newRight);
      trail.point.copy(this.at);
      trail.alpha = alpha;
    });
  }

  /** The two sides of a mark at the current point, square to the direction of travel. */
  private edges(direction: Vector3, left: Vector3, right: Vector3): void {
    const length = Math.hypot(direction.x, direction.z) || 1;
    const x = (direction.z / length) * HALF_TIRE;
    const z = (-direction.x / length) * HALF_TIRE;
    left.set(this.at.x + x, this.at.y, this.at.z + z);
    right.set(this.at.x - x, this.at.y, this.at.z - z);
  }

  private addPiece(trail: Trail, alpha: number): void {
    const v = this.next * 4;
    // Wound to face up: left before right, old before new.
    [trail.right, this.newRight, trail.left, this.newLeft].forEach((p, k) => {
      this.positions.setXYZ(v + k, p.x, p.y, p.z);
      this.colors.array.set([RUBBER, RUBBER, RUBBER, k % 2 ? alpha : trail.alpha], (v + k) * 4);
    });
    this.positions.addUpdateRange(v * 3, 12);
    this.positions.needsUpdate = true;

    this.next = (this.next + 1) % MAX;
    this.used = Math.min(MAX, this.used + 1);
    if (this.used === MAX) {
      for (let n = 0; n < FADING; n++) {
        const old = ((this.next + n) % MAX) * 4;
        for (let k = 0; k < 4; k++) {
          const a = (old + k) * 4 + 3;
          this.colors.array[a] = Math.floor(this.colors.array[a]! * 0.98);
        }
      }
    }
    this.colors.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, this.used * 6);
  }
}
