import { BoxGeometry, Color, ConeGeometry, CylinderGeometry, Group, IcosahedronGeometry, Mesh, PlaneGeometry } from 'three';
import { BRICKS, FLOOR, SHOP, type Brick, type Look } from './look';
import { STAGE_CREW } from '../people/looks';
import { CAMERA_ONLY, SOLID, THIN, type Solid } from './solids';
import type { ParkedPlan } from '../traffic/traffic';
import { TAXI } from '../vehicle/ride';
import { STOP_ON_AVENUE, STOP_ON_STREET } from '../traffic/roads';
import { AVENUE, AVENUE_X, BLOCK_X, BLOCK_Z, HALF_X, HALF_Z, STREET, STREET_Z } from './grid';
import type { SignalLamp, PropKind, PropPlan } from './props';
import { CitySigns, screens } from './citySigns';
import { buildNewYork, type Screen } from './newYork';
import { BRIDGE, GARAGE, HOSPITAL, RIVER } from './places';
import { createSteam, createWater } from './water';
import { Random } from './random';
import { ShapeBatch } from './shapeBatch';
import { ANYONE, GUN_SHOP, SignBatch, neon } from './signs';

const SIDEWALK = 4.5;
const CURB = 0.16;
const ROW_DEPTH = 20;
const BAY = 3; // width the wall panels, windows and shop fronts were modelled at
const MODELLED = 7; // storeys above the shops that get real windows
/** Pieces that lie flat on a wall or behind glass and would only cast shadows on themselves. */
const FLAT = /^(ledge|(red|dark|tan)_)/;
const SHOP_PAINT = [0x18302a, 0x2a1d18, 0x14202e, 0x3a1414, 0x1b1c1f, 0x4a3a22, 0x25352a, 0x6b6558];
const AWNING = [0x7a1f1c, 0x17402c, 0x1d3557, 0x2b2b2e, 0xb9a87f];
/** Tints for the window frames and cornices, which are nearly black to begin with. */
const TRIM = [[1.2, 1.2, 1.2], [6, 5.4, 4.4], [4.2, 4, 3.6], [2, 3, 2.4], [4.5, 2.6, 1.9]] as const;
const PAINT = [0x1c3554, 0x6e1512, 0xb4b8bc, 0x101214, 0x2c3a33, 0xd8d8d4];
const PARKED = ['sedan', 'suv', 'coupe', 'sedan', 'sport', 'suv'] as const;

const SIGNAL = 0xc79a1c;
const CEILING = 3.4;
const STAGE = 0.62;
/** Faces from here on belong to the club: its DJ, its bouncer, the dancers on stage, then the guests. */
export const CLUB_FACES = 2000;

/** A ground floor one can walk into. x is any point of the building it is in; lamp is null where it is dark. */
interface Venue { kind: ShopPlan['kind']; x: number; sign: number; depth: number; floor: number; walls: number; rear: number; lamp: [number, number, number] | null }
const VENUES: Venue[] = [
  { kind: 'guns', x: 41.5, sign: GUN_SHOP, depth: 9, floor: 0x5e4a38, walls: 0x5d5b52, rear: 0x474d48, lamp: [4.5, 4, 3.1] },
  { kind: 'clothes', x: 19.6, sign: GUN_SHOP + 1, depth: 9, floor: 0x8a7a63, walls: 0xb9b4a8, rear: 0xc7c2b6, lamp: [4.6, 4.4, 4] },
  { kind: 'market', x: 1.5, sign: GUN_SHOP + 2, depth: 9, floor: 0x9a9990, walls: 0xa7aea0, rear: 0xa7aea0, lamp: [4.2, 4.6, 4.7] },
  { kind: 'club', x: -33.7, sign: GUN_SHOP + 3, depth: 17, floor: 0x101014, walls: 0x15121b, rear: 0x0e0b16, lamp: null },
];

/** Someone who belongs in a place, where they stand and what they do there. */
export interface Guest { x: number; y: number; z: number; heading: number; does: 'dance' | 'house' | 'hiphop' | 'guard'; face: number }

/** A shop one can go into. */
export interface ShopPlan {
  kind: 'guns' | 'clothes' | 'market' | 'club';
  /** What is in the till, dollars. */
  till: [number, number];
  guests: Guest[];
  /** The lit dance floor, and where the walls of the club are. */
  floor?: { x: number; z: number; width: number; depth: number };
  inside: { back: number; front: number; half: number };
  /** The middle of the room. */
  x: number; z: number;
  /** Where the clerk stands, where one stands to buy, and the way in. */
  clerk: { x: number; z: number };
  customer: { x: number; z: number };
  door: { x: number; z: number };
  neon: { word: string; color: string; x: number; y: number; z: number; width: number };
}

const cube = () => new BoxGeometry();

export class BlockBuilder {
  boxes = new ShapeBatch({ shape: cube, material: 'plain' });
  paint = new ShapeBatch({ shape: cube, material: 'marking' }, false);
  slabs = new ShapeBatch({ shape: cube, material: 'pavement' }, false);
  staves = new ShapeBatch({ shape: () => new CylinderGeometry(0.5, 0.5, 1, 20), material: 'tank' });
  cones = new ShapeBatch({ shape: () => new ConeGeometry(0.5, 1, 20), material: 'tank' });
  blobs = new ShapeBatch({ shape: () => new IcosahedronGeometry(0.5, 2), material: 'plain' });
  /** Things that can be knocked over are kept apart, so the rest of the city never has to be updated. */
  loose = {
    lamp: new ShapeBatch({ model: 'street_lamp' }),
    pole: new ShapeBatch({ model: 'signal_pole' }),
    head: new ShapeBatch({ model: 'signal_head' }),
    hydrant: new ShapeBatch({ model: 'hydrant' }),
    can: new ShapeBatch({ model: 'can' }),
    bag: new ShapeBatch({ model: 'bag' }),
    lamps: new ShapeBatch({ shape: () => new CylinderGeometry(0.5, 0.5, 1, 18), material: 'glow' }, false),
  };
  /** Pieces of the street kit and picture-covered boxes, by name. */
  private models = new Map<string, ShapeBatch>();
  /** Looks have dice of their own, so changing them never moves anything one can bump into. */
  private deco = new Random(77);
  signs = new SignBatch();
  /** Street names, road signs and the big screens. */
  city = new CitySigns();
  screens: Screen[] = [];
  /** Where steam comes out of the ground. */
  steam: { x: number; y: number; z: number }[] = [];
  /** Anything thin and straight, lying along x until turned. */
  cables = new ShapeBatch({ shape: () => new CylinderGeometry(0.5, 0.5, 1, 6).rotateZ(Math.PI / 2), material: 'plain' });
  solids: Solid[] = [];
  /** Lamps, for when it gets dark. prop counts among the things that can be knocked over. */
  glows: { x: number; y: number; z: number; bulb: number; size: number; prop?: number }[] = [];
  props: PropPlan[] = [];
  parked: ParkedPlan[] = [];
  /** Places one can go into. */
  shops: ShopPlan[] = [];
  /** Lamps indoors. */
  private lights = new ShapeBatch({ shape: cube, material: 'glow' }, false);
  nextShop = 0;

