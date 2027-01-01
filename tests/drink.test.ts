import { describe, expect, it } from 'vitest';
import { Drink, ENOUGH } from '../src/player/drink';

const wait = (d: Drink, seconds: number, moving = false) => {
  const seen: string[] = [];
  for (let i = 0; i < seconds * 60; i++) {
    const what = d.update(1 / 60, moving);
    if (what) seen.push(what);
  }
  return seen;
};

describe('drinking', () => {
  it('takes a while to be felt, and wears off', () => {
    const d = new Drink();
    d.have(0.3);
    expect(d.level).toBe(0);
    wait(d, 1);
    expect(d.level).toBeLessThan(0.15);
    wait(d, 3);
    expect(d.level).toBeGreaterThan(0.25);
    expect(d.name).toBe('Tipsy');
    wait(d, 40);
    expect(d.name).toBe('');
  });

  it('makes people stumble, and too much of it puts them to sleep', () => {
    const d = new Drink();
    for (let i = 0; i < 3; i++) d.have(0.24);
    expect(wait(d, 20, true)).toContain('trips');
    d.have(0.5);
    expect(wait(d, 10)).toContain('out');
    expect(d.level).toBe(0);
  });

  it('is helped by water, and the bartender counts glasses that have yet to arrive', () => {
    const d = new Drink();
    d.have(0.48);
    d.have(0.48);
    expect(d.had).toBeGreaterThan(ENOUGH);
    const before = d.had;
    d.have(-0.5);
    expect(d.had).toBeLessThan(before);
  });
});
