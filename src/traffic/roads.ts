import { CatmullRomCurve3, Vector3 } from 'three';
import { AVENUE_X, STREET_Z } from '../world/grid';
import { BRIDGE, BROOKLYN, HIGHWAY, HIGHWAY_LANES, bridgeHalf } from '../world/places';
import type { Signal } from './signals';

/** A place on a road and the direction of travel there. */
export interface Spot { x: number; z: number; dx: number; dz: number }

const STEP = 1; // metres between stored points

/** A path cars drive along: a lane between two crossings, or the way across one. */
export class Track {
  readonly length: number;
  readonly exits: Track[] = [];
  /** Parallel lanes, for changing between them. Crossings have none. */
  left: Track | null = null;
  right: Track | null = null;
  /** The light at the far end, if there is one. */
  signal: Signal | null = null;
  avenue = false;
  private xs: number[] = [];
  private zs: number[] = [];
  private step: number;

  constructor(readonly kind: 'lane' | 'straight' | 'turn', readonly limit: number, curve: (t: number) => [number, number]) {
    // Walk the curve finely, then keep points at even distances so a distance maps straight to an index.
    const fine: [number, number][] = [];
    for (let i = 0; i <= 400; i++) fine.push(curve(i / 400));
    const run = [0];
    for (let i = 1; i < fine.length; i++) {
      run.push(run[i - 1]! + Math.hypot(fine[i]![0] - fine[i - 1]![0], fine[i]![1] - fine[i - 1]![1]));
    }
    this.length = run[run.length - 1]!;
    const pieces = Math.max(1, Math.round(this.length / STEP));
    this.step = this.length / pieces;
    for (let i = 0, j = 0; i <= pieces; i++) {
      const want = i * this.step;
      while (j < run.length - 2 && run[j + 1]! < want) j++;
      const f = (want - run[j]!) / (run[j + 1]! - run[j]!);
      this.xs.push(fine[j]![0] + (fine[j + 1]![0] - fine[j]![0]) * f);
      this.zs.push(fine[j]![1] + (fine[j + 1]![1] - fine[j]![1]) * f);
    }
  }

  /** The spot s metres along. Before the start and past the end the track carries on straight. */
  at(s: number, out: Spot): Spot {
    const i = Math.max(0, Math.min(this.xs.length - 2, Math.floor(s / this.step)));
    const f = s / this.step - i;
    const dx = this.xs[i + 1]! - this.xs[i]!;
    const dz = this.zs[i + 1]! - this.zs[i]!;
    out.x = this.xs[i]! + dx * f;
    out.z = this.zs[i]! + dz * f;
    out.dx = dx / this.step;
    out.dz = dz / this.step;
    return out;
  }

  /** How far along the point nearest to (x, z) is, looking outward from a first guess. */
  nearest(x: number, z: number, guess: number): number {
    const last = this.xs.length - 1;
    const far = (i: number) => (this.xs[i]! - x) ** 2 + (this.zs[i]! - z) ** 2;
    let i = Math.max(0, Math.min(last, Math.round(guess / this.step)));
    while (i < last && far(i + 1) < far(i)) i++;
    while (i > 0 && far(i - 1) < far(i)) i--;
    const spot = this.at(i * this.step, scratch);
    return i * this.step + (x - spot.x) * spot.dx + (z - spot.z) * spot.dz;
  }
}

const scratch: Spot = { x: 0, z: 0, dx: 0, dz: 0 };

export interface Crossing { x: number; z: number; signal: Signal | null }

const AVENUE_SPEED = 13.5; // 30 mph
const STREET_SPEED = 9.5; // 21 mph
const TURN_SPEED = 5.5;
/** From the middle of a crossing back to the stop line. */
export const STOP_ON_AVENUE = 10;
export const STOP_ON_STREET = 13;
const OUTER_Z = STREET_Z + 66;

