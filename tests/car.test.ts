import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createWorld } from '../src/core/physics';
import { Player } from '../src/player/player';
import { Car } from '../src/vehicle/car';
import { SkidMarks } from '../src/vehicle/skidMarks';
import { layOutBlock } from '../src/world/block';
import { Random } from '../src/world/random';
import { SOLID } from '../src/world/solids';

const { solids } = layOutBlock(1987);
const MPH = 2.237;

async function setUp(city = false, x = 0, z = 0, heading = 0) {
  const world = await createWorld(city ? solids : []);
  const car = new Car(world, x, z, heading);
  const drive = (seconds: number, throttle: number, steer = 0, handbrake = false, each?: () => void) => {
    car.driver = { throttle, steer, handbrake };
    for (let i = 0; i < seconds * 60; i++) {
      car.tick();
      world.step();
      car.read();
      each?.();
    }
  };
  const reach = (speed: number) => {
    for (let i = 0; i < 1200 && car.speed < speed; i++) drive(1 / 60, 1);
  };
  const upright = () => new Vector3(0, 1, 0).applyQuaternion(car.rotation).y;
  drive(1, 0);
  return { world, car, drive, reach, upright };
}

describe('car', () => {
  it('sits still on four wheels', async () => {
    const { car, drive } = await setUp();
    drive(4, 0);
    expect(car.wheelsDown).toBe(4);
    expect(car.position.length()).toBeCloseTo(0.73, 1);
  });

  it('reaches 60 mph in four to six seconds and tops out near 85', async () => {
    const { car, drive } = await setUp();
    let time = 0;
    while (car.speed * MPH < 60 && time < 12) {
      drive(1 / 60, 1);
      time += 1 / 60;
    }
    expect(time).toBeGreaterThan(4);
    expect(time).toBeLessThan(6);
    drive(4, 1);
    expect(car.speed * MPH).toBeGreaterThan(75);
    expect(car.speed * MPH).toBeLessThan(88);
  });

  it('stops from 30 mph within 12 metres, then reverses', async () => {
    const { car, drive, reach } = await setUp();
    reach(30 / MPH);
    const start = car.position.z;
    let furthest = start;
    drive(4, -1, 0, false, () => (furthest = Math.max(furthest, car.position.z)));
    expect(furthest - start).toBeLessThan(12);
    expect(car.speed).toBeLessThan(-4);
  });

  it('steers left and right the right way round', async () => {
    for (const side of [1, -1]) {
      const { car, drive, reach } = await setUp();
      reach(8);
      drive(0.8, 0.3, side);
      expect(car.position.x * side).toBeGreaterThan(1);
    }
  });

  it('stays on its wheels when thrown around at any speed', async () => {
    for (const speed of [8, 16, 26, 36]) {
      const { drive, reach, upright } = await setUp();
      reach(speed);
      let lowest = 1;
      const watch = () => (lowest = Math.min(lowest, upright()));
      drive(0.8, 1, 1, false, watch);
      drive(0.8, 1, -1, false, watch);
      drive(0.8, 0, 1, true, watch);
      expect(lowest, `from ${speed} m/s`).toBeGreaterThan(0.95);
    }
  });

  it('pulls away on the gas while the handbrake is on', async () => {
    const { car, drive } = await setUp();
    drive(2, 1, 0, true);
    expect(car.speed).toBeGreaterThan(6);
    expect(car.skid[2]).toBeGreaterThan(0.8); // rear tires spinning
    expect(car.skid[0]).toBe(0); // front tires rolling
  });

  it('holds a drift on gas and handbrake without spinning out', async () => {
    for (const side of [1, -1]) {
      const { car, drive, reach } = await setUp();
      reach(16);
      drive(1.2, 1, side, true);
      let least = 9;
      let most = 0;
      drive(2, 1, side, true, () => {
        least = Math.min(least, -car.slipAngle * side);
        most = Math.max(most, -car.slipAngle * side);
      });
      expect(least).toBeGreaterThan(0.5);
      expect(most).toBeLessThan(0.95);
      expect(car.velocity.length()).toBeGreaterThan(9);
    }
  });

  it('swings the drift over when steering the other way', async () => {
    const { car, drive, reach } = await setUp();
    reach(18);
    drive(1.2, 1, 1, true);
    expect(car.slipAngle).toBeLessThan(-0.4);
    drive(1.6, 1, -1, true);
    expect(car.slipAngle).toBeGreaterThan(0.4);
  });

  it('spins round on the handbrake alone', async () => {
    const { car, drive, reach } = await setUp();
    reach(15);
    const before = car.heading;
    drive(1.5, 0, 1, true);
    expect(Math.cos(car.heading - before)).toBeLessThan(-0.5); // more than 120 degrees
  });

  it('gets its grip back over time after the handbrake is released, not at once', async () => {
    const { car, drive, reach } = await setUp();
    reach(16);
    drive(1.2, 1, 1, true);
    const heading = car.heading;
    drive(0.2, 1);
    expect(Math.abs(car.slipAngle)).toBeGreaterThan(0.3);
    drive(1.2, 1);
    expect(car.slide).toBe(0);
    expect(Math.abs(car.slipAngle)).toBeLessThan(0.08);
    expect(Math.abs(car.heading - heading)).toBeLessThan(1);
  });

  it('leaves no skid marks in ordinary driving, and joined-up ones in a slide', async () => {
    const { world, car, drive, reach } = await setUp();
    const marks = new SkidMarks();
    const record = () => marks.record(car);
    drive(1.5, 0.7, 0, false, record);
    drive(1, 0.3, 0.5, false, record);
    drive(1, -1, 0, false, record);
    expect(marks.count).toBe(0);
    drive(2, 0, 0);
    reach(16);
    drive(2, 1, 1, true, record);
    expect(marks.count).toBeGreaterThan(100);

    const p = marks.mesh.geometry.getAttribute('position');
    for (let i = 0; i < marks.count * 4; i += 4) {
      const length = Math.hypot(p.getX(i + 1) - p.getX(i), p.getZ(i + 1) - p.getZ(i));
      expect(length).toBeLessThan(0.8);
      expect(p.getY(i)).toBeCloseTo(0.025, 2);
    }
    world.free();
  });

  it('climbs a curb instead of stopping at it', async () => {
    // From the avenue onto the empty lot east of it, no buildings there.
    const { car, drive } = await setUp(true, 78, 0, Math.PI / 2);
    drive(3, 0.5);
    expect(car.position.x).toBeGreaterThan(88);
    expect(car.position.y).toBeGreaterThan(0.8);
  });

  it('never passes through a building, even flat out', async () => {
    // Straight down the avenue, then sideways into the block's east wall.
    const { car, drive, reach } = await setUp(true, 130, 8, -Math.PI / 2);
    reach(24);
    drive(3, 1);
    expect(car.position.x).toBeGreaterThan(65.5);
  });

  it('survives two minutes of reckless driving in the city', async () => {
    const { car, drive } = await setUp(true, 78, 40, 0);
    const rnd = new Random(5);
    const buildings = solids.filter((s) => s.shape === 'box' && s.layer === SOLID && s.h > 10);
    for (let i = 0; i < 160; i++) {
      drive(rnd.range(0.3, 1.2), rnd.chance(0.75) ? 1 : -1, rnd.pick([-1, 0, 0, 1]), rnd.chance(0.15));
      const p = car.position;
      expect(p.y).toBeGreaterThan(0.2);
      expect(Math.max(Math.abs(p.x), Math.abs(p.z))).toBeLessThan(213);
      expect(buildings.some((b) => Math.abs(p.x - b.x) < b.w / 2 && Math.abs(p.z - b.z) < b.d / 2)).toBe(false);
    }
  });
});

