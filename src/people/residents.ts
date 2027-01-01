import { Vector3 } from 'three';
import { squareAt, type Square } from '../nav/navmesh';
import { overWater } from '../world/places';
import { Random } from '../world/random';
import { RINGS, builtUp, inward, lengthOf, spotAlong, type Ring } from './rings';

/** Someone who lives in the city whether the player is there or not. */
export interface Resident {
  /** Where they are, or were when the player last left them. */
  at: Vector3;
  /** Their looks and temper. Given to them the first time they are seen, and theirs from then on. */
  face: number | null;
  ring: Ring;
  lane: number;
  way: number;
  pace: number;
  /** Somewhere to stand, for those who aren't walking: which way they look, and whether they talk to someone. */
  stay: { x: number; z: number; heading: number; talks: boolean } | null;
  /** Who is playing them right now, as an index into the crowd, or -1. */
  played: number;
  /** When someone new takes their place, on the crowd's clock. */
  back: number;
}

const APART = 15; // metres of sidewalk for every person

/** Everybody in the city, by the square of the map they are in. The same people every time. */
export class Residents {
  readonly all: Resident[] = [];
  private squares = new Map<string, Resident[]>();

  constructor() {
    const rnd = new Random(8336); // people per square kilometre don't matter here; there are always enough
    const at = new Vector3();
    for (const ring of RINGS) {
      const middle = (ring.lanes[0] + ring.lanes[1]) / 2;
      const round = lengthOf(ring, middle);
      for (let s = rnd.range(0, APART); s < round; s += APART * rnd.range(0.6, 1.4)) {
        const inset = rnd.range(...ring.lanes);
        spotAlong(ring, s, inset, at);
        if (!builtUp(at.x, at.z) || (overWater(at.x, at.z))) continue;
        const jogs = ring.kind === 'water' && rnd.chance(0.35);
        const person = (): Resident => ({
          at: at.clone(), face: null, ring, lane: ring.d - inset, way: rnd.chance(0.5) ? 1 : -1, pace: jogs ? rnd.range(1.5, 1.9) : rnd.range(0.58, 0.78),
          stay: null, played: -1, back: 0,
        });
        const idle = jogs ? 1 : rnd.range(0, 1);
        if (idle < 0.12) {
          // Two who have met on the street.
          const [a, b] = [person(), person()];
          const facing = rnd.range(0, Math.PI * 2);
          const [x, z] = [Math.sin(facing) * 0.55, Math.cos(facing) * 0.55];
          a.at.x -= x;
          a.at.z -= z;
          b.at.x += x;
          b.at.z += z;
          a.stay = { x: a.at.x, z: a.at.z, heading: facing, talks: true };
          b.stay = { x: b.at.x, z: b.at.z, heading: facing + Math.PI, talks: true };
          this.all.push(a, b);
        } else {
          const one = person();
          // Waiting for someone, or looking: at the shops, or at the water.
          if (idle < 0.22) one.stay = { x: at.x, z: at.z, heading: inward(ring, at.x, at.z, inset) + (ring.kind === 'water' || rnd.chance(0.6) ? Math.PI : 0), talks: false };
          this.all.push(one);
        }
      }
    }
    for (const r of this.all) this.list(squareAt(r.at.x, r.at.z)).push(r);
  }

  private list({ tx, tz }: Square): Resident[] {
    const key = `${tx},${tz}`;
    let l = this.squares.get(key);
    if (!l) this.squares.set(key, (l = []));
    return l;
  }

  /** They have moved on: keep the lists right. */
  moved(r: Resident, to: Vector3): void {
    const [a, b] = [squareAt(r.at.x, r.at.z), squareAt(to.x, to.z)];
    r.at.copy(to);
    if (a.tx === b.tx && a.tz === b.tz) return;
    const old = this.list(a);
    old.splice(old.indexOf(r), 1);
    this.list(b).push(r);
  }

  /** Everyone in the squares around a place, as far as people can find their way there already. */
  *near(x: number, z: number, knows: (at: Square) => boolean): Generator<Resident> {
    const { tx, tz } = squareAt(x, z);
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
      const at = { tx: tx + i, tz: tz + j };
      if (knows(at)) yield* this.squares.get(`${at.tx},${at.tz}`) ?? [];
    }
  }
}
