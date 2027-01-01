import { Color } from 'three';
import { DOOR } from '../life/home';
import type { BlockBuilder } from './block';
import { AVENUE, AVENUE_X, BLOCK_Z, HALF_X, HALF_Z, STREET, STREET_Z } from './grid';
import { BRICKS, FLOOR, SHOP } from './look';
import { BRIDGE, BROOKLYN, HOSPITAL, HIGHWAY, HIGHWAY_LANES, LIMITS, PIER, RIVER, bridgeHalf, bridgeHeight } from './places';
import { Random } from './random';
import { THIN } from './solids';

const CURB = 0.16;
const WHITE = 0xb9b8b0;
const YELLOW = 0xb98a1e;
const STEEL = 0x6d6a60;
const RAIL = 0x2e3a36;
const EAST = Math.PI / 2; // the way a sign faces to be read from the east
const WEST = -Math.PI / 2;
/** Cross streets south to north, and what they are called. */
const STREETS: [number, string][] = [[99, 'E 11 St'], [33, 'E 12 St'], [-33, 'E 13 St'], [-99, 'E 14 St']];
/** Brooklyn's blocks between the water and the loop, leaving room for the bridge to come down. */
const BROOKLYN_BLOCKS: [number, number][] = [[-170, -112], [-102, -44], [-34, 24], [42, 100], [110, 168]];

export interface Screen { x: number; y: number; z: number; w: number; h: number; yaw: number }

/** Everything around our block that makes it New York: river, highway, bridge, Brooklyn, skyline and signs. */
export function buildNewYork(b: BlockBuilder): void {
  const rnd = new Random(1898); // the year the five boroughs became one city
  highway(b);
  waterfront(b, rnd);
  bridge(b);
  brooklyn(b, rnd);
  skyline(b, rnd);
  streetSigns(b);
  streetLife(b);
  houstonArms(b);
  closures(b);
}

function highway(b: BlockBuilder): void {
  const line = (x: number, color: number) => b.paint.stand(x, 0, 0, 0.16, 0.02, 480, color);
  for (const s of [-1, 1]) line(HIGHWAY.x + s * 2.6, YELLOW);
  line(HIGHWAY.west + 3.2, WHITE);
  line(HIGHWAY.east - 0.2, WHITE);
  for (const lanes of Object.values(HIGHWAY_LANES)) for (const i of [0, 1]) {
    const x = (lanes[i]! + lanes[i + 1]!) / 2;
    for (let z = -234; z <= 234; z += 12) b.paint.stand(x, 0, z, 0.15, 0.02, 3.6, WHITE);
  }
  // The barrier down the middle opens where the cross streets come in.
  for (const [from, to] of [[-231, -109], [-89, 89], [109, 231]] as const) {
    for (let z = from + 1.5; z < to; z += 3) b.kit('jersey').put(HIGHWAY.x, 0, z, EAST);
    b.block(HIGHWAY.x, 0, (from + to) / 2, 0.6, 0.86, to - from);
  }
  for (const z of [-180, -130, -70, -15, 65, 130, 180]) {
    b.kit('highlamp').put(HIGHWAY.x, 0.8, z);
    for (const s of [-1, 1]) b.glows.push({ x: HIGHWAY.x + s * 3, y: 0, z, bulb: 11, size: 30 });
  }
  for (const [x, z, yaw, sign] of [
    [237.4, -60, 0, 'fdrS'], [237.4, 150, Math.PI, 'exit'], [254.4, 60, 0, 'fdrN'], [254.4, -150, 0, 'exit'],
  ] as const) {
    b.kit('gantry').put(x, 0, z);
    for (const s of [-1, 1]) b.post(x + s * 6.6, 0, z, 0.5, 7.6);
    // Southbound drivers look toward +z and read what faces -z.
    const way = x < HIGHWAY.x ? Math.PI : yaw;
    b.city.add(sign, x, 6.8, z + Math.cos(way) * 0.3, 7.4, way);
    b.boxes.add(x, 6.8, z + Math.cos(way) * 0.2, 7.5, 3.1, 0.1, 0x6a6f70);
  }
  for (const s of [-1, 1]) {
    // The road dives into a tunnel where the map ends.
    const z = s * 222;
    b.box('stone').stand(HIGHWAY.x, 6.2, z, 44, 7, 18, 0xffffff);
    for (const x of [225.5, HIGHWAY.x, 262.5]) b.box('stone').stand(x, 0, z, x === HIGHWAY.x ? 1.4 : 3, 6.3, 18, 0xffffff);
    b.boxes.stand(HIGHWAY.x, 0, s * 231.2, 40, 6.4, 0.3, 0x050506);
    b.city.add('tunnel', HIGHWAY.x - 8.6, 7.6, z - s * 9.1, 9, s > 0 ? Math.PI : 0);
    b.city.add('tunnel', HIGHWAY.x + 8.6, 7.6, z - s * 9.1, 9, s > 0 ? Math.PI : 0);
  }
}

