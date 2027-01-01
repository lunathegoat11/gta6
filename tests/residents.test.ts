import { Vector3, type Camera } from 'three';
import { describe, expect, it } from 'vitest';
import { buildSquare, shapesOf } from '../src/nav/navmesh';
import { Residents } from '../src/people/residents';
import { layOutBlock } from '../src/world/block';
import { overWater } from '../src/world/places';
import { trafficScene } from './trafficScene';

const plan = layOutBlock(1987);
const shapes = shapesOf(plan);
/** Looks at nothing, from far away. */
const nobody = { position: new Vector3(0, 900, 0), getWorldDirection: (v: Vector3) => v.set(0, 1, 0) } as unknown as Camera;

describe('the people of the city', () => {
  it('live everywhere, on solid ground, and are the same every time', () => {
    const [a, b] = [new Residents(), new Residents()];
    expect(a.all.map((r) => r.at.toArray())).toEqual(b.all.map((r) => r.at.toArray()));
    for (const r of a.all) expect(overWater(r.at.x, r.at.z)).toBe(false);
    for (const [x, z] of [[0, 25], [-150, -90], [150, 160], [265, 0], [293, 99], [435, -50], [490, -47], [564, 60]] as const) {
      expect(a.all.filter((r) => Math.hypot(r.at.x - x, r.at.z - z) < 50).length, `${x}, ${z}`).toBeGreaterThan(2);
    }
  });

  it('are there when the player arrives, in Brooklyn too, and remember where they were', async () => {
    const { sim, player, run } = await trafficScene({ size: 0 });
    const { crowd } = sim;
    const { nav } = sim;
    const visit = (x: number, z: number) => {
      player.placeAt(new Vector3(x, 0.3, z));
      for (;;) {
        const m = nav.missing(x, z, (at) => Math.hypot((at.tx + 0.5) * 51.2 - 212 - x, (at.tz + 0.5) * 51.2 - 212 - z) > 130);
        if (!m) break;
        nav.add(m, buildSquare(shapes, m));
      }
      crowd.tidy(nobody, player.feet, 1);
    };
    const near = () => crowd.all.filter((p) => p.active && p.body.feet.distanceTo(player.feet) < 95);
    visit(490, 27);
    expect(near().length).toBeGreaterThan(12);
    run(4);
    for (const p of near()) expect(p.body.feet.y).toBeGreaterThan(-0.1);
    const known = near().map((p) => `${p.face}`).sort();
    visit(-60, 25);
    expect(near().length).toBeGreaterThan(12);
    visit(490, 27);
    const again = near().map((p) => `${p.face}`);
    expect(again.filter((f) => known.includes(f)).length).toBeGreaterThan(known.length * 0.7);
  }, 60000);
});
