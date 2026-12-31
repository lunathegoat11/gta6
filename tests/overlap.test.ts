import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Garage } from '../src/vehicle/carBody';
import { RIDE } from '../src/vehicle/car';
import { overlap, type Outline } from './overlap';
import { trafficScene } from './trafficScene';

/** The deepest any two cars, the player's included, ever get into each other, and how many bodies are drawn for them. */
async function watch(options: Parameters<typeof trafficScene>[0], seconds: number, each: (scene: Awaited<ReturnType<typeof trafficScene>>, tick: number) => void) {
  const scene = await trafficScene(options);
  const { car, traffic } = scene;
  const garage = new Garage(null);
  const mine: Outline = { position: new Vector3(), forward: car.forward, halfWidth: 0, halfLength: 0 };
  const all: Outline[] = [mine, ...traffic.cars];
  let deepest = 0;
  let spare = 0;
  scene.run(seconds, (tick) => {
    each(scene, tick);
    mine.position.copy(car.position).y -= RIDE;
    mine.upright = 1 - 2 * (car.rotation.x ** 2 + car.rotation.z ** 2);
    mine.halfWidth = car.halfWidth;
    mine.halfLength = car.halfLength;
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) deepest = Math.max(deepest, overlap(all[i]!, all[j]!));
    for (const c of [car, ...traffic.cars]) garage.bodyOf(c.ride);
    garage.sweep();
    spare = Math.max(spare, garage.size - all.length);
  });
  return { deepest, spare, scene };
}

describe('cars are solid', () => {
  it('in ordinary traffic', async () => {
    const { deepest, spare } = await watch({}, 60, () => {});
    expect(deepest).toBeLessThan(0.05);
    expect(spare).toBe(0);
  }, 60000);

  it('in a police chase, where they do crash, and none leaves an empty shell behind', async () => {
    const { deepest, spare, scene } = await watch({}, 45, ({ sim }, tick) => {
      if (tick % 600 === 0) sim.police.report();
    });
    expect(scene.seen.crashes).toBeGreaterThan(0);
    expect(deepest).toBeLessThan(0.35); // bodywork giving way in a crash, not driving through
    expect(spare).toBe(0);
  }, 60000);

  it('when the player drives into them', async () => {
    const { deepest } = await watch({ car: [78, 100, Math.PI], driving: true }, 20, ({ pedals }) => { pedals.throttle = 1; });
    expect(deepest).toBeLessThan(0.45);
  }, 60000);
});