function waterfront(b: BlockBuilder, rnd: Random): void {
  const { west } = RIVER;
  const from = HIGHWAY.east + 1;
  for (const [a, c] of [[LIMITS.north - 30, PIER.z - PIER.half], [PIER.z + PIER.half, LIMITS.south + 30]] as const) {
    const [z, long] = [(a + c) / 2, c - a];
    b.slabs.stand((from + west) / 2, 0, z, west - from, CURB, long, 0xffffff);
    b.block((from + west) / 2, 0, z, west - from, CURB, long);
    b.boxes.stand(from, 0, z, 0.3, CURB + 0.004, long, 0x77756f);
    for (const h of [0.55, 1.05]) b.boxes.stand(west - 0.35, CURB + h, z, 0.07, 0.06, long, RAIL);
    b.block(west - 0.35, CURB, z, 0.12, 1.15, long, THIN);
    for (let p = a + 1; p < c; p += 2.4) b.boxes.stand(west - 0.35, CURB, p, 0.07, 1.1, 0.07, RAIL);
    for (let p = a + 9; p < c - 4; p += 19) {
      if (Math.abs(p - BRIDGE.z) < 13) continue;
      b.tree(from + 2.2, p);
      b.kit('bench').put(west - 2, CURB, p + 8, EAST);
      b.block(west - 2, CURB, p + 8, 0.6, 0.9, 1.8);
    }
  }
  // Stone banks on both sides of the river.
  for (const x of [west - 0.4, RIVER.east + 0.4]) b.box('stone').stand(x, -4, 0, 0.9, 3.98, 1000, 0xffffff);

  const long = PIER.end - west + 4;
  const mid = PIER.end - long / 2;
  b.boxes.stand(mid, -0.5, PIER.z, long, 0.53, PIER.half * 2, 0x5a4a3a);
  for (let x = west - 3; x < PIER.end; x += 1.1) b.paint.stand(x, 0.02, PIER.z, 0.05, 0.02, PIER.half * 2, 0x2b231b);
  for (let x = west + 4; x <= PIER.end; x += 8) for (const s of [-1, 1]) {
    b.staves.stand(x, -5, PIER.z + s * (PIER.half - 0.4), 0.7, 5.9, 0.7, 0x3a2f25);
    b.block(x, 0, PIER.z + s * (PIER.half - 0.4), 0.7, 0.9, 0.7, THIN);
    b.boxes.stand(x - 4, 0, PIER.z + s * (PIER.half - 0.3), 7.3, 0.35, 0.3, 0x4a3c2e);
    b.block(x - 4, 0, PIER.z + s * (PIER.half - 0.3), 7.3, 0.35, 0.3);
  }
  b.boxes.stand(PIER.end - 0.2, 0, PIER.z, 0.3, 0.35, PIER.half * 2, 0x4a3c2e);
  b.block(PIER.end - 0.2, 0, PIER.z, 0.3, 0.35, PIER.half * 2);
  for (const [x, z, yaw] of [[280, 94.6, 0], [290, 104, 0.05], [309, 94.5, -0.04]] as const) {
    b.kit('containers').put(x, 0, z, yaw);
    b.block(x + 0.1, 0, z - 1.1, 6.6, 2.6, 5);
  }
  b.kit('foodtruck').put(266, 0.02, 104.8, Math.PI);
  b.block(266, 0, 104.8, 6, 2.8, 2.2);
  // The gate over the way in.
  for (const s of [-1, 1]) {
    b.boxes.stand(262, 0, PIER.z + s * 7.6, 0.5, 6.6, 0.5, 0x22303a);
    b.block(262, 0, PIER.z + s * 7.6, 0.5, 6.6, 0.5);
  }
  b.boxes.stand(262, 5.4, PIER.z, 0.3, 2.6, 15.6, 0x22303a);
  b.city.add('pier', 261.8, 6.7, PIER.z, 8.2, WEST);
  for (let x = 274; x < PIER.end; x += 14) {
    b.kit('highlamp').put(x, 0, PIER.z - PIER.half + 0.6, EAST, 0xffffff, 0.8, 0.7, 0.8);
    b.glows.push({ x, y: 0.02, z: PIER.z, bulb: 7.4, size: 18 });
  }
  // Boats at rest.
  for (const [x, z, yaw, size] of [[300, 150, 0.2, 1], [352, -96, 1.5, 1.5], [330, 196, 1.2, 1.2]] as const) boat(b, x, z, yaw, size, rnd);
}