  constructor(private rnd: Random) {}

  /** Every batch of things that never move. */
  get still(): ShapeBatch[] {
    return [this.boxes, this.paint, this.slabs, this.staves, this.cones, this.blobs, this.lights, this.cables, ...this.models.values()];
  }

  /** Everything that build() adds to the loose batches and to the solids becomes one movable thing. */
  private prop(kind: PropKind, x: number, y: number, z: number, build: () => void): void {
    const batches = Object.values(this.loose);
    const before = batches.map((b) => b.matrices.length);
    const firstSolid = this.solids.length;
    build();
    const parts = batches
      .map((batch, i) => ({ batch, from: before[i]!, to: batch.matrices.length }))
      .filter((p) => p.to > p.from);
    this.props.push({ kind, x, y, z, parts, solids: this.solids.splice(firstSolid) });
  }

  /** Adds an invisible collision box standing on y = base. */
  block(x: number, base: number, z: number, w: number, h: number, d: number, layer = SOLID): void {
    this.solids.push({ shape: 'box', x, y: base + h / 2, z, w, h, d, layer });
  }

  /** Collision for a post. Posts stop the player but not the camera, which would jump at each one. */
  post(x: number, base: number, z: number, diameter: number, h: number): void {
    this.solids.push({ shape: 'cylinder', x, y: base + h / 2, z, w: diameter, h, d: diameter, layer: THIN });
  }

  ground(): void {
    for (let i = -3; i <= 1; i++) { // further east is the river
      for (let j = -6; j <= 6; j++) {
        const [x, z] = [i * (BLOCK_X + AVENUE), j * (BLOCK_Z + STREET)];
        this.block(x, 0, z, BLOCK_X, CURB, BLOCK_Z);
        this.slabs.stand(x, 0, z, BLOCK_X, CURB, BLOCK_Z, 0xffffff);
        for (const s of [-1, 1]) {
          // Granite curbs, a hair above the slabs.
          this.boxes.stand(x, 0, z + (s * (BLOCK_Z - 0.3)) / 2, BLOCK_X, CURB + 0.004, 0.302, 0x77756f);
          this.boxes.stand(x + (s * (BLOCK_X - 0.3)) / 2, 0, z, 0.302, CURB + 0.004, BLOCK_Z, 0x77756f);
        }
      }
    }
  }

  /** The blocks around ours: solid, and good to look at from across the street, but nothing to walk into. */
  neighbors(): void {
    const { deco } = this;
    for (let i = -1; i <= 1; i++) for (let j = -3; j <= 3; j++) {
      if (i === 0 && j === 0) continue;
      const [cx, cz] = [i * (BLOCK_X + AVENUE), j * (BLOCK_Z + STREET)];
      const near = Math.abs(j) === 1 && i === 0;
      // The sun comes in low from the east and a little south. Rows in its way stay low so it reaches the street.
      const low = i >= 0 && (j === 1 || j === 0);
      for (const side of [-1, 1]) {
        const front = cz + side * (HALF_Z - SIDEWALK);
        const z = front - (side * ROW_DEPTH) / 2;
        const end = HALF_X - SIDEWALK;
        /** Cars come in and out here. */
        const gateway = (x: number) => i === 0 && j === -1 && side === 1 && Math.abs(x - GARAGE.x) < 6;
        let tallest = 0;
        for (let x = -end; x < end - 1;) {
          let width = deco.range(3, 6.4);
          width = Math.round(width) * BAY;
          if (end - x - width < 8) width = end - x;
          if (i === 0 && j === -1 && side === 1) {
            // Between the houses stands the garage.
            if (x === -end) width = GARAGE.x - 6 + end;
            else if (Math.abs(x - GARAGE.x + 6) < 0.01) {
              this.garage(front);
              x += 12;
              continue;
            }
          }
          const floors = low ? deco.int(2, 4) : near ? deco.int(3, 7) : deco.chance(0.3) ? deco.int(10, 22) : deco.int(4, 9);
          const top = SHOP + floors * FLOOR;
          const brick = deco.pick(BRICKS);
          const at = cx + x + width / 2;
          // Straight across the street from us they get real fronts, like ours.
          const across = near && side === -j;
          const back = across ? 0.6 : 0;
          this.box(`facade_${brick}`).stand(at, 0, z - side * back, width - 0.02, top, ROW_DEPTH - back * 2, 0xffffff);
          if (across) this.facade(at, front, width, 0, side, floors, brick, top, deco.chance(0.8));
          else this.box('facade_shops').stand(at, 0, z, width, SHOP, ROW_DEPTH + 0.16, deco.pick([0x9aa8a4, 0xb08c74, 0x8492a8, 0xc0b8a4, 0xa07068]));
          if (across && deco.chance(0.45)) this.fireEscape(at, front, side, floors);
          this.boxes.stand(at, top, z, width - 0.1, 0.06, ROW_DEPTH - 0.1, 0x3a3733);
          for (const s of [-1, 1]) if (!across || s !== side) this.boxes.stand(at, top - 0.1, z + (s * (ROW_DEPTH - back * 2)) / 2 - side * back, width, 0.75, 0.55, deco.pick([0x2a2622, 0x4a4038, 0x8a7d6a]));
          if (deco.chance(0.4)) this.waterTank(at + deco.range(-2, 2), top, z);
          tallest = Math.max(tallest, top);
          x += width;
        }
        if (i === 0 && j === -1 && side === 1) {
          const { x: gx, half, high, deep } = GARAGE;
          this.block((gx - half - end) / 2, 0, z, gx - half + end, tallest, ROW_DEPTH);
          this.block((gx + half + end) / 2, 0, z, end - gx - half, tallest, ROW_DEPTH);
          this.block(gx, high, z, half * 2, tallest - high, ROW_DEPTH);
          this.block(gx, 0, front - (deep + ROW_DEPTH) / 2, half * 2, high, ROW_DEPTH - deep);
        } else this.block(cx, 0, z, 2 * end, tallest, ROW_DEPTH);
        if (Math.abs(j) <= 1) for (let x = -end + 6; x < end; x += 14) if (!gateway(cx + x)) this.tree(cx + x, cz + side * (HALF_Z - 0.8));
        for (const x of [-46.5, -18.5, 9.5, 37.5]) if (!gateway(cx + x) && (cx + x < BRIDGE.up - 4 || Math.abs(cz + side * HALF_Z - BRIDGE.z) > 12)) this.streetLamp(cx + x, cz + side * (HALF_Z - 0.8), side > 0 ? 0 : Math.PI);
      }
    }
  }

