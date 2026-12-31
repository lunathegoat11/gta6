import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { layOutBlock } from '../src/world/block';
import { trafficScene } from './trafficScene';

type Scene = Awaited<ReturnType<typeof trafficScene>>;

/** Stands the player at the door of a moving car that has just been brought to a stop. */
async function atADoor(side = 1) {
  const scene = await trafficScene();
  const { drivers, player, run } = scene;
  run(2);
  const target = drivers.find((c) => c.track.kind === 'lane' && c.track.avenue && Math.abs(c.position.z) < 15)!;
  target.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  target.speed = 0;
  run(1 / 60);
  const left = new Vector3(target.forward.z, 0, -target.forward.x);
  player.placeAt(target.position.clone().addScaledVector(left, side * 2).setY(0.05));
  return { ...scene, target };
}

describe('stealing a car', () => {
  it.each([1, -1])('throws the driver out, from side %i, and puts the player at the wheel', async (side) => {
    const { sim, target, car, people, pedals, run } = await atADoor(side);
    const theirs = target.ride;
    const mine = car.ride;
    const old = car.position.clone();
    expect(theirs.occupant).toBe('stranger');
    expect(sim.carInReach()).toBe(target);
    sim.enter(pedals);
    run(0.6);
    expect(sim.driving).toBe(false);
    const driver = people.all.find((p) => p.active)!;
    expect(driver.body.posture).toBe('down');
    expect(driver.body.feet.distanceTo(target.position)).toBeLessThan(4);
    run(0.6);
    expect(sim.driving).toBe(true);
    expect(car.ride).toBe(theirs);
    expect(theirs.occupant).toBe('player');
    // The player's old car stays behind, empty.
    expect(target.ride).toBe(mine);
    expect(mine.occupant).toBeNull();
    expect(target.position.distanceTo(old)).toBeLessThan(0.9);
    pedals.throttle = 1;
    run(2);
    expect(car.speed).toBeGreaterThan(8);
  }, 20000);

  it('sends the driver running', async () => {
    const { sim, people, pedals, run } = await atADoor();
    sim.enter(pedals);
    run(3);
    const driver = people.all.find((p) => p.active)!;
    const from = driver.body.feet.clone();
    run(5);
    expect(driver.body.feet.distanceTo(from)).toBeGreaterThan(12);
    expect(driver.body.feet.y).toBeGreaterThan(-0.1);
  }, 20000);

  it('drives like the car it is: a van is slower and heavier than the coupe', async () => {
    const reach = async (kind: string | null) => {
      const scene = await trafficScene({ car: [78, 60, Math.PI], driving: true, size: kind ? 4 : 0 });
      const { car, drivers, pedals, run } = scene;
      if (kind) car.refit(drivers.find((c) => c.ride.kind === kind)!.ride);
      car.setPose(new Vector3(78, 0.75, 150), car.rotation.clone(), new Vector3());
      car.driver = pedals;
      run(0.5);
      expect(car.wheelsDown).toBe(4);
      expect(car.position.y).toBeCloseTo(0.7, 1);
      pedals.throttle = 1;
      run(4);
      return car.speed;
    };
    const coupe = await reach(null);
    const van = await reach('van');
    expect(van).toBeLessThan(coupe * 0.85);
    expect(van).toBeGreaterThan(8);
  }, 20000);

  it('opens parked cars too, and leaves them where they are left', async () => {
    const { sim, traffic, player, car, people, pedals, run } = await trafficScene();
    const parked = traffic.cars.find((c) => c.home && c.position.z > 25 && Math.abs(c.position.x) < 40)!;
    const { ride } = parked;
    player.placeAt(new Vector3(parked.position.x, 0.2, parked.position.z - 1.9));
    run(0.1);
    sim.enter(pedals);
    run(0.6);
    expect(sim.driving).toBe(true);
    expect(car.ride).toBe(ride);
    expect(people.all.some((p) => p.active)).toBe(false);
    expect(sim.leave()).toBe('out');
    run(1);
    expect(car.ride.occupant).toBeNull();
    expect(sim.carInReach()).toBe(car);
  }, 20000);

  it('lets the driver go if the player is knocked away from the door', async () => {
    const { sim, target, player, pedals, run } = await atADoor();
    sim.enter(pedals);
    run(0.2);
    player.knockDown(new Vector3(0, 3, 0), 0);
    sim.theft = null;
    run(6);
    expect(sim.driving).toBe(false);
    expect(target.state).toBe('driving');
  }, 20000);

  it('brings the first car back on a reset', async () => {
    const { sim, car, pedals, run } = await atADoor();
    const first = car.ride;
    sim.enter(pedals);
    run(1.5);
    sim.leave();
    run(2);
    sim.reset();
    run(1);
    expect(car.ride).toBe(first);
    expect(car.position.distanceTo(new Vector3(61, 0.7, 29.4))).toBeLessThan(0.3);
  }, 20000);
});

