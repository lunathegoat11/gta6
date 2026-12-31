import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { route, onRoad } from '../src/police/streets';
import { Wanted } from '../src/police/wanted';
import { trafficScene } from './trafficScene';

const STREET: [number, number, number] = [10, 0.2, 25];

describe('wanted level', () => {
  it('rises with crimes, but petty ones never bring out everyone', () => {
    const w = new Wanted();
    const here = new Vector3();
    for (let i = 0; i < 9; i++) w.report('assault', here);
    expect(w.stars).toBe(2);
    w.report('hit an officer', here);
    expect(w.stars).toBe(3);
    for (let i = 0; i < 9; i++) w.report('assault', here);
    expect(w.stars).toBe(3);
    for (let i = 0; i < 9; i++) w.report('hit an officer', here);
    expect(w.stars).toBe(5);
  });

  it('goes after hiding long enough, and not while seen', () => {
    const wait = (stars: number, away: number) => {
      const w = new Wanted();
      for (let i = 0; i < stars; i++) w.report('other', new Vector3());
      let t = 0;
      for (; w.stars > 0 && t < 200; t += 1 / 60) w.hide(new Vector3(away, 0, 0));
      return t;
    };
    expect(wait(1, 5)).toBeGreaterThan(15);
    expect(wait(5, 5)).toBeGreaterThan(wait(1, 5) + 15);
    const w = new Wanted();
    w.report('other', new Vector3());
    for (let i = 0; i < 6000; i++) {
      w.hide(new Vector3());
      if (i % 120 === 0) w.spotted(new Vector3());
    }
    expect(w.stars).toBe(1);
  });
});

describe('streets', () => {
  it('leads around the block, never through it', () => {
    const way = route({ x: 0, z: 33 }, { x: 0, z: -33 });
    expect(way.length).toBe(3);
    for (const p of way.slice(0, 2)) expect(Math.abs(p.x)).toBe(78);
    expect(onRoad(0, 25).z).toBe(33);
  });
});

