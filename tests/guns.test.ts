import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { PLAYER_LOOK } from '../src/people/looks';
import { Figure } from '../src/player/figure';
import type { Trigger } from '../src/player/player';
import { BONES } from '../src/player/skeleton';
import { Arsenal, GUNS, SPECS, type Gun } from '../src/weapons/arsenal';
import { trafficScene } from './trafficScene';

describe('arsenal', () => {
  it('starts with nothing and only sells what one can pay for', () => {
    const a = new Arsenal();
    expect(a.owned).toHaveLength(0);
    a.hold('rifle');
    expect(a.held).toBeNull();
    expect(a.buy('rifle')).toBe('poor');
    expect(a.buy('pistol')).toBe('gun');
    expect(a.held).toBe('pistol');
    expect(a.cash).toBe(800 - SPECS.pistol.price);
    expect(a.ammo('pistol')).toBe(34);
    expect(a.buy('pistol')).toBe('ammo');
    a.cash = 1e6;
    let last = '';
    for (let i = 0; i < 50; i++) last = a.buy('pistol');
    expect(last).toBe('full');
    expect(a.ammo('pistol')).toBe(SPECS.pistol.most);
  });

  it('fires at each gun\'s own pace, empties, and loads again', () => {
    for (const gun of GUNS) {
      const a = new Arsenal();
      a.cash = 1e6;
      a.buy(gun);
      const { magazine, haste, auto, reload } = SPECS[gun];
      let shots = 0;
      let ticks = 0;
      while (a.rounds!.loaded > 0 && ticks < 3000) {
        a.tick();
        ticks++;
        if (a.fire(true) === true) shots++;
      }
      expect(shots).toBe(magazine);
      expect(ticks / 60).toBeGreaterThan(haste * (magazine - 1) * 0.95);
      for (let i = 0; i < 60; i++) a.tick();
      expect(a.fire(true)).toBe('click');
      for (let i = 0; i < reload * 60 + 2; i++) a.tick();
      expect(a.rounds).toEqual({ loaded: magazine, spare: 0 });
      // Holding on only keeps the automatic ones going.
      expect(a.fire(false)).toBe(auto);
    }
  });
});

const SPOT = new Vector3(-20, 0.2, 25);
async function range(gun: Gun, away: number, face = 3) {
  const scene = await trafficScene({ size: 0, feet: [SPOT.x, SPOT.y, SPOT.z] });
  const { sim, player } = scene;
  for (const p of sim.crowd.all) p.vanish();
  const target = sim.crowd.all[0]!;
  target.appear(face, SPOT.clone().setX(SPOT.x + away));
  Object.assign(sim.crowd.errands[0]!, { pause: 99, lane: SPOT.z });
  sim.arsenal.cash = 1e6;
  sim.arsenal.buy(gun);
  player.heading = Math.PI / 2;
  const trigger: Trigger = { from: new Vector3(), way: new Vector3(), aim: true, held: false, fresh: false };
  /** Looks from behind the shoulder at a height on the target. */
  const point = (height = 1.2) => {
    trigger.from.set(player.feet.x - 2, player.feet.y + 1.6, player.feet.z + 0.6);
    trigger.way.set(target.body.feet.x, target.body.feet.y + height, target.body.feet.z).sub(trigger.from).normalize();
  };
  const run = (seconds: number, each?: () => void) => {
    for (let i = 0; i < seconds * 60; i++) {
      each?.();
      sim.tick(scene.command, scene.pedals, trigger);
      trigger.fresh = false;
    }
  };
  point();
  run(0.6);
  return { ...scene, target, trigger, point, run };
}

