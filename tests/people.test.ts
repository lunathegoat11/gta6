import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { Person, State } from '../src/people/person';
import { RADIUS } from '../src/player/player';
import { trafficScene } from './trafficScene';

const BRAVE = 24; // a face with a nerve of 0.88
const TIMID = 3; // and one with 0.11
const SPOT = new Vector3(-20, 0.2, 25);

/** The street with one stranger on it, standing in front of the player, 1.1 m away. */
async function meeting(face: number, away = 1.1) {
  const scene = await trafficScene({ size: 0, feet: [SPOT.x, SPOT.y, SPOT.z] });
  const { sim, player } = scene;
  for (const p of sim.crowd.all) p.vanish();
  sim.dana.vanish(); // she would see it all
  scene.run(0.3); // the player's feet touch the ground
  const other = sim.crowd.all[0]!;
  // They have stopped at a shop window.
  for (const errand of sim.crowd.errands) Object.assign(errand, { pause: 99, lane: SPOT.z, stay: null, ring: undefined });
  other.appear(face, SPOT.clone().setX(SPOT.x + away));
  player.heading = Math.PI / 2;
  const seen = new Set<State>();
  const run = (seconds: number, each?: () => void) => scene.run(seconds, () => { seen.add(other.state); each?.(); });
  return { ...scene, other, seen, run };
}
const gap = (a: Person, at: Vector3) => Math.hypot(a.body.feet.x - at.x, a.body.feet.z - at.z);

describe('people', () => {
  it('walk about in peace when nothing happens', async () => {
    const { sim, run, seen } = await trafficScene();
    const from = sim.crowd.all.map((p) => p.body.feet.clone());
    const far = from.map(() => 0);
    let calm = 0;
    let all = 0;
    let closest = Infinity;
    run(60, () => sim.crowd.all.forEach((p, i) => {
      if (!p.active) return;
      all++;
      if (p.state === 'walk') calm++;
      far[i] = Math.max(far[i]!, p.body.feet.distanceTo(from[i]!));
      for (const o of sim.crowd.all) if (o !== p && o.active) closest = Math.min(closest, gap(p, o.body.feet));
    }));
    expect(calm / all).toBeGreaterThan(0.95);
    const going = sim.crowd.all.filter((p, i) => p.active && !sim.crowd.errands[i]!.stay).length;
    expect(going).toBeGreaterThan(10);
    expect(far.filter((d) => d > 12).length).toBeGreaterThan(going * 0.85);
    expect(closest).toBeGreaterThan(RADIUS * 1.5); // nobody walks through anybody
    expect(seen.crashes).toBe(0);
    expect(sim.police.stars).toBe(0);
  }, 60000);

  it('can not be walked through, and turn to look at whoever bumps into them', async () => {
    const { other, player, command, run, seen } = await meeting(TIMID, 2);
    command.x = 1;
    let closest = Infinity;
    run(0.9, () => { closest = Math.min(closest, gap(other, player.feet)); });
    expect(closest).toBeGreaterThan(RADIUS * 1.5);
    expect(seen.has('look')).toBe(true);
    command.x = 0;
    run(0.6);
    const toPlayer = Math.atan2(player.feet.x - other.body.feet.x, player.feet.z - other.body.feet.z);
    expect(Math.cos(other.body.heading - toPlayer)).toBeGreaterThan(0.9);
    run(4);
    expect(other.state).toBe('walk'); // and get on with their day
  });

  it('go down when someone runs into them', async () => {
    const { other, command, run, seen } = await meeting(TIMID, 5);
    Object.assign(command, { x: 1, run: true });
    run(1.4);
    expect(seen.has('fall')).toBe(true);
    Object.assign(command, { x: 0 });
    run(5);
    expect(other.body.posture).toBe('up');
  });

  it('run away when punched, if they are timid', async () => {
    const { other, player, run, sim } = await meeting(TIMID);
    player.punch();
    run(0.5);
    expect(other.body.health).toBeLessThan(0.9);
    expect(other.state).toBe('flee');
    run(3);
    expect(gap(other, player.feet)).toBeGreaterThan(9);
    expect(sim.police.stars).toBe(0); // nobody else saw it
  });

  it('hit back when punched, if they are not', async () => {
    const { other, player, run } = await meeting(BRAVE);
    player.punch();
    run(0.5);
    expect(other.state).toBe('fight');
    run(4);
    expect(player.health).toBeLessThan(0.95);
  });

  it('fall after enough punches, and get up again', async () => {
    const { other, player, run, seen } = await meeting(BRAVE);
    for (let i = 0; i < 12 && !seen.has('fall'); i++) {
      player.heading = Math.atan2(other.body.feet.x - player.feet.x, other.body.feet.z - player.feet.z);
      player.punch();
      run(0.8);
    }
    expect(seen.has('fall')).toBe(true);
    run(6);
    expect(other.body.posture).toBe('up');
  });

  it('scatter from gunfire, and stare from further off', async () => {
    const { sim, other, run } = await meeting(BRAVE, 12);
    const distant = sim.crowd.all[1]!;
    distant.appear(TIMID, SPOT.clone().setX(SPOT.x + 50));
    run(0.1);
    sim.alarm('gunshot', SPOT);
    run(0.2);
    expect(other.state).toBe('flee');
    expect(distant.state).toBe('look');
    run(3);
    expect(gap(other, SPOT)).toBeGreaterThan(22);
  });

  it('jump out of the way of a car coming down the sidewalk', async () => {
    const { sim, car, other, run, seen, pedals } = await meeting(TIMID, 26);
    sim.driving = true;
    sim.player.hide();
    car.driver = pedals;
    car.setPose(new Vector3(SPOT.x - 6, 0.9, 25.3), car.rotation.clone().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2), new Vector3(11, 0, 0));
    pedals.throttle = 0.4;
    run(3.2);
    expect(seen.has('flee')).toBe(true);
    expect(seen.has('fall')).toBe(false);
    expect(car.position.x).toBeGreaterThan(SPOT.x + 26);
    expect(other.body.health).toBe(1);
  });

  it('call the police when they see someone punched', async () => {
    const { sim, player, run } = await meeting(TIMID);
    sim.crowd.all[1]!.appear(BRAVE, SPOT.clone().setX(SPOT.x + 9));
    player.punch();
    run(0.5);
    expect(sim.police.stars).toBe(1);
  });
});

describe('Dana', () => {
  it('waits at her place, turns to the player, runs from gunfire and is back later', async () => {
    const { sim, player, run } = await trafficScene({ size: 0 });
    const { dana } = sim;
    const home = dana.body.feet.clone();
    player.placeAt(home.clone().add(new Vector3(2, 0, 1)));
    run(1.5);
    expect(sim.danaReady).toBe(true);
    expect(Math.sin(dana.body.heading)).toBeGreaterThan(0.6);
    sim.alarm('gunshot', player.feet);
    run(3);
    expect(sim.danaReady).toBe(false);
    expect(dana.state).toBe('flee');
    player.placeAt(home.clone().add(new Vector3(75, 0, 1)));
    run(1);
    expect(sim.danaReady).toBe(true);
  }, 20000);

  it('stays for shots from the club next door', async () => {
    const { sim, run } = await trafficScene({ size: 0 });
    run(0.5);
    sim.alarm('gunshot', new Vector3(-31, 0.2, 19));
    run(2);
    expect(sim.danaReady).toBe(true);
  });
});