/** A work boat: hull, cabin, funnel. */
function boat(b: BlockBuilder, x: number, z: number, yaw: number, k: number, rnd: Random): void {
  const at = (along: number, y: number, w: number, h: number, d: number, color: number) => {
    b.boxes.stand(x + Math.sin(yaw) * along * k, -1.8 + y * k, z + Math.cos(yaw) * along * k, w * k, h * k, d * k, color, { y: yaw });
  };
  const hull = rnd.pick([0x6e1a14, 0x14263c, 0x17181a]);
  at(0, 0, 5, 1.9, 15, hull);
  at(8.2, 0.4, 3.4, 1.7, 3, hull);
  at(0, 1.9, 5.2, 0.2, 15.2, 0xc9c5b8);
  at(1.5, 2, 3.4, 2.5, 5, 0xe2dfd6);
  at(1.9, 3.3, 3.46, 0.8, 4.4, 0x10161a);
  at(-2.4, 2, 1.1, 3.6, 1.1, 0xc4571c);
}

/** One straight piece of something between two points, as long as it needs to be. */
function beam(b: BlockBuilder, a: readonly number[], c: readonly number[], thick: number, color: number): void {
  const [dx, dy, dz] = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
  const long = Math.hypot(dx, dy, dz);
  b.cables.add((a[0]! + c[0]!) / 2, (a[1]! + c[1]!) / 2, (a[2]! + c[2]!) / 2, long, thick, thick, color, {
    y: Math.atan2(-dz, dx), z: Math.asin(dy / long),
  });
}

