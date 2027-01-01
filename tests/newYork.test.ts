import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { layOutRoads } from '../src/traffic/roads';
import { createSignals } from '../src/traffic/signals';
import { route } from '../src/police/streets';
import { BRIDGE, RIVER, bridgeHalf, bridgeHeight, overWater } from '../src/world/places';
import { trafficScene } from './trafficScene';

describe('the bridge', () => {
  it('carries the player from Manhattan to Brooklyn on wheels', async () => {
    const { car, pedals, run, sim } = await trafficScene({ car: [112, 35.6, Math.PI / 2], driving: true, size: 0 });
    car.driver = pedals;
    let highest = 0;
    let off = 0;
    run(45, () => {
      if (car.position.x > 515) return Object.assign(pedals, { throttle: 0, handbrake: true });
      const lane = BRIDGE.z + 2.5 + (1.45 * (bridgeHalf(car.position.x + 8) - BRIDGE.narrow)) / (BRIDGE.wide - BRIDGE.narrow);
      // Left is positive, and left of +x is -z.
      const want = Math.PI / 2 + (car.position.z - lane) * 0.06;
      pedals.steer = Math.max(-1, Math.min(1, (want - Math.atan2(car.forward.x, car.forward.z)) * 2));
      pedals.throttle = car.velocity.length() < 17 ? 0.8 : 0;
      highest = Math.max(highest, car.position.y);
      off = Math.max(off, Math.abs(car.position.y - 0.7 - bridgeHeight(car.position.x)));
    });
    expect(car.position.x).toBeGreaterThan(500);
    expect(highest).toBeGreaterThan(BRIDGE.height);
    expect(off).toBeLessThan(0.6);
    expect(sim.player.health).toBe(1);
  }, 40000);

  it('is crossed by traffic both ways, over the highway and not through it', async () => {
    const { traffic, seen, run } = await trafficScene();
    const over = new Set<number>();
    const fast = traffic.cars.filter((c) => c.highway);
    let slowest = Infinity;
    run(90, () => traffic.cars.forEach((c, i) => {
      if (!c.highway && c.position.x > RIVER.west) over.add(i);
    }));
    for (const c of fast) slowest = Math.min(slowest, c.velocity.length());
    expect(fast.length).toBeGreaterThan(8);
    expect(over.size).toBeGreaterThan(1);
    expect(seen.crashes).toBe(0);
    expect(slowest).toBeGreaterThan(3);
  }, 60000);
});

describe('the river', () => {
  it('is no place to walk or drive', async () => {
    const { sim, player, car, run } = await trafficScene({ size: 0 });
    player.placeAt(new Vector3(300, 0.1, -40));
    run(0.1);
    expect(sim.drowned).toBe(true);
    expect(player.health).toBe(0);
    car.placeAt(330, 1, 0, 0);
    run(1);
    expect(overWater(car.position.x, car.position.z)).toBe(false);
    run(12);
    expect(player.health).toBe(1);
    expect(sim.drowned).toBe(false);
  }, 20000);
});

describe('the way there', () => {
  it('is known to the police', () => {
    const way = route({ x: 0, z: 33 }, { x: 540, z: 120 });
    expect(way.at(-1)!.x).toBeGreaterThan(530);
    expect(way.length).toBeGreaterThan(2);
  });

  it('keeps highway lanes apart from the city', () => {
    const { highway, loops } = layOutRoads(createSignals());
    expect(highway.length).toBe(6);
    for (const t of [...highway, ...loops]) for (const e of t.exits) expect([...highway, ...loops]).toContain(e);
  });
});