describe('police', () => {
  it('drive up, get out and arrest someone who just stands there', async () => {
    const { sim, player, run, traffic } = await trafficScene({ feet: STREET });
    const { police } = sim;
    run(0.5);
    police.report('assault', player.feet);
    let cars = 0;
    let officers = 0;
    let through = 0;
    let busted = 0;
    let free = false;
    run(70, () => {
      if (free) return;
      cars = Math.max(cars, police.cars.length);
      officers = Math.max(officers, police.officers.filter((o) => o.active).length);
      for (const c of traffic.patrols) if (c.state !== 'off' && Math.abs(c.position.x) < 64 && Math.abs(c.position.z) < 22) through++;
      if (police.busted > 0) busted++;
      if (police.released) free = true;
    });
    expect(cars).toBe(2);
    expect(officers).toBeGreaterThan(0);
    expect(through).toBe(0);
    expect(busted).toBeGreaterThan(60);
    expect(free).toBe(true);
    expect(player.feet.x).toBeLessThan(-55);
    expect(police.stars).toBe(0);
  }, 60000);

  it('get someone out of a car that has stopped', async () => {
    const { sim, player, car, run, pedals } = await trafficScene({ car: [20, 33, Math.PI / 2], feet: STREET });
    sim.driving = true;
    player.hide();
    car.driver = pedals;
    sim.police.report('theft', car.position, car.ride);
    let pulled = false;
    run(60, () => { if (!sim.driving) pulled = true; });
    expect(pulled).toBe(true);
  }, 60000);

  it('shoot from three stars, and miss some of the time', async () => {
    const { sim, player, run } = await trafficScene({ feet: STREET });
    run(0.3);
    sim.police.report('hit an officer', player.feet);
    let shots = 0;
    let hits = 0;
    let lowest = 1;
    run(45, () => {
      for (const s of sim.police.shots) {
        shots++;
        if (s.hit === 'player') hits++;
      }
      lowest = Math.min(lowest, player.health);
      if (sim.police.stars > 0) player.health = Math.max(player.health, 0.3); // tough, so the count is worth something
    });
    expect(shots).toBeGreaterThan(8);
    expect(hits).toBeGreaterThan(2);
    expect(hits).toBeLessThan(shots * 0.9);
    expect(lowest).toBeLessThan(0.8);
  }, 60000);

  it('lose someone who gets out of sight, search, give up and leave', async () => {
    const { sim, player, run } = await trafficScene({ feet: STREET });
    run(0.3);
    sim.police.report('assault', player.feet);
    run(9);
    player.placeAt(new Vector3(0, 0.2, 2)); // the yard behind the buildings
    let searched = false;
    let calm = -1;
    let t = 0;
    run(80, () => {
      t += 1 / 60;
      searched ||= sim.police.wanted.searching;
      if (calm < 0 && sim.police.stars === 0) calm = t;
    });
    expect(searched).toBe(true);
    expect(calm).toBeGreaterThan(12);
    expect(calm).toBeLessThan(60);
    run(60);
    expect(sim.police.cars.length).toBe(0);
    expect(sim.police.officers.some((o) => o.active)).toBe(false);
  }, 90000);

  it('only hear of a stolen car if somebody saw it', async () => {
    const steal = async (watched: boolean) => {
      const scene = await trafficScene({ size: 0 });
      const { sim, player, traffic, pedals, run } = scene;
      for (const p of sim.everyone) p.vanish();
      sim.shops.length = 0; // nobody behind a counter to look out of the window
      const target = traffic.cars.find((c) => c.home && c.position.z > 25)!;
      player.placeAt(new Vector3(target.position.x, 0.2, target.position.z - 1.7));
      run(0.2);
      if (watched) sim.crowd.all[0]!.appear(3, new Vector3(target.position.x + 7, 0.2, 25));
      sim.enter(pedals);
      run(2);
      expect(sim.driving).toBe(true);
      return sim.police.stars;
    };
    expect(await steal(false)).toBe(0);
    expect(await steal(true)).toBe(1);
  }, 30000);

  it('do not take kindly to being punched', async () => {
    const { sim, player, run } = await trafficScene({ feet: STREET });
    run(0.3);
    sim.police.report('assault', player.feet);
    let punched = false;
    run(40, () => {
      const o = sim.police.officers.find((q) => q.able && q.body.feet.distanceTo(player.feet) < 1.3);
      if (!o || punched) return;
      player.heading = Math.atan2(o.body.feet.x - player.feet.x, o.body.feet.z - player.feet.z);
      player.punch();
      if (sim.police.stars >= 3) punched = true;
    });
    expect(punched).toBe(true);
  }, 60000);

  it('always hear where the player is: roughly at one star, exactly at five', () => {
    const off = (stars: number) => {
      const w = new Wanted();
      for (let i = 0; i < stars; i++) w.report('other', new Vector3());
      const at = new Vector3(300, 0, 40);
      let worst = 0;
      for (let i = 0; i < 60 * 18 && w.stars > 0; i++) {
        w.hide(at);
        if (i > 60 * 12.5) worst = Math.max(worst, w.last.distanceTo(at));
      }
      return worst;
    };
    expect(off(1)).toBeLessThan(23);
    expect(off(1)).toBeGreaterThan(8);
    expect(off(3)).toBeLessThan(off(1) / 2);
    expect(off(5)).toBeLessThan(0.1);
  });

  it('send the special unit and helicopters at five stars, and they find the player anywhere', async () => {
    const { sim, player, run } = await trafficScene({ feet: STREET });
    const { police } = sim;
    run(0.3);
    for (let i = 0; i < 5; i++) police.report('other', player.feet);
    let [swat, copters, seen, shots] = [0, 0, 0, 0];
    run(55, () => {
      player.health = 1;
      police.wanted.stars = 5;
      swat = Math.max(swat, police.officers.filter((o) => o.active && o.swat).length);
      copters = Math.max(copters, police.helicopters.filter((h) => h.state === 'flying').length);
      if (police.helicopters.some((h) => h.sees)) seen++;
      shots += police.shots.filter((s) => s.from.y > 30).length;
      if (police.busted) police.busted = 0;
    });
    expect(copters).toBe(2);
    expect(swat).toBeGreaterThan(3);
    expect(seen).toBeGreaterThan(600);
    expect(shots).toBeGreaterThan(15);
    police.helicopters[0]!.hurt(2);
    let blasts = 0;
    run(9, () => { blasts += sim.blasts.length; });
    expect(police.helicopters[0]!.state).toBe('wreck');
    expect(blasts).toBeGreaterThan(0);
  }, 90000);

  it('get help from people who know the face, the more stars the further', async () => {
    const notices = async (stars: number, away: number) => {
      const { sim, player, run } = await trafficScene({ size: 0, feet: STREET });
      for (const p of sim.crowd.all) p.vanish();
      const p = sim.crowd.all[0]!;
      p.appear(24, new Vector3(player.feet.x + away, 0.2, 25));
      p.body.heading = -Math.PI / 2;
      Object.assign(sim.crowd.errands[0]!, { pause: 0, lane: 25, way: -1 });
      for (let i = 0; i < stars; i++) sim.police.report('other', player.feet);
      run(0.6);
      return p.state;
    };
    expect(await notices(1, 18)).toBe('walk');
    expect(await notices(1, 5)).toBe('look');
    expect(await notices(5, 18)).toBe('flee');
  }, 20000);
});