  /** Repairs, paint, and no questions: a house whose ground floor is one big open room. */
  private garage(front: number): void {
    const { x, half, high, deep } = GARAGE;
    const top = SHOP + 3 * FLOOR;
    const back = front - deep;
    const middle = front - deep / 2;
    this.box('facade_dark').stand(x, SHOP, front - ROW_DEPTH / 2, 11.98, top - SHOP, ROW_DEPTH, 0xffffff);
    for (const s of [-1, 1]) this.box('stone').stand(x + s * (half + 1.25), 0, front - ROW_DEPTH / 2, 2.5, SHOP, ROW_DEPTH + 0.1, 0x8a8f96);
    this.box('stone').stand(x, high, front - ROW_DEPTH / 2, half * 2, SHOP - high, ROW_DEPTH + 0.1, 0x8a8f96);
    this.boxes.stand(x, top - 0.1, front, 12, 0.75, 0.55, 0x2a2622);
    this.boxes.stand(x, top, front - ROW_DEPTH / 2, 11.9, 0.06, ROW_DEPTH - 0.1, 0x3a3733);
    const room = this.box('indoor');
    room.stand(x, CURB - 0.02, middle, half * 2, 0.03, deep, 0x4a4d50);
    room.stand(x, high - 0.05, middle, half * 2, 0.05, deep, 0x55585c);
    room.stand(x, CURB, back + 0.03, half * 2, high, 0.05, 0x8d9196);
    for (const s of [-1, 1]) {
      room.stand(x + s * (half - 0.03), CURB, middle, 0.05, high, deep, 0x8d9196);
      room.stand(x + s * (half - 0.05), CURB, middle, 0.06, 1.1, deep, 0xb5432f);
      // Posts painted black and yellow, for those who can't drive straight.
      for (let k = 0; k < 5; k++) this.boxes.stand(x + s * (half + 0.12), CURB + k * 0.3, front + 0.16, 0.26, 0.3, 0.26, k % 2 ? 0x15161a : 0xe3b02a);
      this.post(x + s * (half + 0.12), CURB, front + 0.16, 0.3, 1.5);
    }
    for (const z of [front - 3, front - 7, front - 11]) for (const s of [-1, 1]) this.lights.add(x + s * 1.7, high - 0.1, z, 0.16, 0.04, 2.6, new Color(4, 4.3, 4.6));
    // Along the walls: a bench, drawers, tires and paint.
    room.stand(x - 1.4, CURB, back + 0.45, 3.4, 0.95, 0.75, 0x6e5236);
    room.stand(x + 2, CURB, back + 0.4, 1.2, 1.15, 0.6, 0xa8261c);
    for (let k = 0; k < 4; k++) this.boxes.stand(x + 2, CURB + 0.14 + k * 0.25, back + 0.71, 1.05, 0.03, 0.02, 0xd7d9dc);
    for (let k = 0; k < 4; k++) this.staves.stand(x - half + 0.5, CURB + k * 0.22, back + 2.6, 0.68, 0.21, 0.68, 0x141517);
    for (const [k, color] of [0xc0281f, 0x1f62b8, 0xe2b13c, 0x2f8a4f, 0xe9e6df].entries()) this.staves.stand(x - 2.7 + k * 0.5, CURB + 0.95, back + 0.5, 0.26, 0.3, 0.26, color);
    for (const s of [-1, 1]) this.paint.stand(x + s * 1.5, CURB + 0.012, middle, 0.12, 0.02, deep - 3, 0xe3b02a);
    this.block(x, CURB, back + 0.45, half * 2, 1.2, 0.8, THIN);
    this.city.add('garage', x, SHOP + 0.62, front + 0.12, 7.6, 0);
    this.glows.push({ x, y: CURB, z: front + 1.6, bulb: 4.9, size: 11 });
  }

  /** A lamp at the curb that can be knocked over. yaw 0 reaches out toward +z. */
  streetLamp(x: number, z: number, yaw: number, y = CURB): void {
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    this.prop('lamp', x, y, z, () => {
      this.loose.lamp.put(x, y, z, yaw);
      this.post(x, y, z, 0.18, 7.5);
      this.block(x + sin * 1.4, 7.4, z + cos * 1.4, 0.2 + Math.abs(sin) * 2.2, 0.2, 0.2 + Math.abs(cos) * 2.2, THIN);
    });
    this.glows.push({ x: x + sin * 2.66, y, z: z + cos * 2.66, bulb: y + 8.1, size: 15, prop: this.props.length - 1 });
  }

  /** A street tree. It stops cars like any other trunk. */
  tree(x: number, z: number): void {
    const { deco } = this;
    this.post(x, CURB, z, 0.26, 4);
    this.paint.stand(x, CURB, z, 1.4, 0.03, 1.4, 0x3a2e24);
    const size = deco.range(0.85, 1.12);
    this.kit(deco.pick(['tree_a', 'tree_b', 'tree_c'])).put(x, CURB, z, deco.range(0, 6.28), new Color(1, 1, 1).multiplyScalar(deco.range(0.85, 1.1)), size, size, size);
  }

