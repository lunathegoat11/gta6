import { describe, expect, it } from 'vitest';
import { layOutRoads, type Spot, type Track } from '../src/traffic/roads';
import { createSignals } from '../src/traffic/signals';

const signals = createSignals();
const { lanes, tracks } = layOutRoads(signals);
const spot = (): Spot => ({ x: 0, z: 0, dx: 0, dz: 0 });

describe('roads', () => {
  it('never dead-ends, and every lane can be reached from every other', () => {
    for (const from of lanes) {
      const seen = new Set<Track>([from]);
      const open = [from];
      while (open.length) {
        const t = open.pop()!;
        expect(t.exits.length).toBeGreaterThan(0);
        for (const next of [...t.exits, t.left, t.right]) {
          if (next && !seen.has(next)) {
            seen.add(next);
            open.push(next);
          }
        }
      }
      expect(seen.size).toBe(tracks.length);
    }
  });

  it('joins up without jumps or kinks', () => {
    for (const t of tracks) for (const next of t.exits) {
      const a = t.at(t.length, spot());
      const b = next.at(0, spot());
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.05);
      expect(a.dx * b.dx + a.dz * b.dz).toBeGreaterThan(0.97);
    }
  });

  it('finds the nearest point on a track', () => {
    for (const t of tracks) for (const f of [0.1, 0.5, 0.9]) {
      const p = t.at(t.length * f, spot());
      const beside = t.nearest(p.x + p.dz * 0.5, p.z - p.dx * 0.5, t.length * f + 6);
      expect(Math.abs(beside - t.length * f)).toBeLessThan(0.4);
    }
  });
});

describe('signals', () => {
  it('never let both roads go at once, and give each a turn', () => {
    for (const s of signals) {
      const seen = new Set<string>();
      for (let i = 0; i < 60 * 30; i++) {
        s.tick();
        const pair = [s.light(true), s.light(false)];
        expect(pair).toContain('red');
        pair.forEach((light, road) => seen.add(road + light));
      }
      expect(seen.size).toBe(6);
    }
  });
});
