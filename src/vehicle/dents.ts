import { MathUtils, Vector3, type BufferAttribute, type BufferGeometry } from 'three';

const DEEPEST = 0.5; // metres any point can move in total, so wheels and cabin stay clear

/** Remembers how a car's bodywork looked when new, and pushes points in where it gets hit. */
export class Dents {
  private fresh: { shape: Float32Array; paint: Float32Array | null }[];
  private p = new Vector3();
  private home = new Vector3();

  constructor(private parts: BufferGeometry[]) {
    this.fresh = parts.map((g) => ({
      shape: Float32Array.from(g.getAttribute('position').array),
      paint: g.hasAttribute('color') ? Float32Array.from(g.getAttribute('color').array) : null,
    }));
  }

  /** point and direction are in the car's own frame; direction is the way the metal gets pushed. */
  hit(point: Vector3, direction: Vector3, strength: number, spread: number): void {
    const depth = Math.min(DEEPEST, strength * 0.021);
    const radius = 0.4 + strength * 0.028;
    this.parts.forEach((g, part) => {
      const position = g.getAttribute('position') as BufferAttribute;
      const color = g.hasAttribute('color') ? (g.getAttribute('color') as BufferAttribute) : null;
      const { shape, paint } = this.fresh[part]!;
      for (let i = 0; i < position.count; i++) {
        this.home.fromArray(shape, i * 3);
        const near = Math.max(0, this.home.distanceTo(point) - spread) / radius;
        if (near >= 1) continue;
        // Uneven, but the same for points that share a corner, so no gaps open up.
        const uneven = 0.65 + 0.7 * scramble(this.home);
        this.p.fromBufferAttribute(position, i).addScaledVector(direction, depth * uneven * (1 - near * near));
        const moved = this.p.sub(this.home).clampLength(0, DEEPEST).length();
        position.setXYZ(i, this.home.x + this.p.x, this.home.y + this.p.y, this.home.z + this.p.z);
        if (!color || !paint) continue;
        const scuff = 1 - 0.5 * MathUtils.smoothstep(moved, 0.05, 0.35) * uneven;
        color.setXYZ(i, paint[i * 3]! * scuff, paint[i * 3 + 1]! * scuff, paint[i * 3 + 2]! * scuff);
      }
      position.needsUpdate = true;
      if (color) color.needsUpdate = true;
    });
  }

  repair(): void {
    this.parts.forEach((g, part) => {
      const { shape, paint } = this.fresh[part]!;
      (g.getAttribute('position') as BufferAttribute).copyArray(shape).needsUpdate = true;
      if (paint) (g.getAttribute('color') as BufferAttribute).copyArray(paint).needsUpdate = true;
    });
  }
}

/** A repeatable number from 0 to 1 for a place on the car. */
function scramble(p: Vector3): number {
  const n = Math.sin(Math.round(p.x * 50) * 12.99 + Math.round(p.y * 50) * 78.23 + Math.round(p.z * 50) * 37.72) * 43758.55;
  return n - Math.floor(n);
}