function bridge(b: BlockBuilder): void {
  const { z, up, top, down, land, towers } = BRIDGE;
  const stops: number[] = [];
  for (let x = up; x < top; x += 7) stops.push(x);
  for (let x = top; x < down; x += 24) stops.push(x);
  for (let x = down; x <= land; x += 7) stops.push(x);
  if (stops.at(-1) !== land) stops.push(land);
  for (let i = 1; i < stops.length; i++) {
    const [a, c] = [stops[i - 1]!, stops[i]!];
    const [ya, yc] = [bridgeHeight(a), bridgeHeight(c)];
    const [ha, hc] = [bridgeHalf(a), bridgeHalf(c)];
    const wide = Math.max(ha, hc) * 2 + 0.8;
    const long = Math.hypot(c - a, yc - ya);
    const tilt = Math.atan2(yc - ya, c - a);
    const [mx, my] = [(a + c) / 2, (ya + yc) / 2];
    // The road lies on top, so the box hangs half its thickness below.
    const [x, y] = [mx + Math.sin(tilt) * 0.5, my - Math.cos(tilt) * 0.5];
    b.box('asphalt').add(x, y, z, long + 0.04, 1, wide, 0xffffff, { z: tilt });
    b.solids.push({ shape: 'box', x, y, z, w: long + 0.1, h: 1, d: wide, layer: 1, turn: { z: tilt } });
    for (const s of [-1, 1]) {
      const yaw = Math.atan2(-s * (hc - ha), c - a);
      const side = z + (s * (ha + hc)) / 2 + s * 0.2;
      const rail = { y: yaw, z: tilt };
      b.boxes.add(mx, my + 0.45, side, long + 0.1, 0.9, 0.36, 0x8f8878, rail);
      b.boxes.add(mx, my + 1.15, side, long + 0.1, 0.08, 0.1, STEEL, rail);
      b.solids.push({ shape: 'box', x: mx, y: my + 0.6, z: side, w: long + 0.1, h: 1.2, d: 0.36, layer: 1, turn: rail });
      b.paint.add(mx, my + 0.012, z + s * ((ha + hc) / 2 - 0.5), long, 0.02, 0.14, WHITE, rail);
      // Solid stone under both ramps.
      if (c <= top || a >= 446) {
        const h = Math.max(0.1, Math.min(ya, yc) - 0.2);
        b.box('stone').stand(mx, 0, z + s * (BRIDGE.narrow + 0.2), c - a, h, 0.5, 0xffffff);
        b.block(mx, 0, z + s * (BRIDGE.narrow + 0.2), c - a, h, 0.5);
      }
    }
    for (const s of [-0.16, 0.16]) b.paint.add(mx, my + 0.012, z + s, long, 0.02, 0.12, YELLOW, { z: tilt });
  }
  // The ends of the stonework, and what holds the road up over the highway and the promenade.
  for (const x of [top, 446]) {
    b.box('stone').stand(x, 0, z, 0.8, 7.1, 14, 0xffffff);
    b.block(x, 0, z, 0.8, 7.1, 14);
  }
  for (const x of [HIGHWAY.x, 264, 434]) {
    for (const s of [-1, 1]) b.staves.stand(x, 0, z + s * 4.6, 1.1, 6.5, 1.1, 0x8d877b);
    b.boxes.stand(x, 6.2, z, 1.5, 1, 14.4, 0x8d877b);
    for (const s of [-1, 1]) b.post(x, 0, z + s * 4.6, 1.1, 6.5);
  }

  const edge = BRIDGE.wide + 0.75;
  const [west, east] = towers as [number, number];
  for (const x of towers) {
    b.kit('bridge_tower').put(x, -0.5, z);
    for (const [s, half] of [[0, 1.15], [-1, 1.95], [1, 1.95]] as const) b.block(x, -2, z + s * 8.7, 6.6, 46, half * 2);
    b.block(x, 28, z, 5.4, 18, 21);
  }
  // Main cables: straight lines to the shores, a sag between the towers.
  const peak = 44.4;
  const height = (x: number): number => {
    if (x < west) return 9 + (peak - 9) * ((x - top) / (west - top)) ** 1.35;
    if (x > east) return 9 + (peak - 9) * Math.max(0, (474 - x) / (474 - east)) ** 1.35;
    const t = (x - (west + east) / 2) / ((east - west) / 2);
    return 13 + (peak - 13) * t * t;
  };
  for (const s of [-1, 1]) {
    const side = z + s * edge;
    for (let x = top; x < 474; x += 4) beam(b, [x, height(x), side], [Math.min(474, x + 4), height(Math.min(474, x + 4)), side], 0.42, 0x8a8377);
    for (let x = top + 4; x < 472; x += 4) {
      if (towers.some((t) => Math.abs(t - x) < 4)) continue;
      const low = bridgeHeight(x) + 0.9;
      if (height(x) - low > 0.6) beam(b, [x, low, side], [x, height(x), side], 0.07, 0x9a9488);
    }
    // The fan of stays that makes it look like no other bridge.
    for (const t of towers) for (const way of [-1, 1]) for (let k = 1; k <= 9; k++) {
      beam(b, [t + way * 2.6, 41, side], [t + way * (3 + k * 4.4), bridgeHeight(t + way * (3 + k * 4.4)) + 0.9, side], 0.06, 0x9a9488);
    }
    // Stiffening trusses along the road.
    for (let x = 226; x < 434; x += 4) {
      if (towers.some((t) => Math.abs(t - x - 2) < 5)) continue;
      const [lo, hi] = [BRIDGE.height - 1.1, BRIDGE.height + 2.5];
      beam(b, [x, hi, side], [x + 4, hi, side], 0.2, STEEL);
      beam(b, [x, lo, side], [x + 4, lo, side], 0.26, STEEL);
      beam(b, [x, lo, side], [x + 2, hi, side], 0.12, STEEL);
      beam(b, [x + 2, hi, side], [x + 4, lo, side], 0.12, STEEL);
    }
    // Flags on the towers.
    for (const t of towers) {
      if (s < 0) continue;
      b.staves.stand(t, 45, z, 0.14, 9, 0.14, 0xd8d8d4);
      for (let i = 0; i < 7; i++) b.boxes.add(t + 1.9, 53.6 - i * 0.28, z, 3.6, 0.28, 0.05, i % 2 ? 0xd9d7d0 : 0x9c1a22);
      b.boxes.add(t + 0.95, 53.18, z, 1.7, 1.12, 0.07, 0x1b2a55);
    }
  }
  for (const s of [-1, 1]) {
    b.boxes.stand(132, 0, z + s * 5.3, 0.25, 7.6, 0.25, 0x6a6f70);
    b.block(132, 0, z + s * 5.3, 0.25, 7.6, 0.25);
  }
  b.boxes.add(132, 6.6, z, 0.2, 2.1, 10.8, 0x6a6f70);
  b.city.add('bridge', 131.8, 6.6, z, 6.8, WEST);
  b.city.add('leaving', 132.2, 6.6, z, 5, EAST);
  for (const s of [-1, 1]) b.boxes.stand(514, 0, z + s * 5.6, 0.2, 7.4, 0.2, 0x6a6f70);
  b.boxes.add(514, 6.3, z, 0.2, 2.9, 11.4, 0x6a6f70);
  b.city.add('welcome', 513.8, 6.3, z, 6.6, WEST);
  b.city.add('bridge', 514.2, 6.3, z, 7, EAST);
}