  roadMarkings(): void {
    const white = 0xb9b8b0;
    const mark = (x: number, z: number, w: number, d: number) => this.paint.stand(x, 0, z, w, 0.02, d, white);

    for (const side of [-1, 1]) {
      // Avenue lane dashes, skipping the intersections.
      for (let z = -120; z <= 120; z += 9) {
        if (Math.abs(Math.abs(z) - STREET_Z) < STREET / 2 + 6 || Math.abs(Math.abs(z) - STREET_Z - 66) < 10) continue;
        for (const lane of [-AVENUE / 6, AVENUE / 6]) mark(side * AVENUE_X + lane, z, 0.15, 3);
      }
      for (const end of [-1, 1]) {
        for (const edge of [-1, 1]) {
          const cz = end * (STREET_Z + edge * (STREET / 2 + 2.5));
          for (let x = -AVENUE / 2 + 1; x < AVENUE / 2; x += 1.4) mark(side * AVENUE_X + x, cz, 0.6, 3);
          const cx = side * (AVENUE_X + edge * (AVENUE / 2 + 2.5));
          for (let z = -STREET / 2 + 1; z < STREET / 2; z += 1.4) mark(cx, end * STREET_Z + z, 3, 0.6);
        }
        // Stop line. The east avenue runs north, the west one south.
        mark(side * AVENUE_X, end * STREET_Z + side * (STOP_ON_AVENUE - 0.4), AVENUE - 1, 0.4);
        for (const lane of [-1, 0, 1]) {
          this.arrow(side * AVENUE_X + lane * 4.2, end * STREET_Z + side * (STOP_ON_AVENUE + 9), 0, -side);
        }
      }
      // The street on this side of the block runs toward its own avenue.
      const z = side * STREET_Z;
      mark(side * (AVENUE_X - STOP_ON_STREET + 0.4), z + side * 1, 0.4, STREET - 2.4);
      for (let x = -57; x <= 57; x += 9) mark(x, z + side * 1, 3, 0.15);
      for (const lane of [-1, 3]) for (const x of [-50, 50]) this.arrow(x, z + side * lane, side, 0);
    }
  }

  /** A painted arrow pointing along (dx, dz). */
  private arrow(x: number, z: number, dx: number, dz: number): void {
    const yaw = Math.atan2(dx, dz);
    this.paint.stand(x, 0, z, 0.16, 0.02, 2.2, 0xb9b8b0, { y: yaw });
    for (const s of [-1, 1]) {
      const along = 0.78;
      const across = s * 0.28;
      this.paint.stand(
        x + dx * along + dz * across, 0, z + dz * along - dx * across, 0.16, 0.02, 0.95, 0xb9b8b0, { y: yaw - s * 0.65 },
      );
    }
  }

  kit(model: string): ShapeBatch {
    let batch = this.models.get(model);
    if (!batch) this.models.set(model, (batch = new ShapeBatch({ model }, !FLAT.test(model))));
    return batch;
  }

  /** A shape in one of the facade pictures or plain materials, for whatever is too far off to model. */
  box(material: string): ShapeBatch {
    let batch = this.models.get(`box ${material}`);
    if (!batch) this.models.set(`box ${material}`, (batch = new ShapeBatch({ shape: () => new BoxGeometry(), material })));
    return batch;
  }

  /**
   * One side of a building, modelled: shops, then rows of windows in brick, then a cornice. (x, z) is the
   * middle of the wall at the bottom and (nx, nz) points out of it.
   */
  private facade(x: number, z: number, width: number, nx: number, nz: number, floors: number, brick: Brick, top: number, shops: boolean, venue?: number): void {
    const { deco } = this;
    const yaw = Math.atan2(nx, nz);
    const bays = Math.max(2, Math.round(width / BAY));
    const wide = width / bays;
    const w = wide / BAY;
    /** The middle of a bay. Along the wall is +x turned the way the wall faces. */
    const bay = (i: number, out = 0): [number, number] => {
      const along = (i - (bays - 1) / 2) * wide;
      return [x + nx * out + nz * along, z + nz * out - nx * along];
    };

    const paint = deco.pick(SHOP_PAINT);
    const any = deco.int(0, bays - 1);
    const door = venue === undefined ? any : Math.floor(bays / 2);
    const awning = shops && deco.chance(0.55) && venue === undefined ? deco.pick(AWNING) : null;
    const [glazed, entrance] = venue === undefined ? ['shop_glass', 'shop_door'] : ['open_glass', 'open_door'];
    for (let i = 0; i < bays; i++) {
      const [bx, bz] = bay(i);
      this.kit(i === door ? entrance! : glazed!).put(bx, CURB, bz, yaw, paint, w);
      if (awning !== null && i !== door) this.kit('awning').put(bx, CURB, bz, yaw, awning, w);
    }
    if (shops) {
      const signWidth = Math.min(width - 0.6, 9.5);
      this.signs.add(venue ?? ANYONE * 100 + this.nextShop++, x + nx * 0.135, CURB + 3.66, z + nz * 0.135, signWidth, signWidth / 11.9, yaw);
    }

    // The same few window shapes in every row, mirrored around the middle.
    const row = Array.from({ length: Math.ceil(bays / 2) }, () => deco.pick(['single', 'double', 'wide', 'single'] as const));
    const trim = new Color(...deco.pick(TRIM));
    const modelled = Math.min(floors, MODELLED);
    for (let f = 0; f < modelled; f++) for (let i = 0; i < bays; i++) {
      const kind = row[Math.min(i, bays - 1 - i)]!;
      const [bx, bz] = bay(i);
      const y = SHOP + f * FLOOR;
      this.kit(`${brick}_${kind}`).put(bx, y, bz, yaw, 0xffffff, w);
      this.kit(`win_${kind}`).put(bx, y + 0.05, bz, yaw, trim, w);
      if (kind !== 'wide' && deco.chance(0.1)) {
        const [ax, az] = bay(i, 0.12);
        const off = kind === 'double' ? 0.75 * w : 0;
        this.kit('aircon').put(ax + nz * off, y + 0.42, az - nx * off, yaw, 0xffffff, 0.8, 0.5, 0.8);
      }
    }
    for (let i = 0; i < bays; i++) {
      const [bx, bz] = bay(i);
      this.kit('ledge').put(bx, SHOP - 0.05, bz, yaw, 0xffffff, w);
      if (modelled > 2) this.kit('ledge').put(bx, SHOP + (modelled - 1) * FLOOR - 0.1, bz, yaw, 0xffffff, w);
      this.kit('crown').put(bx, top - 0.05, bz, yaw, trim, w);
    }
    for (const [end, name] of [[-1, 'crown_left'], [1, 'crown_right']] as const) {
      const [ex, ez] = bay((bays - 1) / 2 + (end * bays) / 2);
      this.kit(name).put(ex, top - 0.05, ez, yaw, trim);
    }
  }

  private fireEscape(x: number, z: number, nz: number, floors: number): void {
    const yaw = nz > 0 ? 0 : Math.PI;
    for (let f = 1; f < floors; f++) {
      const y = SHOP + f * FLOOR + 0.1;
      this.kit('fire_escape').put(x, y, z, yaw);
      if (f < floors - 1) this.kit('fire_escape_stairs').put(x, y, z, yaw);
    }
  }

