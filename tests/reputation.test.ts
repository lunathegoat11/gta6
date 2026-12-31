import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { IRREDEEMABLE, Reputation } from '../src/player/reputation';
import { Player } from '../src/player/player';
import { trafficScene } from './trafficScene';

const wait = (r: Reputation, minutes: number) => { for (let i = 0; i < minutes * 3600; i++) r.tick(); };

describe('reputation', () => {
  it('sinks with every deed and mends with time, until it is beyond mending', () => {
    const r = new Reputation();
    expect(r.name).toBe('Clean');
    r.did('theft');
    r.did('assault');
    expect(r.name).toBe('Troublemaker');
    wait(r, 3);
    expect(r.name).toBe('Clean');
    for (let i = 0; i < 13; i++) r.did('killing');
    expect(r.name).toBe('Irredeemable');
    expect(r.kills).toBe(13);
    wait(r, 60);
    expect(r.level).toBe(IRREDEEMABLE);
  });
});

describe('wounds', () => {
  it('sit where the bullet came in, whichever way they face, and are gone once healed', async () => {
    const { world } = await trafficScene({ size: 0 });
    const p = new Player(world, new Vector3(5, 0.2, 25));
    for (const heading of [0, 1.2, -2.4]) {
      p.heading = heading;
      // In the chest, from in front.
      p.wound(new Vector3(5 + Math.sin(heading) * 0.2, 1.5, 25 + Math.cos(heading) * 0.2), 0.1);
      const w = p.wounds[p.wounds.length - 1]!;
      expect(w.z).toBeGreaterThan(0.1);
      expect(Math.abs(w.x)).toBeLessThan(0.02);
    }
    p.health = 0.97;
    for (let i = 0; i < 60 * 9; i++) p.recover();
    expect(p.wounds).toHaveLength(0);
  });
});
