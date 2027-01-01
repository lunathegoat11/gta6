import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { crashNoise, explosionNoise, type Weight } from '../src/audio/noises';
import { trafficScene } from './trafficScene';

const NORTH = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI);

/** Drives into something at a speed and says what is left of everybody. */
async function crash(what: 'wall' | 'car', mph: number) {
  const { sim, car, traffic, player, pedals, run } = await trafficScene({ size: 0, driving: true });
  for (const p of sim.crowd.all) p.vanish();
  car.driver = pedals;
  const v = mph / 2.237;
  const other = traffic.cars[0]!;
  if (what === 'wall') car.setPose(new Vector3(-17, 0.9, 31), NORTH, new Vector3(0, 0, -v));
  else car.setPose(other.position.clone().addScaledVector(other.forward, -7).setY(0.72), other.rotation.clone(), other.forward.clone().multiplyScalar(v));
  let dead = false;
  run(2, () => { dead ||= player.health <= 0; });
  return { car: 1 - car.health, me: 1 - player.health, other: 1 - other.health, dead, driving: sim.driving };
}

describe('what a crash costs', () => {
  it('depends on the speed, for the car, for the other car and for the driver', async () => {
    for (const what of ['wall', 'car'] as const) {
      const [tap, bump, hard, wreck] = [await crash(what, 5), await crash(what, 20), await crash(what, 40), await crash(what, 60)];
      expect(tap.car + tap.me + tap.other).toBeLessThan(0.003);
      expect(bump.car).toBeGreaterThan(0.01);
      expect(bump.car).toBeLessThan(0.12);
      expect(bump.me).toBeLessThan(0.01);
      expect(hard.car).toBeGreaterThan(bump.car * 4);
      expect(hard.me).toBeGreaterThan(0.03);
      expect(wreck.car).toBeGreaterThan(0.45);
      expect(wreck.me).toBeGreaterThan(hard.me * 1.5);
      expect(wreck.dead).toBe(false);
    }
    expect((await crash('car', 60)).other).toBeGreaterThan(0.2);
  }, 30000);

  it('is death at 90 mph into a wall, through the windshield', async () => {
    const { dead, driving } = await crash('wall', 90);
    expect(dead).toBe(true);
    expect(driving).toBe(false);
  });
});

describe('the big noises', () => {
  const energy = (c: Float32Array) => c.reduce((sum, v) => sum + v * v, 0);
  it('get louder and longer with the weight of the crash, and never break', () => {
    const all = ([0, 1, 2, 3] as Weight[]).map((w) => crashNoise(22050, w, 5));
    for (let w = 1; w < 4; w++) expect(energy(all[w]![0])).toBeGreaterThan(energy(all[w - 1]![0]) * 2);
    for (const sound of [...all, explosionNoise(22050, 3)]) for (const c of sound) for (const v of c) if (!(Math.abs(v) <= 1.001)) throw new Error(`broken sample ${v}`);
  });
});