  waterTank(x: number, roof: number, z: number): void {
    const wood = 0x5d4331;
    for (const i of [-1, 1]) for (const j of [-1, 1]) {
      this.boxes.stand(x + i * 0.95, roof, z + j * 0.95, 0.14, 2.6, 0.14, 0x2b2826);
    }
    for (const y of [0.9, 2.45]) for (const i of [-1, 1]) {
      this.boxes.stand(x + i * 0.95, roof + y, z, 0.1, 0.1, 2, 0x2b2826);
      this.boxes.stand(x, roof + y, z + i * 0.95, 2, 0.1, 0.1, 0x2b2826);
    }
    this.staves.stand(x, roof + 2.6, z, 3.2, 3.2, 3.2, wood);
    for (const y of [2.9, 3.7, 4.5, 5.3]) this.staves.stand(x, roof + y, z, 3.25, 0.06, 3.25, 0x1f1d1c);
    this.cones.stand(x, roof + 5.8, z, 3.6, 1.2, 3.6, 0x3a2f27);
  }

  /** Whatever stands on a roof. */
  private roofTop(x: number, top: number, z: number, width: number, depth: number, tank: boolean): void {
    const { deco } = this;
    this.boxes.stand(x, top, z, width - 0.1, 0.06, depth - 0.1, deco.pick([0x35332f, 0x4a4742, 0x2a2927]));
    for (const s of [-1, 1]) this.boxes.stand(x + (s * (width - 0.3)) / 2, top, z, 0.3, 0.55, depth, 0x6b6259);
    this.boxes.stand(x - width * 0.22, top, z + deco.range(-3, 1), 2.4, 2.6, 3, 0x57504a); // stair hut
    for (let i = 0; i < 2; i++) this.kit('aircon').put(x + width * deco.range(0.05, 0.38), top, z + deco.range(-4, 4), deco.range(0, 3), 0xffffff, 1.7, 1.5, 2.2);
    if (tank) this.waterTank(x + width * 0.12, top, z);
  }

  /** side is -1 for the north row and 1 for the south row; avenue is the end it stands on, or 0. */
  building(x: number, width: number, side: number, avenue: number): void {
    const { rnd, deco } = this;
    const front = side * (HALF_Z - SIDEWALK);
    const back = front - side * ROW_DEPTH;
    const z = (front + back) / 2;
    const tower = avenue !== 0;
    const floors = tower ? rnd.int(9, 14) : rnd.int(3, 6);
    const brick = deco.pick(BRICKS);
    const top = SHOP + floors * FLOOR;
    // Some of them can be walked into.
    const open = side === 1 && !tower ? VENUES.find((v) => Math.abs(x - v.x) < width / 2) : undefined;
    const venue = open?.sign;
    const room = open?.depth ?? 0;
    if (!open) this.block(x, 0, z, width, top, ROW_DEPTH);
    else {
      this.shell(x, front, width, top, open);
      ({ guns: () => this.gunShop(x, front, width), clothes: () => this.clothesShop(x, front, width), market: () => this.market(x, front, width), club: () => this.club(x, front, width) })[open.kind]();
    }

    // Behind the modelled fronts stands a plain box wearing a picture of the same brick. Higher up it comes
    // forward and takes over, where nobody can tell from the street.
    const inset = (from: number, to: number, by: number) => {
      const cx = x - (avenue * by) / 2;
      this.box(`facade_${brick}`).stand(cx, from, z - (side * by) / 2, width - (tower ? by : 0), to - from, ROW_DEPTH - by, 0xffffff);
    };
    const seam = SHOP + Math.min(floors, MODELLED) * FLOOR;
    if (venue === undefined) inset(0, seam, 1.2);
    else {
      inset(CEILING + 0.1, seam, 1.2);
      this.box(`facade_${brick}`).stand(x, 0, (front - room + back) / 2, width, CEILING + 0.1, ROW_DEPTH - room, 0xffffff);
    }
    if (seam < top) inset(seam, top, 0);

    this.facade(x, front, width, 0, side, floors, brick, top, true, venue);
    if (tower) this.facade(x + (avenue * width) / 2, z, ROW_DEPTH, avenue, 0, floors, brick, top, true);

    if (tower && rnd.chance(0.75)) {
      // Stepped-back upper floors, as on older Manhattan towers.
      const extra = rnd.int(4, 8);
      const [w, d] = [width * 0.65, ROW_DEPTH * 0.65];
      this.box(`facade_${brick}`).stand(x, top, z, w, extra * FLOOR, d, 0xffffff);
      this.boxes.stand(x, top, z, width - 0.1, 0.06, ROW_DEPTH - 0.1, 0x3a3733);
      this.roofTop(x, top + extra * FLOOR, z, w, d, true);
    } else this.roofTop(x, top, z, width, ROW_DEPTH, tower || deco.chance(0.4));
    if (!tower && deco.chance(0.6)) this.fireEscape(x + deco.range(-1, 1) * Math.max(0, width / 2 - 2.6), front, side, floors);
  }

  /** An empty room on the ground floor, with a door that stands open. */
  private shell(x: number, front: number, width: number, top: number, { depth, floor, walls, rear, lamp }: Venue): void {
    const back = front - depth;
    const deep = front - 0.3 - back;
    const middle = back + deep / 2;
    const inner = width - 0.4;
    // Solid all around, with a ceiling, but only glass and a gap toward the street.
    this.block(x, CEILING, front - ROW_DEPTH / 2, width, top - CEILING, ROW_DEPTH);
    this.block(x, 0, (back + front - ROW_DEPTH) / 2, width, CEILING, ROW_DEPTH - depth);
    for (const s of [-1, 1]) this.block(x + s * (width / 2 - 0.1), 0, front - depth / 2, 0.2, CEILING, depth);
    const bay = width / 3;
    const gap = 0.62 * (bay / BAY);
    for (const s of [-1, 1]) {
      this.block(x + s * bay, 0, front - 0.05, bay, CEILING, 0.3, THIN);
      this.block(x + (s * (gap + bay / 2)) / 2, 0, front - 0.05, bay / 2 - gap, CEILING, 0.3, THIN);
      this.block(x + s * (gap + 0.05), 0, front - 0.4, 0.08, CEILING, 0.75, THIN);
    }
    const room = this.box('indoor');
    room.stand(x, CURB - 0.02, middle, inner, 0.03, deep + 0.4, floor);
    room.stand(x, CEILING - 0.04, middle, inner, 0.05, deep, lamp ? 0x9d998f : 0x0c0c0f);
    room.stand(x, CURB, back + 0.02, inner, CEILING - CURB, 0.04, rear);
    for (const s of [-1, 1]) {
      room.stand(x + s * (inner / 2 - 0.02), CURB, middle, 0.04, CEILING - CURB, deep, walls);
      room.stand(x + s * (inner / 2 - 0.05), CURB, middle, 0.03, 0.14, deep, 0x17140f);
    }
    if (!lamp) return;
    for (const z of [back + 2, back + 5.4]) for (const s of [-1, 1]) {
      this.lights.add(x + s * 2.1, CEILING - 0.06, z, 2.3, 0.03, 0.16, new Color(...lamp));
      room.stand(x + s * 2.1, CEILING - 0.05, z, 2.4, 0.05, 0.26, 0x33322f);
    }
  }

