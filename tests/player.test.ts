import { Vector3 } from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import type { World } from '@dimforge/rapier3d-compat';
import { createWorld } from '../src/core/physics';
import { Player, RADIUS, RUN_SPEED, WALK_SPEED } from '../src/player/player';
import { Traffic } from '../src/traffic/traffic';
import { Car } from '../src/vehicle/car';
import { layOutBlock } from '../src/world/block';
import { Props } from '../src/world/props';
import { Random } from '../src/world/random';
import { SOLID } from '../src/world/solids';

const plan = layOutBlock(1987);
const { solids } = plan;
const buildings = solids.filter((s) => s.shape === 'box' && s.layer === SOLID && s.h > 10);
let world: World;
let player: Player;

/** seconds are for someone who walks 3.2 m/s; slower walkers get longer, so they cover the same ground. */
const walk = (seconds: number, x: number, z: number, run = false) => {
  const ticks = seconds * 60 * (run || (!x && !z) ? 1 : 3.2 / WALK_SPEED);
  for (let i = 0; i < ticks; i++) {
    player.tick({ x, z, run });
    world.step();
  }
};
const spawn = (x: number, z: number) => {
  player = new Player(world, new Vector3(x, 0.3, z));
  walk(0.5, 0, 0);
};

beforeEach(async () => {
  world = await createWorld(solids);
  const props = new Props(world, plan.props);
  const far = new Car(world, 150, 150, 0);
  new Traffic(world, new Player(world, new Vector3(150, 0.2, 140)), far, props, 0, plan.parked);
});

describe('walking', () => {
  it('stands on the sidewalk without sinking or drifting', () => {
    spawn(62, 25.4);
    walk(3, 0, 0);
    expect(player.grounded).toBe(true);
    expect(player.feet.y).toBeCloseTo(0.16, 1);
    expect(player.feet.x).toBeCloseTo(62, 3);
  });

  it('reaches walking and running speed', () => {
    spawn(62, 25.4);
    walk(1, -1, 0);
    expect(-player.actual.x).toBeCloseTo(WALK_SPEED, 1);
    walk(1, 1, 0, true);
    expect(player.actual.x).toBeCloseTo(RUN_SPEED, 1);
  });

  it('steps down off the curb and back up at walking speed', () => {
    spawn(67, 25.4);
    walk(1.5, 1, 0);
    expect(player.feet.x).toBeGreaterThan(71);
    expect(player.feet.y).toBeLessThan(0.05);
    walk(1.5, -1, 0);
    expect(player.feet.x).toBeLessThan(68);
    expect(player.feet.y).toBeGreaterThan(0.12);
  });

  it('keeps its feet on flat ground through starts, stops and turns', () => {
    spawn(62, 25.4);
    const rnd = new Random(3);
    const height = player.feet.y;
    for (let i = 0; i < 1200; i++) {
      const still = i % 40 < 15;
      const push = rnd.range(0.02, 1);
      walk(1 / 60, still ? 0 : (i % 80 < 40 ? -push : push), 0, i % 160 < 80);
      expect(Math.abs(player.feet.y - height), `tick ${i}`).toBeLessThan(0.02);
      expect(player.grounded, `tick ${i}`).toBe(true);
    }
  });

  it('is stopped by a building and slides along it', () => {
    spawn(62, 25.4);
    walk(1.5, 0, -1, true);
    expect(player.feet.z).toBeGreaterThan(23.5 + RADIUS);
    const x = player.feet.x;
    walk(1, -0.7, -0.7);
    expect(player.feet.x).toBeLessThan(x - 1.5);
  });

  it('jumps about a metre and lands', () => {
    spawn(62, 25.4);
    const start = player.feet.y;
    let top = start;
    player.jump();
    for (let i = 0; i < 60; i++) {
      walk(1 / 60, 0, 0);
      top = Math.max(top, player.feet.y);
    }
    expect(top - start).toBeGreaterThan(1);
    expect(top - start).toBeLessThan(1.3);
    expect(player.grounded).toBe(true);
  });

  it('can jump onto a parked car, but not walk onto one', () => {
    const car = plan.parked.find((p) => p.z > 25 && p.kind !== 'van' && p.kind !== 'suv')!;
    spawn(car.x + 1.6, car.z + 3); // level with the hood, clear of the cabin
    walk(1.5, 0, -1);
    expect(player.feet.y).toBeLessThan(0.1);
    player.jump();
    walk(0.6, 0, -1);
    walk(0.6, 0, 0);
    expect(player.feet.y).toBeCloseTo(1, 1);
  });

  it('runs a full lap of the block without snagging', () => {
    spawn(66.5, 25.4);
    // The subway entrance fills the east sidewalk, so that side is run between the building and its railing.
    const lap: [number, number][] = [
      [-68.5, 25.4], [-68.5, -25.4], [66.2, -25.4], [66.2, 25.4],
    ];
    let stalled = 0;
    for (const [x, z] of lap) {
      let ticks = 0;
      while (Math.hypot(x - player.feet.x, z - player.feet.z) > 0.4) {
        const d = Math.hypot(x - player.feet.x, z - player.feet.z);
        walk(1 / 60, (x - player.feet.x) / d, (z - player.feet.z) / d, true);
        if (ticks > 20 && player.actual.length() < RUN_SPEED * 0.5) stalled++;
        expect(++ticks, `stuck near ${player.feet.x.toFixed(1)}, ${player.feet.z.toFixed(1)}`).toBeLessThan(1800);
      }
    }
    expect(stalled).toBeLessThan(5);
  });

  it('never ends up inside a building or under the ground', () => {
    const rnd = new Random(7);
    for (const [x, z] of [[62, 25.4], [-30, -25.4], [66.5, 0], [-68, 1.5]] as const) {
      spawn(x, z);
      for (let i = 0; i < 150; i++) {
        const angle = rnd.range(0, Math.PI * 2);
        if (rnd.chance(0.5)) player.jump();
        walk(rnd.range(0.2, 1), Math.cos(angle), Math.sin(angle), rnd.chance(0.7));
        const { x: px, y, z: pz } = player.feet;
        expect(y).toBeGreaterThan(-0.05);
        for (const b of buildings) {
          const inside = Math.abs(px - b.x) < b.w / 2 && Math.abs(pz - b.z) < b.d / 2;
          expect(inside, `inside a building at ${px.toFixed(1)}, ${pz.toFixed(1)}`).toBe(false);
        }
      }
    }
  }, 20000);
});
