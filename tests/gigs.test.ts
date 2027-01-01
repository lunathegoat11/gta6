import { describe, expect, it } from 'vitest';
import { Gigs, LIST, PACKAGES, RACES, type City } from '../src/life/gigs';
import { GARAGE, HOSPITAL, overWater } from '../src/world/places';
import type { CarKind } from '../src/vehicle/ride';
import { trafficScene } from './trafficScene';

class Pretend implements City {
  pos = { x: 0, y: 0, z: 33 };
  kind: CarKind | null = 'ambulance';
  v = 0;
  bad = false;
  cash = 0;
  there = true;
  runs: { x: number; z: number; health: number } | null = null;
  results: { ok: boolean; title: string }[] = [];
  at() { return this.pos; }
  driving() { return this.kind; }
  speed() { return this.v; }
  condition() { return 1; }
  trouble() { return this.bad; }
  stand() { this.there = true; }
  waiting() { return this.there; }
  board() {}
  alight() {}
  dismiss() {}
  flee() { this.runs = { x: 90, z: 0, health: 1 }; return true; }
  outlaw() { return this.runs; }
  pardon() { this.runs = null; }
  pay(n: number) { this.cash += n; }
  say() {}
  announce() {}
  result(ok: boolean, title: string) { this.results.push({ ok, title }); }
  honest() {}
  sound() {}
}
const begin = (kind: CarKind) => {
  const c = new Pretend();
  c.kind = kind;
  const g = new Gigs(c, () => 0.4);
  const go = (to: { x: number; z: number }) => { c.pos = { x: to.x, y: 0, z: to.z }; g.tick(0.1); };
  const wait = (s: number) => { for (let i = 0; i < s * 10; i++) g.tick(0.1); };
  return { c, g, go, wait };
};

describe('side jobs', () => {
  it('a paramedic brings people to the hospital, more of them each level, and the clock runs', () => {
    const { c, g, go, wait } = begin('ambulance');
    expect(g.offer()?.gig).toBe('paramedic');
    expect(g.start('paramedic')).toBe(true);
    go(g.goal!);
    go({ x: HOSPITAL.x, z: HOSPITAL.z - 2.5 });
    const first = c.cash;
    expect(first).toBeGreaterThan(100);
    wait(5);
    expect(g.level).toBe(2);
    for (let i = 0; i < 2; i++) {
      go(g.goal!);
      go({ x: HOSPITAL.x, z: HOSPITAL.z - 2.5 });
    }
    wait(5);
    expect(g.level).toBe(3);
    wait(400);
    expect(g.gig).toBe(null);
    expect(c.results[0]!.ok).toBe(true);
  });

  it('a getaway car is one level, not seventy', () => {
    const { c, g, wait } = begin('police');
    g.start('vigilante');
    expect(g.goal).toBeNull();
    g.tick(0.1);
    expect(g.goal!.x).toBe(90);
    c.runs = null;
    wait(3);
    expect(g.level).toBe(1);
    expect(c.cash).toBe(400);
    wait(2);
    expect(g.level).toBe(2);
    c.bad = true;
    g.tick(0.1);
    expect(g.gig).toBe(null);
  });

  it('a race counts down, wants every gate in order, and remembers the best time', () => {
    for (const race of RACES) {
      const { c, g, go, wait } = begin('sport');
      c.pos = { x: race.start.x, y: 0, z: race.start.z };
      expect(g.raceHere()).toBe(race);
      expect(g.start('race', race)).toBe(true);
      expect(g.held).toBe(true);
      go(race.gates[1]!);
      wait(4);
      expect(g.goal).toBe(race.gates[0]);
      for (const gate of race.gates) go(gate);
      expect(g.gig).toBe(null);
      expect(g.best[race.name]).toBeGreaterThan(0);
      expect(c.cash).toBe(race.pays * 1.5);
    }
  });

  it('gates, packages and starts lie where one can get to', () => {
    for (const p of [...PACKAGES, ...RACES.map((r) => r.start)]) if (!('y' in p)) expect(overWater(p.x, p.z), `${p.x}, ${p.z}`).toBe(false);
    for (const r of RACES) for (let i = 1; i < r.gates.length; i++) expect(Math.hypot(r.gates[i]!.x - r.gates[i - 1]!.x, r.gates[i]!.z - r.gates[i - 1]!.z)).toBeLessThan(170);
  });

  it('the list pays once for each car, and the save keeps it all', () => {
    const { c, g, go } = begin('sport');
    for (const { kind } of LIST) g.sell(kind, 1);
    const all = c.cash;
    expect(g.price('sport', 1)).toBe(null);
    for (const p of PACKAGES) go(p.y ? { ...p } : p);
    expect(c.cash).toBeGreaterThan(all);
    const again = new Gigs(new Pretend());
    again.unpack(JSON.parse(JSON.stringify(g.pack())));
    expect(again.sold.size).toBe(LIST.length);
    expect(again.found.size).toBe(g.found.size);
  });
});

describe('the garage', () => {
  it('has a way in that no tree, lamp or wall blocks', async () => {
    const { car, run, pedals, sim } = await trafficScene({ size: 0, car: [GARAGE.x, -34, Math.PI], driving: true });
    for (const p of sim.crowd.all) p.vanish();
    car.driver = pedals;
    pedals.throttle = 0.5;
    run(6, () => { if (car.position.z < -47) { pedals.throttle = 0; pedals.handbrake = true; } });
    expect(car.position.z).toBeLessThan(-46);
    expect(car.position.z).toBeGreaterThan(GARAGE.front - GARAGE.deep);
    expect(car.health).toBeGreaterThan(0.97);
  });

  it('keeps the car that was handed over, and gives the player their own', async () => {
    const { sim, player } = await trafficScene({ size: 0, driving: true });
    sim.surrender();
    expect(sim.driving).toBe(false);
    expect(player.feet.z).toBeGreaterThan(GARAGE.front);
    expect(sim.car.ride.kind).toBe('coupe');
    expect(sim.summon()).toBe(true);
    expect(sim.car.position.distanceTo(player.feet)).toBeLessThan(62);
  });
});