  /** Furniture people walk around. yaw 0 faces the street. */
  private furnish(name: string, x: number, z: number, yaw: number, w: number, h: number, d: number, y = CURB): void {
    this.kit(name).put(x, y, z, yaw);
    // The models have their backs at 0 and reach forward.
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    const turned = Math.abs(sin) > 0.7;
    const out = name === 'rail' || name === 'table' || name === 'bar' || name === 'stool' || name === 'lowtable' || name === 'decks' ? 0 : d / 2;
    this.block(x + sin * out, y, z + cos * out, turned ? d : w, h, turned ? w : d, THIN);
  }

  private clothesShop(x: number, front: number, width: number): void {
    const back = front - VENUES[1]!.depth;
    const wall = (width - 0.4) / 2 - 0.05;
    this.furnish('shoes', x - 1.25, back + 0.05, 0, 2.4, 2.2, 0.35);
    this.furnish('shoes', x - wall, back + 3.1, Math.PI / 2, 2.4, 2.2, 0.35);
    for (const [rx, rz, yaw] of [[wall - 0.5, 3.4, Math.PI / 2], [wall - 0.5, 5.6, Math.PI / 2], [-wall + 0.5, 6, Math.PI / 2], [-1.5, 3.1, 0]] as const) this.furnish('rail', x + rx, back + rz, yaw, 1.7, 1.5, 0.6);
    this.furnish('table', x + 1.15, back + 4.6, 0, 1.6, 0.95, 0.9);
    this.furnish('table', x - 1.6, back + 5, 0, 1.6, 0.95, 0.9);
    this.kit('counter').put(x + 2.4, CURB, back + 1.9, 0, 0xffffff, 0.9);
    this.kit('till').put(x + 2.7, CURB + 1.04, back + 1.9, Math.PI);
    this.block(x + 2.4, CURB, back + 1.9, 2.7, 1.05, 0.74, THIN);
    this.shops.push({
      kind: 'clothes', x, z: back + 4.5, clerk: { x: x + 2.3, z: back + 0.85 }, customer: { x: x + 2.2, z: back + 2.85 }, door: { x, z: front }, till: [180, 420], guests: [], inside: { back, front, half: width / 2 },
      neon: { word: 'OPEN', color: '#59c7ff', x: x + width / 3, y: CURB + 2.1, z: front - 0.24, width: 1.5 },
    });
  }

  private market(x: number, front: number, width: number): void {
    const back = front - VENUES[2]!.depth;
    const wall = (width - 0.4) / 2 - 0.05;
    for (const i of [-1, 0, 1]) this.furnish('cooler', x - 1.1 + i * 1.82, back + 0.05, 0, 1.8, 2.2, 0.72);
    // Two aisles of shelves back to back, and more along the wall.
    for (const z of [3, 4.6]) for (const turn of [1, -1]) this.kit('shelf').put(x - 1.6 + turn * 0.02, CURB, back + z, (turn * Math.PI) / 2);
    this.block(x - 1.6, CURB, back + 3.8, 0.8, 2, 3.1, THIN);
    for (const z of [2.4, 4, 5.6]) {
      this.kit('shelf').put(x - wall, CURB, back + z, Math.PI / 2);
      this.block(x - wall + 0.18, CURB, back + z, 0.4, 2, 1.5, THIN);
    }
    this.kit('counter').put(x + wall - 1.45, CURB, back + 4.3, -Math.PI / 2);
    this.kit('till').put(x + wall - 1.45, CURB + 1.04, back + 4.6, Math.PI / 2);
    this.block(x + wall - 1.45, CURB, back + 4.3, 0.74, 1.05, 3, THIN);
    for (const z of [3.5, 5]) this.kit('shelf').put(x + wall, CURB, back + z, -Math.PI / 2);
    this.shops.push({
      kind: 'market', x, z: back + 4.5, clerk: { x: x + wall - 0.72, z: back + 4.3 }, customer: { x: x + wall - 2.4, z: back + 4.3 }, door: { x, z: front }, till: [120, 340], guests: [], inside: { back, front, half: width / 2 },
      neon: { word: 'DELI', color: '#58ff8a', x: x + width / 3, y: CURB + 2.1, z: front - 0.24, width: 1.5 },
    });
  }

  /** Dark, loud and deep: a stage at the back, a lit floor in the middle, the bar on one side and seats on the other. */
  private club(x: number, front: number, width: number): void {
    const back = front - VENUES[3]!.depth;
    const wall = (width - 0.4) / 2 - 0.05;
    const room = this.box('indoor');
    // Nobody looks in from the street.
    for (const s of [-1, 1]) room.stand(x + s * (width / 3), CURB + 0.6, front - 0.32, width / 3 - 0.1, 2.7, 0.05, 0x060608);
    room.stand(x, CURB, back + 1.5, width - 0.45, STAGE, 3, 0x0b0b0e);
    room.stand(x, CURB + STAGE - 0.05, back + 3.01, width - 0.45, 0.05, 0.03, 0x8a1fd0);
    this.block(x, CURB, back + 1.5, width - 0.4, STAGE, 3, THIN);
    this.furnish('decks', x, back + 0.95, 0, 2.6, 1.05, 0.85, CURB + STAGE);
    for (const s of [-1, 1]) this.furnish('speaker', x + s * (wall - 0.55), back + 0.7, 0, 0.84, 1.9, 0.57, CURB + STAGE);
    this.furnish('backbar', x + wall, back + 8.2, -Math.PI / 2, 3.6, 2.6, 0.47);
    this.furnish('bar', x + wall - 1.9, back + 8.2, -Math.PI / 2, 3.7, 1.08, 0.74);
    for (const z of [6.9, 7.6, 9.4]) this.furnish('stool', x + wall - 2.63, back + z, 0, 0.36, 0.8, 0.36);
    for (const z of [9.6, 12, 14.4]) this.furnish('booth', x - wall, back + z, Math.PI / 2, 2, 1, 0.75);
    for (const z of [9.6, 12, 14.4]) this.furnish('lowtable', x - wall + 1.25, back + z, 0, 0.5, 0.55, 0.5);
    this.furnish('booth', x + wall, back + 12.6, -Math.PI / 2, 2, 1, 0.75);
    const floor = { x: x - 0.75, z: back + 6, width: 5.6, depth: 5 };
    const guests: Guest[] = [{ x, z: back + 0.45, y: STAGE, heading: 0, does: 'dance', face: CLUB_FACES }, { x: x + 1.75, z: front + 1.15, y: 0, heading: 0, does: 'guard', face: CLUB_FACES + 1 }];
    for (const i of [-1, 0, 1]) guests.push({ x: x + i * 1.9, z: back + 2.1, y: STAGE, heading: 0, does: 'hiphop', face: STAGE_CREW + i + 1 });
    for (let i = 0; i < 9; i++) {
      guests.push({
        x: floor.x - 1.95 + (i % 3) * 1.9 + this.deco.range(-0.3, 0.3), z: floor.z - 1.6 + Math.floor(i / 3) * 1.5 + this.deco.range(-0.25, 0.25), y: 0,
        heading: Math.PI + this.deco.range(-0.8, 0.8), does: i % 2 ? 'house' : 'dance', face: CLUB_FACES + 3 + i,
      });
    }
    this.shops.push({
      kind: 'club', x, z: back + 7, clerk: { x: x + wall - 0.98, z: back + 8.2 }, customer: { x: x + wall - 2.9, z: back + 8.5 }, door: { x, z: front }, till: [400, 900], guests, floor, inside: { back, front, half: width / 2 },
      neon: { word: 'CLUB', color: '#ff2fd0', x: x - width / 3, y: CURB + 2, z: front - 0.24, width: 1.9 },
    });
  }

