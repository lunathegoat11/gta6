import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CarBody, Garage } from '../src/vehicle/carBody';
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

  it('dents only the car that was hit, deeper for harder hits, and comes out again', () => {
    const garage = new Garage(null);
    const [a, b] = [new Ride('sedan', 0x335577), new Ride('sedan', 0x335577)];
    const shape = (r: Ride) => (garage.bodyOf(r) as unknown as { paint: { geometry: { getAttribute(n: string): { array: ArrayLike<number> } } } })
      .paint.geometry.getAttribute('position').array;
    const deepest = (r: Ride) => {
      const fresh = bodyworkFor('sedan').paint.getAttribute('position').array;
      return Array.from(shape(r)).reduce((most, v, i) => Math.max(most, Math.abs(v - fresh[i]!)), 0);
    };
    const hit = (strength: number) => garage.bodyOf(a).crumple(new Vector3(0.9, 0.6, 0), new Vector3(-1, 0, 0), strength, 0.3);
    hit(5);
    const light = deepest(a);
    expect(light).toBeGreaterThan(0.05);
    hit(14);
    expect(deepest(a)).toBeGreaterThan(light * 2);
    expect(deepest(b)).toBe(0);
    a.renew();
    (garage.bodyOf(a) as CarBody).update();
    expect(deepest(a)).toBe(0);
  });
});
