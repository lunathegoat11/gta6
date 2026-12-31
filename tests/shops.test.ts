import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { Trigger } from '../src/player/player';
import { GARMENTS, Wardrobe } from '../src/player/wardrobe';
import { trafficScene } from './trafficScene';

describe('shops', () => {
  it('can all be walked into, up to the counter, with someone behind it', async () => {
    const { sim, player, command, run } = await trafficScene({ size: 0 });
    for (const p of sim.crowd.all) p.vanish();
    expect(sim.shops.map((s) => s.plan.kind)).toEqual(['guns', 'clothes', 'market', 'club']);
    for (const { plan } of sim.shops) {
      player.placeAt(new Vector3(plan.door.x, 0.2, plan.door.z + 1.6));
      command.z = -1;
      run(1.6);
      expect(player.feet.z, plan.kind).toBeLessThan(plan.door.z - 1);
      // Straight to the counter where one can, around the furniture where not.
      for (let i = 0; i < 60 * 14 && !sim.shopInReach(); i++) {
        const [x, z] = [plan.customer.x - player.feet.x, plan.customer.z - player.feet.z];
        const stuck = player.actual.length() < 0.4 && i % 80 > 40;
        const far = Math.hypot(x, z) || 1;
        command.x = stuck ? -z / far : x / far;
        command.z = stuck ? x / far : z / far;
        run(1 / 60);
      }
      command.x = command.z = 0;
      expect(sim.shopInReach()?.plan.kind, plan.kind).toBe(plan.kind);
    }
  }, 40000);

  it('hand over the till at gunpoint, once, and call the police', async () => {
    const { sim, player, command, pedals, run } = await trafficScene({ size: 0 });
    const { plan, clerk } = sim.shops.find((s) => s.plan.kind === 'market')!;
    sim.arsenal.buy('pistol');
    player.placeAt(new Vector3(plan.customer.x, 0.2, plan.customer.z));
    run(0.4);
    const before = sim.arsenal.cash;
    const trigger: Trigger = { from: new Vector3(), way: new Vector3(), aim: true, held: false, fresh: false };
    let up = 0;
    let takes = 0;
    for (let i = 0; i < 60 * 6; i++) {
      const at = clerk.body.feet;
      trigger.from.set(player.feet.x - 1, 1.75, player.feet.z);
      trigger.way.set(at.x, 1.4, at.z).sub(trigger.from).normalize();
      sim.tick(command, pedals, trigger);
      up = Math.max(up, clerk.body.yielding);
      if (sim.loot) takes++;
    }
    expect(up).toBeGreaterThan(0.9);
    expect(takes).toBe(1);
    expect(sim.arsenal.cash).toBeGreaterThanOrEqual(before + plan.till[0]);
    expect(sim.police.stars).toBeGreaterThanOrEqual(2);
  });

  it('fill the club when the player comes near, and empty it when a shot is fired', async () => {
    const { sim, player, run } = await trafficScene({ size: 0 });
    const { plan, guests } = sim.shops.find((s) => s.plan.kind === 'club')!;
    player.placeAt(new Vector3(plan.door.x + 34, 0.2, 25));
    run(1);
    expect(guests.filter((g) => g.active).length).toBe(plan.guests.length);
    player.placeAt(new Vector3(plan.door.x, 0.2, plan.door.z - 3));
    run(2);
    const dancing = guests.filter((g) => g.body.stance === 'dance' || g.body.stance === 'house' || g.body.stance === 'hiphop');
    expect(dancing.length).toBeGreaterThan(10);
    for (const g of guests) expect(g.body.feet.y).toBeGreaterThan(-0.1);
    sim.alarm('gunshot', player.feet);
    run(0.5);
    expect(guests.filter((g) => g.state === 'flee').length).toBeGreaterThan(10);
    run(9);
    expect(guests.filter((g) => g.body.feet.z > plan.door.z).length).toBeGreaterThan(5);
  }, 30000);
});

describe('what one wears', () => {
  it('is paid for once and can be changed back', () => {
    const w = new Wardrobe();
    const [fleece, carhartt] = [GARMENTS[0]!, GARMENTS[1]!];
    expect(w.wear(carhartt, 50)).toBeNull();
    expect(w.wear(fleece, 500)).toBe(fleece.price);
    expect(w.look.dyed?.top).toBe(fleece.color);
    expect(w.wear(carhartt, 500)).toBe(carhartt.price);
    expect(w.wear(fleece, 0)).toBe(0);
    expect(w.wearing(fleece)).toBe(true);
    expect(w.look.dyed?.top).toBe(fleece.color);
  });

  it('a vest takes most of a bullet until it is used up', async () => {
    const { player } = await trafficScene({ size: 0 });
    player.armor = 0.3;
    player.hurt(0.2);
    expect(player.health).toBeCloseTo(0.95);
    expect(player.armor).toBeCloseTo(0.15);
    player.hurt(0.4);
    expect(player.armor).toBe(0);
    expect(player.health).toBeCloseTo(0.7);
  });
});
