import { describe, expect, it } from 'vitest';
import { trafficScene } from './trafficScene';

const COAST = { throttle: 0, steer: 0, handbrake: false };

/** The most any car stands still, red lights not counted, and how far the laziest one gets. */
function watch(drivers: Awaited<ReturnType<typeof trafficScene>>['drivers']) {
  const driven = drivers.map(() => 0);
  const seen = { wait: 0, least: () => Math.min(...driven) };
  return { seen, each: () => drivers.forEach((c, i) => {
    seen.wait = Math.max(seen.wait, c.stuckFor);
    driven[i]! += c.velocity.length() / 60;
  }) };
}

describe('traffic in trouble', () => {
  it.each([
    ['in a side street', 10, 32, Math.PI / 2],
    ['in the middle lane of the avenue', 78, 0, 0],
    ['across two lanes of the avenue', 76.7, -0.7, -1.8],
    ['in the middle of a crossing', 78, 33, 0.7],
    ['in a corner of a crossing', 74, -33, 0],
  ])('finds a way around a car left %s', async (_, x, z, heading) => {
    const { drivers, traffic, run } = await trafficScene({ car: [x, z, heading], driving: true });
    const { seen: watched, each } = watch(drivers);
    let worst = 0;
    run(100, () => {
      each();
      for (const c of traffic.crashes) worst = Math.max(worst, c.strength);
    });
    expect(worst).toBeLessThan(3.5); // squeezing past may cost some paint
    expect(watched.wait).toBeLessThan(36); // three lanes squeezing into one takes a while
    // Slow is fine with lanes blocked. A jam that never clears is not.
    expect(watched.least()).toBeGreaterThan(40);
  }, 30000);

  const ram = async (speed: number) => {
    const scene = await trafficScene({ car: [78, 125, Math.PI], driving: true });
    const { drivers, car, run } = scene;
    car.driver = COAST;
    run(1);
    const target = drivers.find((c) => c.track.avenue && c.position.x > 70)!;
    // From the right, timed to meet in the middle.
    const lead = (target.speed * 9) / speed;
    car.placeAt(target.position.x + 9, 0.75, target.position.z + target.forward.z * lead * 0.6, -Math.PI / 2);
    car.body.setLinvel({ x: -speed, y: 0, z: 0 }, true);
    let impact = 0;
    let shoved = 0;
    run(3, () => {
      for (const hit of car.impacts) impact = Math.max(impact, hit.strength);
      shoved = Math.max(shoved, target.hit);
    });
    return { ...scene, target, impact, shoved };
  };

  it('gets hit harder by a faster car, and both feel it', async () => {
    const slow = await ram(14);
    const fast = await ram(38);
    expect(slow.impact).toBeGreaterThan(4);
    expect(fast.impact).toBeGreaterThan(slow.impact * 1.5);
    expect(fast.shoved).toBeGreaterThan(slow.shoved * 1.5);
    expect(slow.target.health).toBeGreaterThan(0.8);
    expect(fast.target.health).toBeLessThan(0.6);
  }, 20000);

  it('drives on after a knock but not after a wreck, until the street is reset', async () => {
    const slow = await ram(14);
    slow.run(6);
    expect(slow.target.state).toBe('driving');
    const fast = await ram(38);
    fast.run(12);
    expect(fast.target.state).toBe('wrecked');
    fast.traffic.reset();
    expect(fast.target.state).toBe('driving');
    expect(fast.target.health).toBe(1);
    const others = fast.drivers.filter((c) => c !== fast.target);
    for (const c of others) expect(c.position.distanceTo(fast.target.position)).toBeGreaterThan(5);
  }, 20000);
});