/** A row of houses along x. side is which way their fronts look along z. */
function row(b: BlockBuilder, rnd: Random, x0: number, x1: number, front: number, side: number, depth: number, floors: [number, number]): void {
  let tallest = 0;
  for (let x = x0; x < x1 - 1;) {
    let width = rnd.int(3, 6) * 3;
    if (x1 - x - width < 8) width = x1 - x;
    const z = front - (side * depth) / 2;
    const top = SHOP + rnd.int(...floors) * FLOOR;
    const at = x + width / 2;
    b.box(`facade_${rnd.pick(BRICKS)}`).stand(at, 0, z, width - 0.02, top, depth, 0xffffff);
    b.box('facade_shops').stand(at, 0, z, width, SHOP, depth + 0.16, rnd.pick([0x9aa8a4, 0xb08c74, 0x8492a8, 0xc0b8a4, 0xa07068]));
    b.boxes.stand(at, top, z, width - 0.1, 0.06, depth - 0.1, 0x3a3733);
    for (const s of [-1, 1]) b.boxes.stand(at, top - 0.1, z + (s * depth) / 2, width, 0.75, 0.55, rnd.pick([0x2a2622, 0x4a4038, 0x8a7d6a]));
    if (rnd.chance(0.5)) b.waterTank(at, top, z);
    tallest = Math.max(tallest, top);
    x += width;
  }
  b.block((x0 + x1) / 2, 0, front - (side * depth) / 2, x1 - x0, tallest, depth);
}

function brooklyn(b: BlockBuilder, rnd: Random): void {
  const { loop, end } = BROOKLYN;
  const [west, east] = [442, loop - 10];
  for (const [a, c] of BROOKLYN_BLOCKS) {
    const [z, deep] = [(a + c) / 2, c - a];
    b.slabs.stand((west + east) / 2, 0, z, east - west, CURB, deep, 0xffffff);
    b.block((west + east) / 2, 0, z, east - west, CURB, deep);
    for (const s of [-1, 1]) b.boxes.stand((west + east) / 2, 0, z + (s * (deep - 0.3)) / 2, east - west, CURB + 0.004, 0.302, 0x77756f);
    for (const s of [-1, 1]) {
      // The sides toward the bridge stay low, so that it can be seen from the street.
      row(b, rnd, west + 4.5, east - 4.5, z + s * (deep / 2 - 4.5), s, 20, [2, Math.abs(z - BRIDGE.z) < 50 ? 4 : 7]);
      for (let x = west + 10; x < east - 4; x += 17) b.tree(x, z + s * (deep / 2 - 0.9));
      for (let x = west + 18.5; x < east - 4; x += 34) b.streetLamp(x, z + s * (deep / 2 - 0.9), s > 0 ? 0 : Math.PI);
    }
  }
  // The far side of the loop, and the city going on behind it.
  b.slabs.stand(end + 20, 0, 0, 56, CURB, 480, 0xffffff);
  b.block(end + 20, 0, 0, 56, CURB, 480);
  for (let z = -230; z < 230; z += 24) {
    const top = SHOP + rnd.int(3, 9) * FLOOR;
    b.box(`facade_${rnd.pick(BRICKS)}`).stand(end + 16, 0, z + 12, 24, top, 23.9, 0xffffff);
    b.box('facade_shops').stand(end + 16, 0, z + 12, 24.16, SHOP, 23.9, rnd.pick([0x9aa8a4, 0xb08c74, 0x8492a8]));
    if (rnd.chance(0.5)) b.waterTank(end + 14, top, z + 12);
  }
  b.block(end + 16, 0, 0, 24, 30, 470);
  // The island traffic turns around on.
  b.staves.stand(loop - 1, 0, BRIDGE.z, 7, 0.2, 7, 0x77756f);
  b.staves.stand(loop - 1, 0, BRIDGE.z, 6.4, 0.26, 6.4, 0x2f4a22);
  b.solids.push({ shape: 'cylinder', x: loop - 1, y: 0.13, z: BRIDGE.z, w: 7, h: 0.26, d: 7, layer: 1 });
  b.tree(loop - 1, BRIDGE.z);
  // Along the water: rail, benches, and the best view in the city.
  for (const h of [0.55, 1.05]) b.boxes.stand(RIVER.east + 0.4, h, 0, 0.07, 0.06, 480, RAIL);
  b.block(RIVER.east + 0.4, 0, 0, 0.12, 1.2, 480, THIN);
  for (let z = -210; z < 212; z += 2.4) b.boxes.stand(RIVER.east + 0.4, 0, z, 0.07, 1.1, 0.07, RAIL);
  for (let z = -160; z < 170; z += 22) {
    if (Math.abs(z - BRIDGE.z) < 12) continue;
    b.kit('bench').put(RIVER.east + 2.4, 0, z, WEST);
    b.block(RIVER.east + 2.4, 0, z, 0.6, 0.9, 1.8);
  }
  b.kit('foodtruck').put(439.4, 0, 62, EAST);
  b.block(439.4, 0, 62, 2.2, 2.8, 6);
  b.kit('hotdog').put(436, 0, 8, WEST);
  b.block(436, 0, 8, 1, 1.2, 2);
  sign(b, loop - 11, 23, [['Water St', 0]]);
}