  /** Counter, racks, shelves, and someone to sell you things. */
  private gunShop(x: number, front: number, width: number): void {
    const back = front - VENUES[0]!.depth;
    const middle = back + (front - 0.3 - back) / 2;
    const inner = width - 0.4;
    const bay = width / 3;

    // What is for sale hangs on the wall behind the counter and lies under its glass.
    const guns = ['gun_rifle', 'gun_shotgun', 'gun_smg', 'gun_pistol'] as const;
    for (const i of [-1, 0, 1]) {
      this.kit('rack').put(x + i * 3.05, CURB + 0.95, back + 0.06, 0);
      for (let row = 0; row < 4; row++) {
        const model = guns[(row + (i === 0 ? 0 : 1)) % (i === 0 ? 4 : 3)]!;
        const small = model === 'gun_pistol';
        const across = small ? [-1.1, -0.7, -0.3, 0.1, 0.5, 0.9] : [-0.72, 0.62];
        for (const a of across) this.kit(model).put(x + i * 3.05 + a, CURB + 1.28 + row * 0.44, back + 0.12, 0, 0xffffff, 1.1, 1.1, 1.1);
      }
    }
    const counter = back + 2.35;
    for (const s of [-1, 1]) {
      this.kit('counter').put(x + s * 1.5, CURB, counter, 0);
      for (let k = 0; k < 5; k++) this.kit(k % 2 ? 'gun_pistol' : 'gun_smg').add(x + s * 1.5 - 1.05 + k * 0.52, CURB + 0.71, counter, 0.9, 0.9, 0.9, 0xffffff, { x: Math.PI / 2, y: 0 });
    }
    this.block(x, CURB, counter, 6, 1.05, 0.74, THIN);
    for (const s of [-1, 1]) for (const z of [back + 4.4, back + 6.05]) {
      const at = x + s * (inner / 2 - 0.05);
      this.kit('shelf').put(at, CURB, z, (-s * Math.PI) / 2);
      this.block(at - s * 0.18, CURB, z, 0.4, 2, 1.5, THIN);
    }
    this.shops.push({
      kind: 'guns', x, z: middle, clerk: { x, z: back + 1.25 }, customer: { x, z: counter + 0.95 }, door: { x, z: front }, till: [300, 700], guests: [], inside: { back, front, half: width / 2 },
      neon: { word: 'GUNS', color: '#ff3a24', x: x + bay, y: CURB + 1.95, z: front - 0.24, width: 1.9 },
    });
  }

  buildings(): void {
    const half = HALF_X - SIDEWALK;
    const corner = 19;
    for (const side of [-1, 1]) {
      for (const end of [-1, 1]) this.building(end * (half - corner / 2), corner, side, end);
      let x = -half + corner;
      const stop = half - corner;
      while (x < stop) {
        let width = this.rnd.range(7.5, 13);
        if (stop - x - width < 7.5) width = stop - x; // no slivers at the end of the row
        this.building(x + width / 2, width, side, 0);
        x += width;
      }
    }
    // Rear yards: a fence down the middle.
    this.shops.sort((a, b) => VENUES.findIndex((v) => v.kind === a.kind) - VENUES.findIndex((v) => v.kind === b.kind));
    this.boxes.stand(0, CURB, 0, 2 * half - 4, 2, 0.12, 0x6b5a48);
    this.block(0, CURB, 0, 2 * half - 4, 2, 0.12);
  }

  streetFurniture(): void {
    const { rnd } = this;
    for (const side of [-1, 1]) {
      const curb = side * (HALF_Z - 0.8);
      for (let x = -56; x <= 56; x += 28) {
        this.staves.stand(x, CURB, curb, 0.5, 0.03, 0.5, 0x2c3033); // base plate, left behind when it snaps
        this.streetLamp(x, curb, side > 0 ? 0 : Math.PI);
      }
      for (let x = -46; x <= 50; x += 12) {
        const height = rnd.range(3.8, 4.8);
        const crown = rnd.range(2.8, 3.8);
        this.tree(x, curb);
        this.solids.push({
          shape: 'ball', x, y: height + 1, z: curb, w: crown * 0.95, h: crown, d: crown, layer: CAMERA_ONLY,
        });
      }
      this.prop('hydrant', side * 22, CURB, curb, () => {
        this.loose.hydrant.put(side * 22, CURB, curb, side > 0 ? 0 : Math.PI, 0xffffff, 1.1, 1.1, 1.1);
        this.post(side * 22, CURB, curb, 0.34, 0.85);
      });
      for (let i = 0; i < 12; i++) {
        const s = rnd.range(0.6, 0.95);
        const x = rnd.pick([-34, 6, 33]) + rnd.range(-1.2, 1.2);
        const z = curb - side * rnd.range(0, 0.7);
        this.prop('bag', x, CURB, z, () => {
          this.loose.bag.put(x, CURB, z, i * 1.9, 0xffffff, s * 1.45, s * 1.35, s * 1.45);
          const across = s * 0.76;
          this.solids.push({ shape: 'ball', x, y: CURB + across / 2, z, w: across, h: across, d: across, layer: THIN });
        });
      }
      for (const end of [-1, 1]) {
        const x = end * (HALF_X - 0.7);
        const lamps: SignalLamp[] = [];
        const lights = (lx: number, top: number, lz: number, avenue: boolean) => {
          (['red', 'amber', 'green'] as const).forEach((light, i) => {
            lamps.push({ index: this.loose.lamps.matrices.length, light, avenue });
            this.loose.lamps.add(lx, top - i * 0.34, lz, 0.25, 0.05, 0.25, 0x333333, avenue ? { x: Math.PI / 2 } : { z: Math.PI / 2 });
          });
        };
        this.prop('signal', x, CURB, curb, () => {
          this.loose.pole.put(x, CURB, curb, end > 0 ? 0 : Math.PI);
          this.post(x, CURB, curb, 0.2, 5.6);
          this.block(x + end * 2.4, 5.5, curb, 5, 0.14, 0.14, THIN);
          this.loose.head.put(x + end * 4.6, 4.7, curb, end > 0 ? 0 : Math.PI, SIGNAL);
          this.block(x + end * 4.6, 4.5, curb, 0.4, 1.1, 0.4, THIN);
          // Avenue drivers come from the south on the east side and from the north on the west side.
          lights(x + end * 4.6, 5.56, curb + end * 0.14, true);
          if (end === side) {
            // Only these two corners have a side street running up to them.
            this.loose.head.put(x - end * 0.15, 3, curb + side * 0.3, (-end * Math.PI) / 2, SIGNAL);
            lights(x - end * 0.29, 3.86, curb + side * 0.3, false);
          }
        });
        this.props[this.props.length - 1]!.lamps = lamps;
      }
    }
    this.subwayEntrance(HALF_X - 1.7, 4);
  }