describe('shooting', () => {
  it('hits what the crosshair is on, and not before the gun is up', async () => {
    const { sim, target, trigger, point, run } = await range('pistol', 9);
    expect(sim.onTarget).toBe(true);
    point();
    trigger.fresh = true;
    let shots = 0;
    run(0.3, () => { shots += sim.shots.length; });
    expect(shots).toBe(1);
    expect(target.body.health).toBeLessThan(0.7);
    expect(target.state).toBe('flee');
  });

  it('kills, and quicker with a hit to the head', async () => {
    const head = await range('pistol', 8);
    head.point(1.66);
    head.trigger.fresh = true;
    head.run(3);
    expect(head.target.body.posture).toBe('out');
    const body = await range('shotgun', 3);
    body.trigger.fresh = true;
    body.run(3);
    expect(body.target.body.posture).toBe('out');
  });

  it('stops at walls and brings the police', async () => {
    const { sim, target, trigger, point, run } = await range('rifle', 9);
    target.appear(3, new Vector3(-20, 0.2, 2)); // behind the building
    run(0.05);
    point();
    trigger.held = true;
    let hit = 0;
    let shots = 0;
    run(1, () => { for (const s of sim.shots) { shots++; if (s.hit === 'person') hit++; } });
    expect(shots).toBeGreaterThan(5);
    expect(hit).toBe(0);
    expect(target.body.health).toBe(1);
    sim.crowd.all[1]!.appear(24, new Vector3(-5, 0.2, 25));
    run(9);
    trigger.held = true;
    sim.arsenal.reload();
    run(4);
    expect(sim.police.stars).toBeGreaterThan(0);
  });

  it('lets one fight back against officers, who then stop asking nicely', async () => {
    const { sim, player, run } = await range('rifle', 30);
    sim.police.report('assault', player.feet);
    const o = sim.police.officers[0]!;
    o.appear(sim.traffic.patrols[0]!, new Vector3(SPOT.x + 10, 0.2, SPOT.z));
    const trigger: Trigger = { from: new Vector3(), way: new Vector3(), aim: true, held: false, fresh: false };
    for (let i = 0; i < 240 && o.body.posture !== 'out'; i++) {
      trigger.from.set(player.feet.x - 2, 1.75, player.feet.z);
      trigger.way.set(o.body.feet.x, o.body.feet.y + 1.2, o.body.feet.z).sub(trigger.from).normalize();
      trigger.held = i > 20;
      sim.tick({ x: 0, z: 0, run: false }, { throttle: 0, steer: 0, handbrake: false }, trigger);
    }
    run(0);
    expect(o.body.posture).toBe('out');
    expect(sim.police.stars).toBeGreaterThanOrEqual(3);
  });
});

describe('the gun shop', () => {
  it('can be walked into from the street, through the door and nowhere else', async () => {
    const { sim, player, command, run } = await trafficScene({ size: 0 });
    for (const p of sim.crowd.all) p.vanish();
    const { plan, clerk } = sim.shops[0]!;
    const walkIn = (x: number) => {
      player.placeAt(new Vector3(x, 0.2, plan.door.z + 1.6));
      command.z = -1;
      run(3.5);
      command.z = 0;
      return player.feet.z;
    };
    expect(walkIn(plan.door.x + 3)).toBeGreaterThan(plan.door.z); // the window holds
    expect(walkIn(plan.door.x)).toBeLessThan(plan.door.z - 3);
    expect(player.feet.z).toBeGreaterThan(plan.clerk.z + 0.9); // and so does the counter
    const found = sim.shopInReach();
    expect(found?.clerk).toBe(clerk);
    expect(Math.cos(clerk.body.heading)).toBeGreaterThan(0.9); // facing the customer
  });

  it('is no use once the clerk has run for it, until later', async () => {
    const { sim, player, run } = await trafficScene({ size: 0 });
    const { plan, clerk } = sim.shops[0]!;
    player.placeAt(new Vector3(plan.customer.x, 0.2, plan.customer.z));
    run(0.4);
    expect(sim.shopInReach()).not.toBeNull();
    sim.alarm('gunshot', player.feet);
    run(1);
    expect(sim.shopInReach()).toBeNull();
    player.placeAt(new Vector3(-50, 0.2, 25));
    run(1);
    expect(Math.hypot(clerk.body.feet.x - plan.clerk.x, clerk.body.feet.z - plan.clerk.z)).toBeLessThan(1);
  });
});

describe('holding a gun up', () => {
  it('puts both hands on it and points it where the player aims, even while walking', async () => {
    const { player, command, run } = await trafficScene({ size: 0 });
    const figure = new Figure(PLAYER_LOOK);
    command.x = 1;
    for (const gun of GUNS) for (const tilt of [-0.4, 0, 0.5]) {
      for (let i = 0; i < 40; i++) {
        run(1 / 60);
        Object.assign(player, { armed: true, aiming: 1, gun, tilt });
        figure.update(player, player.feet, 0.16, 1 / 60);
      }
      figure.root.updateMatrixWorld(true);
      const [right, left] = (['RightHand', 'LeftHand'] as const).map((n) => figure.bones[BONES.indexOf(n)]!);
      const barrel = new Vector3(-1, 0, 0).applyQuaternion(right!.getWorldQuaternion(new Quaternion()));
      const want = new Vector3(Math.sin(player.heading) * Math.cos(tilt), Math.sin(tilt), Math.cos(player.heading) * Math.cos(tilt));
      expect(barrel.angleTo(want)).toBeLessThan(0.12);
      // The left palm lies along the barrel or against the other hand, not off in the air.
      const palm = left!.localToWorld(new Vector3(0.085, 0, 0));
      const off = palm.sub(right!.localToWorld(new Vector3(-0.085, 0, 0)));
      expect(off.addScaledVector(want, -off.dot(want)).length()).toBeLessThan(0.1);
    }
  });
});