function skyline(b: BlockBuilder, rnd: Random): void {
  b.kit('empire').put(-330, 0, -430, 0.2);
  b.kit('chrysler').put(40, 0, -560, 0.1);
  b.kit('slender').put(-120, 0, -640, 0, 0xffffff, 0.7, 1.25, 0.7);
  b.kit('wtc').put(-170, 0, 640, 0.3);
  b.kit('liberty').put(352, -2, 470, Math.PI * 0.9);
  // Ordinary towers: close together downtown and in midtown, lower in between and across the river.
  const tower = (x: number, z: number, h: number) => {
    const [w, d] = [rnd.range(20, 38), rnd.range(20, 38)];
    const stone = rnd.chance(0.6) ? 'tower_stone' : 'tower_blue';
    const tint = new Color(0xffffff).multiplyScalar(rnd.range(0.55, 1));
    b.box(stone).add(x, h / 2, z, w, h, d, tint);
    if (rnd.chance(0.5)) b.box(stone).add(x, h + h * 0.09, z, w * 0.62, h * 0.18, d * 0.62, tint);
  };
  for (let i = 0; i < 70; i++) tower(rnd.range(-480, 205), rnd.range(-720, -270), rnd.range(50, 190));
  for (let i = 0; i < 55; i++) tower(rnd.range(-420, 205), rnd.range(270, 720), rnd.range(45, 200));
  for (let i = 0; i < 40; i++) tower(rnd.range(-760, -430), rnd.range(-400, 400), rnd.range(40, 130));
  for (let i = 0; i < 50; i++) tower(rnd.range(640, 900), rnd.range(-620, 620), rnd.range(20, 75));
  // A second bridge, far up the river: blue steel.
  const far = -430;
  for (const x of [292, 406]) b.kit('steel_tower').put(x, 0, far);
  b.boxes.add(349, 13, far, 330, 1.6, 15, 0x3d5068);
  for (const s of [-9, 9]) {
    const curve = (x: number) => x < 292 ? 14 + 50 * ((x - 200) / 92) ** 1.4 : x > 406 ? 14 + 50 * ((498 - x) / 92) ** 1.4 : 20 + 44 * ((x - 349) / 57) ** 2;
    for (let x = 200; x < 498; x += 7.45) {
      const to = Math.min(498, x + 7.45);
      beam(b, [x, curve(x), far + s], [to, curve(to), far + s], 0.9, 0x4a617d);
      if (curve(x) > 16) beam(b, [x, 13, far + s], [x, curve(x), far + s], 0.25, 0x4a617d);
    }
  }
}

/** A post with street names on top. Names are written on blades that run along their street. */
function sign(b: BlockBuilder, x: number, z: number, blades: [name: string, yaw: number][]): void {
  b.kit('signpost').put(x, 0, z);
  b.post(x, 0, z, 0.12, 3.1);
  blades.forEach(([name, yaw], i) => b.city.add(name, x, 3 - i * 0.28, z, 1.05, yaw, true));
}

