import { MathUtils, Vector3, type BufferAttribute, type BufferGeometry } from 'three';

const DEEPEST = 0.62; // metres any point can move in total, so wheels and cabin stay clear

/** Remembers how a car's bodywork looked when new, and pushes points in where it gets hit. */
export class Dents {
  private fresh: { shape: Float32Array; paint: Float32Array | null }[];
  private rough: boolean[];
  private p = new Vector3();
  private home = new Vector3();

  constructor(private parts: BufferGeometry[]) {
    this.rough = parts.map(() => false);
    this.fresh = parts.map((g) => ({
      shape: Float32Array.from(g.getAttribute('position').array),
      paint: g.hasAttribute('color') ? Float32Array.from(g.getAttribute('color').array) : null,
    }));
  }

  /** point and direction are in the car's own frame; direction is the way the metal gets pushed. */
  hit(point: Vector3, direction: Vector3, strength: number, spread: number): void {
    // A tap leaves a mark, a wreck folds the front.
    const depth = Math.min(DEEPEST, 0.012 * strength + 0.0021 * strength * strength);
    const radius = 0.26 + Math.min(20, strength) * 0.047;
    this.parts.forEach((g, part) => {
      const position = g.getAttribute('position') as BufferAttribute;
      const color = g.hasAttribute('color') ? (g.getAttribute('color') as BufferAttribute) : null;
      const { shape, paint } = this.fresh[part]!;
      for (let i = 0; i < position.count; i++) {
        this.home.fromArray(shape, i * 3);
        const near = Math.max(0, this.home.distanceTo(point) - spread) / radius;
        if (near >= 1) continue;
        const uneven = buckle(this.home);
        this.p.fromBufferAttribute(position, i).addScaledVector(direction, depth * uneven * (1 - near * near));
        this.rough[part] = true;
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

  /** Works out how light falls on what was bent. Once a frame is enough, however many hits there were. */
  smooth(): void {
    this.parts.forEach((g, i) => {
      if (this.rough[i]) g.computeVertexNormals();
      this.rough[i] = false;
    });
  }
}

/**
 * How far a place gives compared with its surroundings, from about 0.6 to 1.4. Metal folds in waves a hand or
 * two wide; since it depends only on the place, paint, lamps and bumpers that touch move together.
 */
function buckle({ x, y, z }: Vector3): number {
  return 1 + 0.2 * Math.sin(x * 11 + z * 7 + 1.3) + 0.13 * Math.sin(z * 19 - y * 13 + x * 5) + 0.07 * Math.sin(y * 31 + x * 27);
}