const wreck = ({ car }: Scene) => car.ride.hurt(0.9);

describe('fire', () => {
  it('starts in a badly damaged car and ends in an explosion that kills whoever stays inside', async () => {
    const scene = await trafficScene({ size: 0 });
    const { sim, car, player, pedals, seen, run } = scene;
    player.placeAt(new Vector3(61, 0.2, 27.3));
    run(0.1);
    sim.enter(pedals);
    expect(sim.driving).toBe(true);
    run(2);
    expect(car.ride.burning).toBe(false);
    wreck(scene);
    run(1);
    expect(car.ride.burning).toBe(true);
    run(5);
    expect(seen.blasts).toBe(0); // time to get out
    run(3);
    expect(seen.blasts).toBeGreaterThan(0);
    expect(car.ride.burnt).toBe(true);
    expect(sim.driving).toBe(false);
    expect(player.health).toBe(0);
    pedals.throttle = 1;
    run(8);
    expect(sim.carInReach()).toBeNull();
    expect(player.posture).toBe('up'); // came round where they started
    expect(player.health).toBe(1);
  }, 20000);

  it('spares someone who runs', async () => {
    const scene = await trafficScene({ size: 0 });
    const { car, player, command, seen, run } = scene;
    player.placeAt(new Vector3(58, 0.2, 25.4));
    wreck(scene);
    run(1);
    Object.assign(command, { x: -1, run: true });
    run(8);
    expect(seen.blasts).toBeGreaterThan(0);
    expect(car.ride.burnt).toBe(true);
    expect(player.health).toBe(1);
  }, 20000);

  it('throws nearby cars and people, and can spread', async () => {
    const beside = layOutBlock(1987).parked.find((p) => p.z > 25 && Math.abs(p.x) < 30)!;
    const scene = await trafficScene({ car: [beside.x, 32, Math.PI / 2], size: 0 });
    const { car, traffic, player, props, run } = scene;
    const near = traffic.cars.filter((c) => c.position.distanceTo(car.position) < 8);
    expect(near.length).toBeGreaterThan(0);
    const before = near.map((c) => c.position.clone());
    player.placeAt(new Vector3(beside.x, 0.2, 25.6));
    wreck(scene);
    let thrown = 0;
    run(9, () => (thrown = Math.max(thrown, props.movingCount)));
    expect(player.health).toBeLessThan(0.8);
    expect(['down', 'rising', 'out', 'up']).toContain(player.posture);
    run(2);
    near.forEach((c, i) => {
      expect(c.health).toBeLessThan(0.9);
      expect(c.position.distanceTo(before[i]!)).toBeGreaterThan(0.1);
      expect(c.position.y).toBeGreaterThan(-0.5);
    });
    expect(thrown).toBeGreaterThan(0);
  }, 20000);

  it('empties a traffic car before it blows, and the street recovers after a reset', async () => {
    const { sim, drivers, people, run } = await trafficScene();
    run(2);
    const c = drivers[0]!;
    c.ride.hurt(0.95);
    run(4);
    expect(c.ride.burning).toBe(true);
    expect(c.ride.occupant).toBeNull();
    expect(people.all.some((p) => p.active)).toBe(true);
    run(6);
    expect(c.ride.burnt).toBe(true);
    sim.reset();
    expect(c.ride.burnt).toBe(false);
    expect(c.ride.occupant).toBe('stranger');
    expect(people.all.some((p) => p.active)).toBe(false);
  }, 20000);

  it('takes about two flat-out crashes into a wall', async () => {
    const { car, run } = await trafficScene({ car: [80.5, 8, -Math.PI / 2], size: 0, driving: true });
    let crashes = 0;
    while (!car.ride.burning && crashes < 6) {
      crashes++;
      car.setPose(new Vector3(80.5, 0.75, 8), car.rotation.clone().setFromAxisAngle(new Vector3(0, 1, 0), -Math.PI / 2), new Vector3(-22, 0, 0));
      run(1.5);
    }
    expect(crashes).toBeGreaterThan(1);
    expect(crashes).toBeLessThan(5);
  }, 20000);
});