function streetSigns(b: BlockBuilder): void {
  for (const side of [-1, 1]) for (const [z, name] of STREETS) {
    // On the corner of the block between the avenues, just behind the curb.
    const inner = z > 0 ? z - STREET / 2 - 0.5 : z + STREET / 2 + 0.5;
    const x = side * (HALF_X - 2.4);
    sign(b, x, inner, [[side > 0 ? '1 Av' : '2 Av', EAST], [name, 0]]);
    // Streets at 33 and 99 run opposite ways on either side of the block.
    if (Math.abs(z) === STREET_Z) b.city.add(z > 0 ? 'onewayL' : 'oneway', x, 2.3, inner - Math.sign(z) * 0.05, 0.9, z > 0 ? Math.PI : 0);
  }
  for (const [x, z, what, yaw] of [
    [-69.3, 12, 'speed', Math.PI], [69.3, -12, 'speed', 0], [69.3, 14, 'honk', 0], [-69.3, -14, 'noparking', Math.PI],
    [-12, -27.5, 'noparking', Math.PI], [24, -27.5, 'noparking', Math.PI], [100, 27.5, 'speed', WEST], [224.5, -87, 'speed', EAST],
  ] as const) {
    b.kit('signpost').put(x, 0, z, 0, 0xffffff, 1, 0.84, 1);
    b.post(x, 0, z, 0.12, 2.6);
    b.city.add(what, x + Math.sin(yaw) * 0.05, 2.2, z + Math.cos(yaw) * 0.05, 0.46, yaw, true);
  }
  // Screens the size of houses where Second Avenue meets 13th Street.
  const wall = -(AVENUE_X + AVENUE / 2 + 4.5) + 0.35;
  for (const [x, y, z, w, h, yaw] of [
    [wall, 11.2, -13.5, 17, 9, EAST], [wall, 11.2, 13.5, 17, 9, EAST], [wall, 11.2, -52.5, 17, 9, EAST],
    [-103, 11, -42.1, 18, 9, 0], [-103, 11, -23.1, 18, 9, Math.PI],
  ] as const) {
    b.screens.push({ x: x + Math.sin(yaw) * 0.22, y, z: z + Math.cos(yaw) * 0.22, w, h, yaw });
    b.boxes.add(x, y, z, yaw === EAST ? 0.4 : w + 0.6, h + 0.6, yaw === EAST ? w + 0.6 : 0.4, 0x0c0d10);
  }
}

function streetLife(b: BlockBuilder): void {
  const put = (model: string, x: number, z: number, yaw: number, w: number, h: number, d: number, y = CURB) => {
    b.kit(model).put(x, y, z, yaw);
    const across = Math.abs(Math.sin(yaw)) > 0.7;
    b.block(x, y, z, across ? d : w, h, across ? w : d);
  };
  // The north sidewalk of our block has the room: shops with doors are on the south side.
  put('hotdog', 8, -26.6, Math.PI, 2, 1.2, 1);
  put('busstop', -38, -26.6, Math.PI, 4.2, 2.5, 0.9);
  put('newsboxes', 62, -27.2, Math.PI, 1.9, 1.05, 0.45);
  put('mailbox', 59.6, -27.2, Math.PI, 0.56, 1.3, 0.52);
  put('kiosk', -60, -27.2, EAST, 0.9, 2.9, 0.3);
  put('bench', 27, -24.3, Math.PI, 1.8, 0.9, 0.6);
  put('mailbox', -69, 20, WEST, 0.56, 1.3, 0.52);
  put('kiosk', 69.2, 4, 0, 0.9, 2.9, 0.3);
  // Across the avenues and down the side streets nobody drives through.
  for (const x of [98, 104, 110]) b.kit('shed').put(x, CURB, 26, 0);
  for (const x of [95, 101, 107, 113]) for (const z of [24.4, 27.4]) b.post(x, CURB, z, 0.1, 3);
  put('bus', 150, 102.4, 0, 12, 3.3, 2.6, 0);
  put('bus', 176, -95.6, Math.PI, 12, 3.3, 2.6, 0);
  put('foodtruck', 118, -36.4, Math.PI, 6, 2.8, 2.2, 0);
  put('foodtruck', 128, -36.4, Math.PI, 6, 2.8, 2.2, 0);
  put('newsboxes', -88.4, -40, EAST, 1.9, 1.05, 0.45);
  for (const [x, z] of [[108, -31.5], [-112, 33], [150, -99]] as const) {
    b.kit('steamstack').put(x, 0, z);
    b.block(x, 0, z, 0.8, 2.5, 0.8);
    b.steam.push({ x, y: 2.5, z });
    for (const [dx, dz] of [[1.5, 1], [-1.5, 1], [1.5, -1], [-1.5, -1]] as const) b.kit('cone').put(x + dx, 0, z + dz);
  }
  // Steam from the manholes, as on every cold morning.
  for (const [x, z] of [[-78, 2], [78, -8], [-20, -33], [88.5, 96]] as const) {
    b.paint.add(x, 0.012, z, 0.8, 0.02, 0.8, 0x1c1c1e, { y: 0.4 });
    b.steam.push({ x, y: 0.05, z });
  }
  // The hospital: a canopy over the way in, and a cross that can be seen from far off.
  {
    const wall = -99 + 5 + 4.5;
    b.boxes.stand(HOSPITAL.x, 3, wall - 1.6, 7, 0.3, 3.6, 0xd9dcdf);
    b.boxes.stand(HOSPITAL.x, 3, wall - 3.42, 7, 0.55, 0.08, 0xb3121f);
    for (const s of [-1, 1]) {
      b.staves.stand(HOSPITAL.x + s * 3.2, CURB, wall - 3.2, 0.16, 2.9, 0.16, 0xc9cdd1);
      b.post(HOSPITAL.x + s * 3.2, CURB, wall - 3.2, 0.18, 2.9);
    }
    b.boxes.stand(HOSPITAL.x, CURB, wall - 0.08, 3.2, 2.7, 0.14, 0x9fc3cf);
    b.city.add('hospital', HOSPITAL.x, 3.28, wall - 3.47, 6.4, Math.PI);
    b.glows.push({ x: HOSPITAL.x, y: CURB, z: wall - 2, bulb: 2.9, size: 12 });
  }
  b.city.add('subway', -38, 2.95, -27.2, 1.9, Math.PI);
}

