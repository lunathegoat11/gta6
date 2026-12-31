import { Quaternion, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { fly } from '../src/weapons/bullet';
import { trafficScene } from './trafficScene';

const NORTH = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI);

it('no car goes through a wall, however fast', async () => {
  for (const speed of [30, 45, 60, 80]) for (const [x, z] of [[-17, 30], [41.5, 30], [19.6, 30], [1.5, 31.3]]) {
    const { sim, car, run } = await trafficScene({ size: 0, driving: true });
    for (const p of sim.crowd.all) p.vanish();
    car.setPose(new Vector3(x!, 0.9, z!), NORTH, new Vector3(0, 0, -speed));
    let deepest = Infinity;
    run(1.2, () => { deepest = Math.min(deepest, car.position.z); });
    expect(deepest, `${speed} m/s at ${x}`).toBeGreaterThan(14); // never past the shop rooms, which end at 14.5
  }
}, 60000);

it('officers get to the player wherever they are: in shops, behind parked cars, in the yard', async () => {
  for (const [x, z] of [[41.5, 17.8], [-33.7, 14], [1.5, 18], [0, 25], [-60, -25], [0, 2], [76, 0]]) {
    const { sim, player, run } = await trafficScene({ size: 0, feet: [x!, 0.3, z!] });
    const { police } = sim;
    run(0.4);
    for (let i = 0; i < 2; i++) police.report('other', player.feet);
    let nearest = Infinity;
    let at = -1;
    let t = 0;
    run(75, () => {
      t += 1 / 60;
      player.health = 1;
      police.wanted.stars = 2;
      for (const o of police.officers) if (o.active) nearest = Math.min(nearest, o.body.feet.distanceTo(player.feet));
      if (nearest < 1.6 && at < 0) at = t;
      police.cuffs = 0;
    });
    expect(at, `at ${x}, ${z}: ${nearest.toFixed(1)} m away`).toBeGreaterThan(0);
    expect(at).toBeLessThan(60);
  }
}, 200000);

it('a bullet stops at glass and at thin things', async () => {
  const { world } = await trafficScene({ size: 0 });
  const hit = fly(world, new Vector3(38, 1.5, 28), new Vector3(0, 0, -1), 60, []);
  expect(hit.far).toBeLessThan(5);
});
