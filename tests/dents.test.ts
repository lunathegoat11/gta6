import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Garage } from '../src/vehicle/carBody';
import { bodyworkFor } from '../src/vehicle/bodywork';
import { Ride, SIZES, type CarKind } from '../src/vehicle/ride';

const KINDS: CarKind[] = ['coupe', 'sedan', 'cab', 'police', 'suv', 'sport', 'van'];

describe('bodywork', () => {
  it.each(KINDS)('of a %s fits the car the physics knows', (kind) => {
    const { paint, trim } = bodyworkFor(kind);
    const { length, width, height } = SIZES[kind];
    paint.computeBoundingBox();
    const { min, max } = paint.boundingBox!;
    expect(max.z - min.z).toBeGreaterThan(length - 0.15);
    expect(max.z - min.z).toBeLessThan(length + 0.15);
    expect(max.x).toBeGreaterThan(width / 2 - 0.1);
    expect(max.x).toBeLessThan(width / 2 + 0.25); // mirrors
    expect(max.y).toBeGreaterThan(height - 0.15);
    expect(max.y).toBeLessThan(height + 0.1);
    expect(min.y).toBeGreaterThan(0.1);
    for (const g of [paint, trim]) for (const v of g.getAttribute('position').array) expect(Number.isFinite(v)).toBe(true);
  });

  /** How far any corner of the bodywork has moved, and where it was: panels that are gone don't count. */
  const moved = (garage: Garage, r: Ride, where: (x: number, y: number, z: number) => boolean = () => true) => {
    const body = garage.bodyOf(r);
    body.update();
    const { paint } = body as unknown as { paint: { geometry: { index: unknown; getAttribute(n: string): { array: ArrayLike<number> } } } };
    const fresh = bodyworkFor(r.kind).paint;
    const index = fresh.getIndex()!.array;
    const [home, now] = [fresh.getAttribute('position').array, paint.geometry.getAttribute('position').array];
    if (paint.geometry.index) return 0;
    let most = 0;
    for (let k = 0; k < index.length; k++) {
      const [x, y, z] = [0, 1, 2].map((n) => home[index[k]! * 3 + n]!) as [number, number, number];
      const [a, b, c] = [0, 1, 2].map((n) => now[k * 3 + n]!) as [number, number, number];
      expect(Number.isFinite(a + b + c)).toBe(true);
      if ((a === 0 && b === 0.5 && c === 0) || !where(x, y, z)) continue;
      most = Math.max(most, Math.hypot(a - x, b - y, c - z));
    }
    return most;
  };

  it('dents only the car that was hit, deeper for harder hits, and comes out again', () => {
    const garage = new Garage(null);
    const [a, b] = [new Ride('sedan', 0x335577), new Ride('sedan', 0x335577)];
    const hit = (strength: number) => garage.bodyOf(a).crumple(new Vector3(0.9, 0.6, 0), new Vector3(-1, 0, 0), strength, 0.3);
    hit(5);
    const light = moved(garage, a);
    expect(light).toBeGreaterThan(0.03);
    hit(10);
    expect(moved(garage, a)).toBeGreaterThan(light * 2);
    expect(moved(garage, b)).toBe(0);
    a.renew();
    garage.bodyOf(a).update();
    expect(moved(garage, a)).toBe(0);
  });

  it.each(KINDS)('of a %s crumples at the nose and keeps the cabin whole', (kind) => {
    const garage = new Garage(null);
    const ride = new Ride(kind, 0x335577);
    const { length, height } = SIZES[kind];
    garage.bodyOf(ride).crumple(new Vector3(0, 0.6, length / 2), new Vector3(0, 0, -1), 15, 0.9);
    expect(moved(garage, ride, (_x, y, z) => y < 0.8 && z > length / 2 - 0.3)).toBeGreaterThan(0.25);
    expect(moved(garage, ride, (_x, y, z) => y > height - 0.15 && z < 0)).toBeLessThan(0.06);
    expect(moved(garage, ride, (_x, _y, z) => z < -1)).toBeLessThan(0.06);
  });

  it('takes the same crash the same way, in one blow or in several', () => {
    const garage = new Garage(null);
    const [one, two] = [new Ride('coupe', 1), new Ride('coupe', 1)];
    const at = () => [new Vector3(0, 0.6, 2.36), new Vector3(0, 0, -1)] as const;
    garage.bodyOf(one).crumple(...at(), 10, 0.9);
    garage.bodyOf(two).crumple(...at(), 6, 0.9);
    garage.bodyOf(two).crumple(...at(), 4, 0.9, 6);
    const nose = (_x: number, y: number, z: number) => y < 0.8 && z > 2;
    expect(moved(garage, two, nose)).toBeGreaterThan(moved(garage, one, nose) * 0.75);
    expect(moved(garage, two, nose)).toBeLessThan(moved(garage, one, nose) * 1.25);
  });

  it('loses its bumper in a hard crash, and not in a light one', () => {
    const garage = new Garage(null);
    const ride = new Ride('sedan', 0x335577);
    const fallen = () => {
      let n = 0;
      garage.fallen(() => n++);
      return n;
    };
    garage.bodyOf(ride).crumple(new Vector3(0, 0.6, 2.42), new Vector3(0, 0, -1), 4, 0.9);
    expect(fallen()).toBe(0);
    garage.bodyOf(ride).crumple(new Vector3(0, 0.6, 2.42), new Vector3(0, 0, -1), 15, 0.9);
    expect(fallen()).toBe(1);
  });
});