/** An apartment house with a canopy out to the curb, as uptown has them. */
function houstonArms(b: BlockBuilder): void {
  const { x } = DOOR;
  const wall = -(HALF_Z - 4.5);
  b.boxes.stand(x, CURB, wall - 0.1, 2.5, 3, 0.24, 0x2a2622);
  b.boxes.stand(x, CURB, wall - 0.2, 1.3, 2.4, 0.12, 0x17402c);
  b.boxes.stand(x + 0.45, CURB + 1.05, wall - 0.3, 0.06, 0.26, 0.08, 0xc9a24a);
  for (const s of [-0.9, 0.9]) b.boxes.stand(x + s, CURB + 1.7, wall - 0.26, 0.16, 0.34, 0.14, 0xffe2a8);
  b.boxes.stand(x, CURB + 2.72, wall - 2, 2.5, 0.12, 3.7, 0x17402c);
  for (const s of [-1, 1]) {
    b.boxes.stand(x + s * 1.22, CURB + 2.36, wall - 2, 0.06, 0.4, 3.7, 0x17402c);
    b.staves.stand(x + s * 1.1, CURB, wall - 3.7, 0.07, 2.7, 0.07, 0xc9a24a);
    b.post(x + s * 1.1, CURB, wall - 3.7, 0.12, 2.7);
  }
  b.boxes.stand(x, CURB + 2.3, wall - 3.86, 2.5, 0.5, 0.06, 0x17402c);
  b.city.add('arms', x, CURB + 2.55, wall - 3.91, 2.3, Math.PI);
  b.paint.stand(x, CURB, wall - 2, 1.5, 0.02, 3.5, 0x6e1512);
}

/** Where the built city ends, the road is closed. */
function closures(b: BlockBuilder): void {
  const close = (x: number, z: number, wide: number, alongX: boolean, yaw: number) => {
    for (let p = -wide / 2 + 1.4; p < wide / 2; p += 2.8) {
      b.kit('sawhorse').put(alongX ? x + p : x, 0, alongX ? z : z + p, alongX ? 0 : EAST);
    }
    b.block(x, 0, z, alongX ? wide : 0.5, 1, alongX ? 0.5 : wide);
    b.city.add('closed', x + Math.sin(yaw) * 0.1, 1.45, z + Math.cos(yaw) * 0.1, 1.5, yaw, true);
  };
  for (const x of [-AVENUE_X, AVENUE_X]) for (const s of [-1, 1]) close(x, s * 206, AVENUE, true, s > 0 ? Math.PI : 0);
  for (const j of [-3, -2, -1, 0, 1, 2]) close(-206, j * (BLOCK_Z + STREET) + STREET_Z, STREET, false, EAST);
  for (const s of [-1, 1]) close(BROOKLYN.loop, s * 206, 18, true, s > 0 ? Math.PI : 0);
}
