import { Quaternion, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { ROAD, buildCityMesh, type CityMesh } from '../src/nav/navmesh';
import { RADIUS } from '../src/player/player';
import { layOutBlock } from '../src/world/block';
import { nearestRing } from '../src/people/rings';
import { trafficScene } from './trafficScene';

const plan = layOutBlock(1987);
/** A step over the curb to let someone pass is all right. */
const onSidewalk = (at: Vector3) => {
  const r = nearestRing(at.x, at.z);
  return Math.abs(at.x - r.x) < r.w + 0.5 && Math.abs(at.z - r.z) < r.d + 0.5;
};
const flat = (a: Vector3, b: Vector3) => Math.hypot(a.x - b.x, a.z - b.z);

describe('the navmesh', () => {
  let city: CityMesh;
  beforeAll(async () => { city = await buildCityMesh(plan); });
  const at = (x: number, z: number, y = 0.2) => {
    const r = city.query.findNearestPoly({ x, y, z }, { halfExtents: { x: 0.3, y: 0.5, z: 0.3 } });
    return r.success && r.nearestRef ? city.navMesh.getPolyArea(r.nearestRef).area : null;
  };

  it('knows sidewalk from road, and leaves out what is built', () => {
    expect(at(10, 25)).not.toBe(ROAD);
    expect(at(0, 2)).not.toBe(ROAD); // the yard
    expect(at(0, 33, 0)).toBe(ROAD);
    expect(at(78, 5, 0)).toBe(ROAD);
    expect(at(30, 10)).toBeNull(); // inside a building
    const counter = plan.shops[0]!;
    expect(at(counter.x, counter.customer.z - 0.95)).toBeNull();
  });

  it('leads through the doors of every shop, to both sides of the counter', () => {
    for (const s of plan.shops) for (const to of [s.customer, s.clerk]) {
      const { success, path } = city.query.computePath({ x: 60, y: 0.2, z: 25 }, { x: to.x, y: 0.2, z: to.z });
      expect(success).toBe(true);
      const end = path[path.length - 1]!;
      expect(Math.hypot(end.x - to.x, end.z - to.z), s.kind).toBeLessThan(0.5);
      // In by the door.
      const crossing = path.findIndex((p) => p.z < s.door.z - 0.5);
      const [a, b] = [path[crossing - 1]!, path[crossing]!];
      const t = (a.z - s.door.z) / (a.z - b.z);
      expect(Math.abs(a.x + (b.x - a.x) * t - s.door.x), s.kind).toBeLessThan(1);
    }
  });
});

describe('pedestrians', () => {
  it('keep to the sidewalk and out of each other\'s way, and get around', async () => {
    const { sim, run, seen } = await trafficScene();
    const people = sim.crowd.all;
    let off = 0;
    let all = 0;
    let closest = Infinity;
    let held = 0;
    const walked = people.map(() => 0);
    const before = people.map((p) => p.body.feet.clone());
    run(120, () => people.forEach((p, i) => {
      if (!p.active) return;
      all++;
      if (!onSidewalk(p.body.feet)) off++;
      if (p.state === 'walk' && p.nav.stuck > 0.7) held++;
      walked[i]! += flat(p.body.feet, before[i]!);
      before[i]!.copy(p.body.feet);
      for (let j = 0; j < i; j++) if (people[j]!.active) closest = Math.min(closest, flat(p.body.feet, people[j]!.body.feet));
    }));
    expect(off / all).toBeLessThan(0.002);
    expect(held / all).toBeLessThan(0.02);
    expect(closest).toBeGreaterThan(RADIUS * 1.6);
    // Some are out for a walk, some have stopped to talk or to wait.
    const going = people.filter((p, i) => p.active && !sim.crowd.errands[i]!.stay).length;
    expect(walked.filter((d) => d > 90).length).toBeGreaterThan(going * 0.7);
    expect(seen.crashes).toBe(0);
  }, 90000);

  it('pass each other on a narrow line without touching', async () => {
    const { sim, run } = await trafficScene({ size: 0 });
    for (const p of sim.everyone) p.vanish();
    sim.shops.length = 0;
    const [a, b] = [sim.crowd.all[0]!, sim.crowd.all[1]!];
    a.appear(24, new Vector3(-6, 0.2, 25));
    b.appear(25, new Vector3(6, 0.2, 25));
    Object.assign(sim.crowd.errands[0]!, { way: 1, lane: 25, pause: 0, goal: null });
    Object.assign(sim.crowd.errands[1]!, { way: -1, lane: 25, pause: 0, goal: null });
    let closest = Infinity;
    run(9, () => {
      for (const e of sim.crowd.errands) e.pause = 0;
      closest = Math.min(closest, flat(a.body.feet, b.body.feet));
    });
    expect(closest).toBeGreaterThan(RADIUS * 2);
    expect(a.body.feet.x).toBeGreaterThan(3);
    expect(b.body.feet.x).toBeLessThan(-3);
  });

  it('run from gunfire, away from it and not past it', async () => {
    const { sim, player, run } = await trafficScene({ size: 0, feet: [-20, 0.2, 25] });
    for (const p of sim.crowd.all) p.vanish();
    run(0.3);
    const starts = [[-14, 24.6], [-27, 25.3], [-12, 25.6], [-20, 21], [-30, 24.4]] as const;
    const people = starts.map(([x, z], i) => {
      const p = sim.crowd.all[i]!;
      p.appear(10 + i * 7, new Vector3(x, 0.2, Math.max(24.3, z)));
      return p;
    });
    run(0.3);
    const from = people.map((p) => flat(p.body.feet, player.feet));
    const nearest = from.slice();
    sim.alarm('gunshot', player.feet.clone());
    run(4, () => people.forEach((p, i) => { nearest[i] = Math.min(nearest[i]!, flat(p.body.feet, player.feet)); }));
    people.forEach((p, i) => {
      expect(flat(p.body.feet, player.feet), `person ${i}`).toBeGreaterThan(from[i]! + 8);
      expect(nearest[i]!, `person ${i}`).toBeGreaterThan(from[i]! - 1.2);
    });
  });

  it('find the way out of a dead end when the danger stands at its mouth', async () => {
    const { sim, run } = await trafficScene({ size: 0, feet: [44, 0.2, 26] });
    for (const p of sim.crowd.all) p.vanish();
    const { plan: shop, clerk } = sim.shops[1]!;
    sim.alarm('gunshot', new Vector3(shop.x - 2, 0.2, shop.inside.back + 3));
    run(9);
    expect(clerk.body.feet.z).toBeGreaterThan(shop.door.z);
  });

  it('get out of the way of a car that comes down the sidewalk', async () => {
    let hit = 0;
    let tried = 0;
    for (const speed of [14, 20, 26]) for (const lane of [24.6, 25.2, 25.6]) {
      const { sim, car, run, pedals } = await trafficScene({ size: 0, driving: true });
      for (const p of sim.everyone) p.vanish();
      sim.shops.length = 0;
      const p = sim.crowd.all[0]!;
      p.appear(13, new Vector3(-5, 0.2, lane));
      Object.assign(sim.crowd.errands[0]!, { pause: 99, lane });
      run(0.4);
      car.driver = pedals;
      car.setPose(new Vector3(-5 - speed * 2.2, 0.9, 25.2), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2), new Vector3(speed, 0, 0));
      pedals.throttle = 0.4;
      tried++;
      let down = false;
      run(3, () => { down ||= p.state === 'fall'; });
      if (down) hit++;
      else expect(p.state).toBe('flee');
    }
    expect(hit / tried).toBeLessThan(0.35); // the sidewalk is four metres wide; not everyone makes it
  }, 60000);
});