/** Distances from the middle of the road to each lane, leftmost first. */
const AVENUE_LANES = [4.2, 0, -4.2];
/** The side streets around the block have parked cars on the left, so both lanes sit further right. */
const STREET_LANES = [1, -3];
const OUTER_LANES = [3.1, 0, -3.1];

/**
 * All roads are one-way, as most of Manhattan's are: north on the east avenue, south on the west one,
 * and streets that join them into a circuit running counterclockwise around the block. Every turn is
 * a left from the left lane, so nobody has to cut across oncoming traffic.
 */
export function layOutRoads(signals: Signal[]): { lanes: Track[]; tracks: Track[]; highway: Track[]; loops: Track[] } {
  const lanes: Track[] = [];
  const tracks: Track[] = [];
  const signalAt = (x: number, z: number) => signals.find((s) => s.x === x && s.z === z) ?? null;

  /** Parallel lanes from one crossing to the next, leftmost first. */
  const road = (x0: number, z0: number, x1: number, z1: number, offsets: number[]): Track[] => {
    const span = Math.hypot(x1 - x0, z1 - z0);
    const dx = (x1 - x0) / span;
    const dz = (z1 - z0) / span;
    const avenue = dx === 0;
    const gap = avenue ? STOP_ON_AVENUE : STOP_ON_STREET;
    const made = offsets.map((side) => {
      // Left of the direction (dx, dz) is (dz, -dx).
      const track = new Track('lane', avenue ? AVENUE_SPEED : STREET_SPEED, (t) => {
        const along = gap + (span - 2 * gap) * t;
        return [x0 + dx * along + dz * side, z0 + dz * along - dx * side];
      });
      track.avenue = avenue;
      track.signal = signalAt(x1, z1);
      return track;
    });
    made.forEach((t, i) => {
      t.left = made[i - 1] ?? null;
      t.right = made[i + 1] ?? null;
    });
    lanes.push(...made);
    tracks.push(...made);
    return made;
  };

  const join = (from: Track, to: Track): void => {
    const a = from.at(from.length, { x: 0, z: 0, dx: 0, dz: 0 });
    const b = to.at(0, { x: 0, z: 0, dx: 0, dz: 0 });
    const turning = Math.abs(a.dx * b.dx + a.dz * b.dz) < 0.5;
    // The corner of a turn is where the two lanes would meet if both were extended.
    const cx = turning ? (a.dx ? b.x : a.x) : (a.x + b.x) / 2;
    const cz = turning ? (a.dx ? a.z : b.z) : (a.z + b.z) / 2;
    const link = new Track(turning ? 'turn' : 'straight', turning ? TURN_SPEED : from.limit, (t) => [
      (1 - t) ** 2 * a.x + 2 * t * (1 - t) * cx + t * t * b.x,
      (1 - t) ** 2 * a.z + 2 * t * (1 - t) * cz + t * t * b.z,
    ]);
    link.exits.push(to);
    from.exits.push(link);
    tracks.push(link);
  };

  // side 1 is the east half of the circuit and -1 the west half, which mirrors it.
  const half = (side: number) => {
    const x = side * AVENUE_X;
    const [a, b, c, d] = [side * OUTER_Z, side * STREET_Z, -side * STREET_Z, -side * OUTER_Z];
    return {
      avenue: [road(x, a, x, b, AVENUE_LANES), road(x, b, x, c, AVENUE_LANES), road(x, c, x, d, AVENUE_LANES)],
      /** Leaves this avenue at its second crossing. */
      near: road(x, c, -x, c, STREET_LANES),
      /** Leaves it at the end. */
      outer: road(x, d, -x, d, OUTER_LANES),
    };
  };
  const east = half(1);
  const west = half(-1);
  for (const [here, there] of [[east, west], [west, east]] as const) {
    const [first, second, third] = here.avenue as [Track[], Track[], Track[]];
    first.forEach((lane, i) => join(lane, second[i]!));
    second.forEach((lane, i) => join(lane, third[i]!));
    for (const lane of here.near) join(second[0]!, lane); // only the left lane turns here
    third.forEach((lane, i) => join(lane, here.outer[i]!)); // the avenue ends, so everyone turns
    here.outer.forEach((lane, i) => join(lane, there.avenue[0]![i]!));
    join(here.near[0]!, there.avenue[1]![0]!);
    join(here.near[1]!, there.avenue[1]![1]!);
    if (here === east) join(here.near[1]!, there.avenue[1]![2]!);
  }

  // The street south of the block carries on over the bridge. Traffic keeps right there, one lane each way.
  const { z } = BRIDGE;
  const [near, far] = [AVENUE_X + STOP_ON_STREET, BROOKLYN.loop - 15];
  /** Lanes move apart to pass through the two arches of each tower. */
  const aside = (x: number) => 2.5 + (1.45 * (bridgeHalf(x) - BRIDGE.narrow)) / (BRIDGE.wide - BRIDGE.narrow);
  const out = new Track('lane', AVENUE_SPEED, (t) => { const x = near + (far - near) * t; return [x, z + aside(x)]; });
  const home = new Track('lane', AVENUE_SPEED, (t) => { const x = far + (near - far) * t; return [x, z - aside(x)]; });
  home.signal = signalAt(AVENUE_X, z);
  lanes.push(out, home);
  tracks.push(out, home);
  join(west.near[1]!, out);
  join(east.avenue[0]![2]!, out);
  join(home, east.avenue[1]![2]!);
  // Around the island at the far end.
  const middle = BROOKLYN.loop - 1;
  const around = new CatmullRomCurve3([
    [far, 2.5], [far + 4, 3.2], [far + 8.5, 5.8], [middle, 6.8], [middle + 4.8, 4.8], [middle + 6.8, 0],
    [middle + 4.8, -4.8], [middle, -6.8], [far + 8.5, -5.8], [far + 4, -3.2], [far, -2.5],
  ].map(([x, off]) => new Vector3(x, 0, z + off!)));
  const island = new Track('turn', TURN_SPEED + 1, (t) => { const p = around.getPoint(t); return [p.x, p.z]; });
  out.exits.push(island);
  island.exits.push(home);
  tracks.push(island);
  return { lanes, tracks, ...layOutHighway() };
}