  /** Litter bins, clear of the walking line down the middle of the sidewalk. */
  trashCans(): void {
    for (const side of [-1, 1]) for (const x of [-62, -28.5, 16, 41, 60]) {
      const z = side * (HALF_Z - 0.75);
      this.prop('can', x, CURB, z, () => {
        this.loose.can.put(x, CURB, z, x, 0xffffff);
        this.post(x, CURB, z, 0.58, 0.9);
      });
    }
  }

  subwayEntrance(x: number, z: number): void {
    const green = 0x1f5a45;
    this.paint.stand(x, CURB, z, 1.7, 0.02, 5, 0x0e0f11);
    for (const s of [-1, 1]) {
      this.boxes.stand(x + s * 0.9, CURB, z, 0.1, 1.1, 5, green);
      this.block(x + s * 0.9, CURB, z, 0.1, 1.1, 5, THIN);
      this.staves.stand(x + s * 0.9, CURB, z - 2.5, 0.12, 2.6, 0.12, green);
      this.blobs.add(x + s * 0.9, 2.9, z - 2.5, 0.45, 0.45, 0.45, 0x8fe0a8);
    }
    this.boxes.stand(x, CURB, z + 2.5, 1.9, 1.1, 0.1, green);
    this.block(x, CURB, z + 2.5, 1.9, 1.1, 0.1, THIN);
  }

  /** A parked car, facing along the traffic beside it. */
  car(x: number, z: number, alongZ: boolean, color: number): void {
    const heading = alongZ ? (x > 0 ? Math.PI : 0) : (z > 0 ? 1 : -1) * (Math.PI / 2);
    const kind = color === TAXI ? 'cab' : PARKED[this.parked.length % PARKED.length]!;
    this.parked.push({ x, z, heading, kind, color });
  }

  parkedCars(): void {
    const { rnd } = this;
    const color = () => (rnd.chance(0.22) ? TAXI : rnd.pick(PAINT));
    for (const side of [-1, 1]) {
      for (let x = -55; x <= 55; x += 5.8) {
        // Keep the hydrant clear, as a real street would.
        if (Math.abs(x - side * 22) > 4 && rnd.chance(0.7)) {
          this.car(x, side * (HALF_Z + 1.2), false, color());
        }
      }
      for (let z = -17; z <= 17; z += 5.8) {
        if (rnd.chance(0.6)) this.car(side * (HALF_X + 1.3), z, true, color());
      }
    }
    // The last places before the avenue belong to the precinct.
    this.parked = this.parked.filter((p) => p.z < 0 || p.x > -52 || p.x < -66);
    // For those who mean to work: an ambulance at the hospital, and a patrol car by the precinct.
    this.parked.push({ x: HOSPITAL.x - 6, z: HOSPITAL.z - 2, heading: Math.PI / 2, kind: 'ambulance', color: 0xf2f2ee }, { x: -61, z: HALF_Z + 1.25, heading: Math.PI / 2, kind: 'police', color: 0xdfe3e8 });
  }
}

/**
 * The road surface. It is tiled and drawn slightly further back than it really is,
 * because one huge flat box hides lane paint that sits 2 cm above it.
 */
function createRoad(look: Look): Mesh[] {
  const material = look.material('asphalt');
  Object.assign(material, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4 });
  // One piece on each side of the river.
  return [[-900, RIVER.west], [RIVER.east, 1000]].map(([from, to]) => {
    const road = new Mesh(new PlaneGeometry(to! - from!, 1600, 25, 40).rotateX(-Math.PI / 2).translate((from! + to!) / 2, 0, 0), material);
    road.receiveShadow = true;
    return road;
  });
}

/** Places everything without touching the page, so collision can be tested outside a browser. */
export function layOutBlock(seed: number): BlockBuilder {
  const b = new BlockBuilder(new Random(seed));
  b.ground();
  b.roadMarkings();
  b.buildings();
  b.streetFurniture();
  b.parkedCars();
  b.trashCans();
  b.neighbors();
  buildNewYork(b);
  return b;
}

export function createBlock(seed: number, look: Look) {
  const b = layOutBlock(seed);
  const group = new Group();
  group.add(...createRoad(look), ...b.still.flatMap((s) => s.build(look)), b.signs.build(), b.city.build(), screens(b.screens, look.time), createWater(look), createSteam(b.steam, look.time));
  for (const { neon: n } of b.shops) {
    const sign = neon(n.word, n.color, n.width);
    sign.position.set(n.x, n.y, n.z);
    group.add(sign);
  }
  // Props need to find the drawn copies that belong to each batch.
  const looseMeshes = new Map(Object.values(b.loose).map((batch) => [batch, batch.build(look)] as const));
  group.add(...[...looseMeshes.values()].flat());
  return { group, moved: new Set([...looseMeshes.values()].flat()), solids: b.solids, glows: b.glows, props: b.props, parked: b.parked, shops: b.shops, looseMeshes, lampMesh: looseMeshes.get(b.loose.lamps)![0]! };
}
