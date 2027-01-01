import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createWorld } from '../src/core/physics';
import { Player } from '../src/player/player';
import { Traffic } from '../src/traffic/traffic';
import { Car, ROLLING } from '../src/vehicle/car';
import { layOutBlock } from '../src/world/block';
import { Props } from '../src/world/props';

const plan = layOutBlock(1987);
const KMH_20 = 5.6;
const KMH_80 = 22.2;
const WEST = -Math.PI / 2;
const COAST = { throttle: 0, steer: 0, handbrake: false };
const IDLE = { x: 0, z: 0, run: false };
const up = (car: Car) => new Vector3(0, 1, 0).applyQuaternion(car.rotation).y;

async function setUp(x: number, z: number, heading: number, speed: number) {
  const world = await createWorld(plan.solids);
  const props = new Props(world, plan.props);
  const car = new Car(world, x, z, heading);
  const parked = new Traffic(world, new Player(world, new Vector3(62, 0.2, 25.4)), car, props, 0, plan.parked);
  car.driver = COAST;
  const seen = { hardest: 0, broke: [] as string[], lowestUp: 1 };
  const run = (seconds: number, each?: () => void) => {
    for (let i = 0; i < seconds * 60; i++) {
      each?.();
      car.tick();
      props.tick(car);
      parked.tick(true);
      world.step();
      car.read();
      props.read();
      parked.read();
      props.draw(1);
      for (const hit of car.impacts) seen.hardest = Math.max(seen.hardest, hit.strength);
      for (const knock of props.knocks) if (knock.broke) seen.broke.push(knock.kind);
      seen.lowestUp = Math.min(seen.lowestUp, up(car));
    }
  };
  run(0.2);
  car.body.setLinvel({ x: Math.sin(heading) * speed, y: 0, z: Math.cos(heading) * speed }, true);
  return { world, props, car, seen, run };
}

const south = plan.parked.filter((p) => p.z > 25);
/** One with no parked car in front of it. */
const lamp = plan.props.find((p) => p.kind === 'lamp' && p.z > 0 && south.every((c) => Math.abs(c.x - p.x) > 4))!;
const atLamp = (speed: number) => setUp(lamp.x, lamp.z + 5, Math.PI, speed);
/** Clips the back corner of a parked car on the south side of the block. */
const row = south.find((p) => p.x < 50 && south.every((c) => c === p || c.x < p.x || c.x > p.x + 15))!.x;
const clipParked = (speed: number) => setUp(row + 9, 30.7, WEST, speed);

describe('crashes', () => {
  it('stops at a lamp at 20 km/h and flattens it at 80', async () => {
    const slow = await atLamp(KMH_20);
    slow.run(2);
    expect(slow.seen.broke).not.toContain('lamp');
    const fast = await atLamp(KMH_80);
    fast.run(0.4);
    expect(fast.seen.broke).toContain('lamp');
  });

  it('does far more harm at 80 km/h than at 20', async () => {
    const harm: number[] = [];
    for (const speed of [KMH_20, KMH_80]) {
      const { car, run } = await setUp(80.5, 8, WEST, speed); // straight at the building
      run(3);
      harm.push(1 - car.health);
    }
    expect(harm[1]).toBeGreaterThan(0.3);
    expect(harm[0]).toBeLessThan(harm[1]! / 8);
  });

  it('can roll the car at speed but never at 20 km/h', async () => {
    const slow = await clipParked(KMH_20);
    slow.run(4);
    expect(slow.seen.lowestUp).toBeGreaterThan(0.95);
    const fast = await clipParked(KMH_80);
    fast.run(4);
    expect(fast.seen.lowestUp).toBeLessThan(0.3);
  });

  it('puts a rolled car back on its wheels, repaired', async () => {
    const { world, car, run } = await setUp(0, 33, WEST, 0);
    car.ride.hurt(0.4);
    car.setPose(new Vector3(0, 1.3, 33), new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI), new Vector3());
    run(3);
    expect(up(car)).toBeLessThan(0.5);
    expect(car.health).toBeLessThan(1);
    const player = new Player(world, new Vector3(62, 0.2, 25.4));
    player.hide();
    expect(car.findExit(player.shape, player.centreHeight)).not.toBeNull(); // you can still climb out
    car.setUpright();
    run(1);
    expect(up(car)).toBeGreaterThan(0.95);
    expect(car.health).toBe(1);
  });

  it('settles after a mess, and can be reset', async () => {
    const { car, props, run } = await setUp(30, 27.2, WEST, 26);
    run(2);
    expect(props.movingCount).toBeGreaterThan(0);
    car.driver = null;
    run(24);
    props.shadowsStale = false;
    run(3);
    expect(props.shadowsStale).toBe(false); // nothing moves enough to see
    props.reset();
    expect(props.all.length).toBeGreaterThan(40);
    for (const prop of props.all) {
      const at = prop.body.translation();
      expect(Math.hypot(at.x - prop.plan.x, at.z - prop.plan.z)).toBeLessThan(0.01);
    }
  });

  it('leaves things alone when the car is parked where they stood', async () => {
    const { car, props, run } = await atLamp(KMH_80);
    run(0.4);
    const broken = props.all.find((p) => p.plan === lamp)!;
    expect(broken.anchored).toBe(false);
    props.reset([new Vector3(lamp.x, 0.7, lamp.z)]);
    expect(broken.anchored).toBe(false);
    props.reset([car.position.clone().setX(500)]);
    expect(broken.anchored).toBe(true);
  });
});

describe('bailing out', () => {
  async function bail(speed: number) {
    const { world, car, run } = await setUp(78, -60, 0, speed);
    const player = new Player(world, new Vector3(62, 0.2, 25.4));
    player.hide();
    run(0.1);
    const spot = car.findExit(player.shape, player.centreHeight)!;
    player.bailOut(spot, car.velocity.clone().setY(1.6));
    car.driver = ROLLING;
    run(4, () => player.tick(IDLE));
    return player;
  }

  it('hurts more the faster the car was going', async () => {
    const [slow, medium, fast] = [await bail(6), await bail(14), await bail(24)];
    expect(slow.health).toBeGreaterThan(0.93);
    expect(medium.health).toBeLessThan(slow.health - 0.05);
    expect(fast.health).toBeLessThan(medium.health - 0.2);
    for (const player of [slow, medium, fast]) {
      expect(player.posture).toBe('up');
      expect(player.feet.y).toBeCloseTo(0, 1);
    }
  });

  it('knocks the player out above 70 mph, then wakes them where they started', async () => {
    const player = await bail(34);
    expect(player.health).toBe(0);
    expect(player.posture).toBe('out');
    for (let i = 0; i < 330; i++) player.tick(IDLE);
    expect(player.posture).toBe('up');
    expect(player.health).toBe(1);
    expect(player.feet.distanceTo(new Vector3(62, 0.2, 25.4))).toBeLessThan(0.5);
  });

  it('heals slowly once the player is left alone', async () => {
    const player = await bail(14);
    const before = player.health;
    for (let i = 0; i < 60 * 9; i++) player.recover();
    expect(player.health).toBeGreaterThan(before);
  });
});
