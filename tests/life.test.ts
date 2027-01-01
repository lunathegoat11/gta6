import { describe, expect, it } from 'vitest';
import { Living, RENT } from '../src/life/home';
import { PLACES, Work, type Place, type Street } from '../src/life/work';
import { overWater } from '../src/world/places';
import { trafficScene } from './trafficScene';

class Pretend implements Street {
  pos = { x: 0, z: 30 };
  ride: 'taxi' | 'car' | null = 'taxi';
  v = 0;
  bump = 0;
  bad = false;
  there = true;
  seat = false;
  cash = 0;
  good = 0;
  said: string[] = [];
  at() { return this.pos; }
  riding() { return this.ride; }
  speed() { return this.v; }
  knock() { const b = this.bump; this.bump = 0; return b; }
  trouble() { return this.bad; }
  stand() { this.there = true; }
  waiting() { return this.there; }
  board() { this.seat = true; }
  alight() { this.seat = false; }
  dismiss() { this.seat = false; }
  pay(n: number) { this.cash += n; }
  say(t: string) { this.said.push(t); }
  honest() { this.good++; }
}
const begin = (job: 'taxi' | 'courier') => {
  const s = new Pretend();
  let n = 0;
  const w = new Work(s, () => (n = (n + 0.37) % 1));
  if (job === 'courier') s.ride = null;
  expect(w.start(job)).toBe(true);
  const go = (p: Place) => { s.pos = { x: p.x, z: p.z }; w.tick(0.1); };
  return { s, w, go };
};

describe('driving a taxi', () => {
  it('picks people up, brings them where they want and pays more for a calm ride', () => {
    const fares = [0, 6].map((bump) => {
      const { s, w, go } = begin('taxi');
      go(w.stop!);
      expect(w.aboard).toBe(true);
      expect(s.seat).toBe(true);
      s.bump = bump;
      w.tick(0.1);
      go(w.stop!);
      expect(w.aboard).toBe(false);
      expect(s.good).toBe(1);
      return s.cash;
    });
    expect(fares[0]).toBeGreaterThan(fares[1]! * 1.15);
    expect(fares[1]).toBeGreaterThan(10);
  });

  it('stops for nobody at speed, and ends with the police, a wild ride or a walk', () => {
    const { s, w, go } = begin('taxi');
    s.v = 9;
    go(w.stop!);
    expect(w.aboard).toBe(false);
    s.v = 0;
    w.tick(0.1);
    for (let i = 0; i < 4; i++) { s.bump = 9; w.tick(0.1); }
    expect(w.job).toBe(null);
    const two = begin('taxi');
    two.go(two.w.stop!);
    two.s.ride = null;
    two.w.tick(7);
    expect(two.w.job).toBe(null);
    const three = begin('taxi');
    three.s.bad = true;
    three.w.tick(0.1);
    expect(three.w.job).toBe(null);
    expect(three.w.start('taxi')).toBe(false);
  });
});

describe('delivering food', () => {
  it('is three stops on foot against the clock', () => {
    const { s, w, go } = begin('courier');
    for (let i = 0; i < 3; i++) {
      expect(w.stop!.far).toBeFalsy();
      go(w.stop!);
    }
    expect(w.job).toBe(null);
    expect(w.done).toBe(3);
    expect(s.cash).toBe(w.earned);
    expect(s.cash).toBeGreaterThan(60);
    const late = begin('courier');
    late.w.tick(200);
    expect(late.w.job).toBe(null);
    expect(late.s.cash).toBe(0);
  });
});

describe('places', () => {
  it('have solid ground and room for someone to stand', async () => {
    for (const p of PLACES) expect(overWater(p.x, p.z), p.name).toBe(false);
    const { sim, run } = await trafficScene({ size: 0 });
    for (const p of PLACES) {
      sim.standFare(p);
      run(1.5);
      const { feet } = sim.fare.body;
      expect(Math.hypot(feet.x - p.x, feet.z - p.z), p.name).toBeLessThan(0.5);
      expect(Math.abs(feet.y), p.name).toBeLessThan(0.3);
      expect(sim.fareWaits).toBe(true);
    }
  }, 30000);
});

describe('living', () => {
  it('asks nothing of those who never settled down, and food and sleep of those who did', () => {
    const l = new Living();
    l.tick(10000, true);
    expect([l.food, l.energy]).toEqual([1, 1]);
    l.move();
    for (let i = 0; i < 2100; i++) l.tick(1, false);
    expect(l.heals).toBe(false);
    expect(l.runs).toBe(false);
    l.eat(0.5);
    const { cash } = l.sleep(1000);
    expect(cash).toBe(1000 - RENT.day);
    expect(l.runs && l.heals).toBe(true);
  });

  it('loses the flat after some days without rent', () => {
    const l = new Living();
    l.move();
    for (let i = 0; i < 3; i++) expect(l.sleep(0).cash).toBe(0);
    expect(l.home).toBe(true);
    expect(l.sleep(0).news).toMatch(/locks/);
    expect(l.home).toBe(false);
    const back = new Living();
    back.unpack({ ...l.pack(4), food: Number.NaN });
    expect(back.day).toBe(5);
    expect(back.food).toBe(1);
  });
});
