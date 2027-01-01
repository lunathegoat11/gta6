import { describe, expect, it } from 'vitest';
import type { Track } from '../src/traffic/roads';
import { roadHeight } from '../src/world/places';
import { trafficScene } from './trafficScene';

describe('ordinary traffic', () => {
  it('drives for three minutes without a crash, a red light run or a jam', async () => {
    const { traffic, drivers, seen, run } = await trafficScene();
    expect(drivers.length).toBe(24);
    const before = drivers.map((c) => c.track);
    const lit = traffic.signals.map(() => ['', '']);
    const redFor = traffic.signals.map(() => [0, 0]);
    const driven = drivers.map(() => 0);
    const turns = new Set<Track>();
    let changes = 0;
    let ranRed = 0;
    let longestWait = 0;
    let furthestOut = 0;
    run(180, () => {
      traffic.signals.forEach((s, i) => [true, false].forEach((avenue, road) => {
        lit[i]![road] = s.light(avenue);
        redFor[i]![road] = lit[i]![road] === 'red' ? redFor[i]![road]! + 1 : 0;
      }));
      drivers.forEach((c, i) => {
        driven[i]! += c.velocity.length() / 60;
        longestWait = Math.max(longestWait, c.stuckFor);
        const old = before[i]!;
        if (c.track !== old) {
          if (c.track === old.left || c.track === old.right) changes++;
          else if (old.signal && redFor[traffic.signals.indexOf(old.signal)]![old.avenue ? 0 : 1]! > 30) ranRed++;
          if (c.track.kind === 'turn') turns.add(c.track);
          before[i] = c.track;
        }
        furthestOut = Math.max(furthestOut, Math.abs(c.position.y - roadHeight(c.position.x, c.position.z)), -86 - c.position.x, c.position.x - 556, Math.abs(c.position.z) - 104);
      });
    });
    expect(seen.crashes).toBe(0);
    expect(ranRed).toBe(0);
    expect(changes).toBeGreaterThan(5);
    expect(turns.size).toBeGreaterThan(10);
    expect(longestWait).toBeLessThan(8);
    expect(Math.min(...driven)).toBeGreaterThan(500);
    expect(furthestOut).toBeLessThan(0.2);
  }, 40000);

  it('plays out the same way every time', async () => {
    const places = async () => {
      const { drivers, run } = await trafficScene();
      run(10);
      return drivers.map((c) => [c.position.x, c.position.z]);
    };
    expect(await places()).toEqual(await places());
  });
});

describe('people in the road', () => {
  it('stops for someone standing in a lane', async () => {
    const { drivers, player, seen, run } = await trafficScene({ feet: [20, 0.1, 32] });
    let closest = Infinity;
    run(30, () => {
      for (const c of drivers) closest = Math.min(closest, c.position.distanceTo(player.feet));
    });
    expect(seen.struck).toBe(0);
    expect(closest).toBeLessThan(8); // someone did pull up in front of them
    expect(player.health).toBe(1);
  }, 20000);

  it('cannot stop for someone who steps out right in front, and hurts them', async () => {
    const { drivers, player, seen, run } = await trafficScene();
    run(3);
    const fast = drivers.filter((c) => c.velocity.length() > 7).sort((a, b) => b.speed - a.speed)[0]!;
    const speed = fast.velocity.length();
    player.placeAt(fast.position.clone().addScaledVector(fast.forward, 5).setY(0.05));
    run(0.7);
    expect(seen.struck).toBe(1);
    expect(['down', 'out']).toContain(player.posture);
    expect(player.health).toBeLessThan(1 - 0.0015 * speed * speed * 0.3);
    run(8);
    expect(player.feet.y).toBeGreaterThan(-0.3);
    expect(player.feet.y).toBeLessThan(2);
    expect(Number.isFinite(player.feet.x)).toBe(true);
  }, 20000);

  it('is not pushed around by a car creeping up behind', async () => {
    const { drivers, player, seen, run } = await trafficScene();
    run(2);
    const c = drivers[0]!;
    player.placeAt(c.position.clone().addScaledVector(c.forward, 4).setY(0.05));
    c.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    c.speed = 0;
    const from = player.feet.clone();
    run(5);
    expect(seen.struck).toBe(0);
    expect(player.feet.distanceTo(from)).toBeLessThan(0.3);
  }, 20000);
});