const HIGHWAY_SPEED = 21; // 47 mph, which is what everybody does where 40 is allowed
const TUNNEL = 236; // where the lanes turn back, out of sight

/** Three lanes each way, joined out of sight in the tunnels so that the traffic never ends. */
function layOutHighway(): { highway: Track[]; loops: Track[] } {
  const carriageway = (xs: readonly number[], way: number): Track[] => {
    const made = xs.map((x, i) => new Track('lane', HIGHWAY_SPEED - i * 1.6, (t) => [x, way * TUNNEL * (2 * t - 1)]));
    made.forEach((t, i) => {
      t.avenue = true;
      t.left = made[i - 1] ?? null;
      t.right = made[i + 1] ?? null;
    });
    return made;
  };
  const south = carriageway(HIGHWAY_LANES.south, 1);
  const north = carriageway(HIGHWAY_LANES.north, -1);
  const loops: Track[] = [];
  for (const [from, to, end] of [[south, north, 1], [north, south, -1]] as const) from.forEach((lane, i) => {
    const r = Math.abs(HIGHWAY_LANES.south[i]! - HIGHWAY.x);
    const turn = new Track('turn', 6 + i * 1.5, (t) => [HIGHWAY.x - end * r * Math.cos(t * Math.PI), end * (TUNNEL + r * Math.sin(t * Math.PI))]);
    turn.exits.push(to[i]!);
    lane.exits.push(turn);
    loops.push(turn);
  });
  return { highway: [...south, ...north], loops };
}