describe('getting in and out', () => {
  it('puts the player on clear ground beside the car', async () => {
    const { world, car } = await setUp(true, 61, 29.4, Math.PI / 2);
    const player = new Player(world, new Vector3(62, 0.2, 25.4));
    player.hide();
    const spot = car.findExit(player.shape, player.centreHeight)!;
    expect(spot).not.toBeNull();
    player.placeAt(spot);
    for (let i = 0; i < 60; i++) {
      player.tick({ x: 0, z: 0, run: false });
      world.step();
    }
    expect(player.grounded).toBe(true);
    expect(player.feet.distanceTo(spot)).toBeLessThan(0.3);
  });

  it('uses the other door when a wall blocks the first', async () => {
    // Nose north on the east sidewalk, so the wall is on one side only.
    for (const heading of [0, Math.PI]) {
      const { world, car } = await setUp(true, 66.75, -12, heading);
      const player = new Player(world, new Vector3(100, 0.2, 0));
      player.hide();
      expect(car.findExit(player.shape, player.centreHeight)!.x).toBeGreaterThan(67);
    }
  });

  it('keeps the player from walking through the car', async () => {
    const { world, car } = await setUp(false);
    const player = new Player(world, new Vector3(3, 0.1, 0));
    for (let i = 0; i < 180; i++) {
      player.tick({ x: -1, z: 0, run: true });
      car.tick();
      world.step();
      car.read();
    }
    expect(player.feet.x).toBeGreaterThan(1.1);
    expect(Math.abs(car.position.x)).toBeLessThan(0.3);
  });
});
