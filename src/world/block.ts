import {
  BoxGeometry, ConeGeometry, CylinderGeometry, Group, IcosahedronGeometry,
  Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry,
} from 'three';
import { CAMERA_ONLY, SOLID, THIN, type Solid } from './solids';
import { STOP_ON_AVENUE, STOP_ON_STREET } from '../traffic/roads';
import { AVENUE, AVENUE_X, BLOCK_X, BLOCK_Z, HALF_X, HALF_Z, STREET, STREET_Z } from './grid';
import type { SignalLamp, PropKind, PropPlan } from './props';
import { Random } from './random';
import { ShapeBatch } from './shapeBatch';
import { SignBatch } from './signs';

const SIDEWALK = 4.5;
const CURB = 0.16;
const ROW_DEPTH = 20;
const FLOOR = 3.3;
const SHOP = 4.4;

const BRICK = [0x8f4a3a, 0xa65f47, 0x7a3f35, 0xb58a68, 0xc2a583, 0x6d5148, 0x9c7b62];
const STONE = [0xb9b2a4, 0x9da3a8, 0xc9bfae, 0x858b92];
const WINDOW = [0x2b3a48, 0x35485a, 0x223040, 0x44586a];
const PAINT = [0x2f4b6e, 0x8b2f2a, 0xcfd2d4, 0x2b2d31, 0x54685a, 0xdedacf];
const CAB = 0xf0b323;

const lambert = (flatShading = false) => new MeshLambertMaterial({ flatShading });

class BlockBuilder {
  boxes = new ShapeBatch(new BoxGeometry(), lambert());
  paint = new ShapeBatch(new BoxGeometry(), lambert(), false);
  glass = new ShapeBatch(new PlaneGeometry(), lambert(), false);
  cylinders = new ShapeBatch(new CylinderGeometry(0.5, 0.5, 1, 12), lambert());
  cones = new ShapeBatch(new ConeGeometry(0.5, 1, 12), lambert());
  blobs = new ShapeBatch(new IcosahedronGeometry(0.5, 1), lambert(true));
  /** Things that can be knocked over are kept apart, so the rest of the city never has to be updated. */
  loose = {
    boxes: new ShapeBatch(new BoxGeometry(), lambert()),
    cylinders: new ShapeBatch(new CylinderGeometry(0.5, 0.5, 1, 12), lambert()),
    blobs: new ShapeBatch(new IcosahedronGeometry(0.5, 1), lambert(true)),
    lamps: new ShapeBatch(new IcosahedronGeometry(0.5, 1), new MeshBasicMaterial(), false),
  };
  signs = new SignBatch();
  solids: Solid[] = [];
  props: PropPlan[] = [];
  nextShop = 0;

  constructor(private rnd: Random) {}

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
  private block(x: number, base: number, z: number, w: number, h: number, d: number, layer = SOLID): void {
    this.solids.push({ shape: 'box', x, y: base + h / 2, z, w, h, d, layer });
  }

  /** Collision for a post. Posts stop the player but not the camera, which would jump at each one. */
  private post(x: number, base: number, z: number, diameter: number, h: number): void {
    this.solids.push({ shape: 'cylinder', x, y: base + h / 2, z, w: diameter, h, d: diameter, layer: THIN });
  }

  ground(): void {
    // The middle slab is our block. The others are empty lots for later steps.
    for (let i = -3; i <= 3; i++) {
      for (let j = -6; j <= 6; j++) {
        this.block(i * (BLOCK_X + AVENUE), 0, j * (BLOCK_Z + STREET), BLOCK_X, CURB, BLOCK_Z);
        this.paint.stand(
          i * (BLOCK_X + AVENUE), 0, j * (BLOCK_Z + STREET),
          BLOCK_X, CURB, BLOCK_Z, i || j ? 0x7f807c : 0x9b9a94,
        );
      }
    }
  }

  roadMarkings(): void {
    const white = 0xd9d9d2;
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
    this.paint.stand(x, 0, z, 0.16, 0.02, 2.2, 0xd9d9d2, { y: yaw });
    for (const s of [-1, 1]) {
      const along = 0.78;
      const across = s * 0.28;
      this.paint.stand(
        x + dx * along + dz * across, 0, z + dz * along - dx * across, 0.16, 0.02, 0.95, 0xd9d9d2, { y: yaw - s * 0.65 },
      );
    }
  }

  /** Windows across one wall. (nx, nz) points out of the wall. */
  windows(
    cx: number, cz: number, width: number, nx: number, nz: number,
    base: number, floors: number, spacing = 2.4,
  ): void {
    const count = Math.max(1, Math.floor((width - 1) / spacing));
    const yaw = Math.atan2(nx, nz);
    for (let f = 0; f < floors; f++) {
      for (let c = 0; c < count; c++) {
        const along = (c - (count - 1) / 2) * spacing;
        this.glass.add(
          cx + nx * 0.03 + nz * along, base + f * FLOOR + 1.75, cz + nz * 0.03 + nx * along,
          1.2, 1.8, 1, this.rnd.pick(WINDOW), { y: yaw },
        );
      }
    }
  }

  shopfront(x: number, z: number, width: number, nx: number, nz: number): void {
    const { rnd } = this;
    const shop = this.nextShop++;
    const yaw = Math.atan2(nx, nz);
    const out = (d: number): [number, number] => [x + nx * d, z + nz * d];

    const [gx, gz] = out(0.04);
    this.glass.add(gx, CURB + 1.5, gz, width - 1.2, 2.5, 1, 0x1d2a33, { y: yaw });
    const [dx, dz] = out(0.08);
    const doorAt = width / 2 - 1.5;
    this.boxes.stand(dx + nz * doorAt, CURB, dz + nx * doorAt, 1.1, 2.4, 0.12, 0x4a3426, { y: yaw });

    const signWidth = Math.min(width - 0.8, 11);
    const [bx, bz] = out(0.1);
    this.boxes.add(bx, 3.75, bz, signWidth + 0.2, 1.1, 0.2, 0x22252a, { y: yaw });
    const [sx, sz] = out(0.22);
    this.signs.add(shop, sx, 3.75, sz, signWidth, signWidth / 10.7 > 0.95 ? 0.95 : signWidth / 10.7, yaw);

    if (rnd.chance(0.7)) {
      const [ax, az] = out(0.75);
      const tilt = { y: yaw, x: 0.35 };
      this.boxes.add(ax, 2.95, az, width - 1, 0.08, 1.5, rnd.pick([0x8b2f2a, 0x1f5a3c, 0x2f4b6e, 0xd8cfb8]), tilt);
      this.solids.push({
        shape: 'box', x: ax, y: 2.95, z: az, w: width - 1, h: 0.08, d: 1.5, turn: tilt, layer: CAMERA_ONLY,
      });
    }
  }

  fireEscape(x: number, z: number, nz: number, floors: number): void {
    const iron = 0x26282b;
    for (let f = 1; f < floors; f++) {
      const y = SHOP + f * FLOOR + 0.5;
      this.boxes.add(x, y, z + nz * 0.6, 4, 0.08, 1.2, iron);
      this.boxes.add(x, y + 0.95, z + nz * 1.18, 4, 0.06, 0.06, iron);
      this.boxes.add(x, y + 0.5, z + nz * 1.18, 4, 0.04, 0.04, iron);
      for (const end of [-1.97, 0, 1.97]) this.boxes.add(x + end, y + 0.5, z + nz * 1.18, 0.06, 1, 0.06, iron);
      if (f < floors - 1) {
        const lean = (f % 2 ? 1 : -1) * Math.atan2(FLOOR, 2.6);
        this.boxes.add(x, y + FLOOR / 2, z + nz * 0.75, Math.hypot(FLOOR, 2.6), 0.08, 0.6, iron, { z: lean });
      }
    }
  }

  waterTank(x: number, roof: number, z: number): void {
    const wood = 0x6f4e37;
    for (const i of [-1, 1]) for (const j of [-1, 1]) {
      this.boxes.stand(x + i * 0.95, roof, z + j * 0.95, 0.16, 2.6, 0.16, 0x3a3532);
    }
    this.cylinders.stand(x, roof + 2.6, z, 3.2, 3.2, 3.2, wood);
    this.cones.stand(x, roof + 5.8, z, 3.5, 1.2, 3.5, 0x4d3a2c);
  }

  /** side is -1 for the north row and 1 for the south row; avenue is the end it stands on, or 0. */
  building(x: number, width: number, side: number, avenue: number): void {
    const { rnd } = this;
    const front = side * (HALF_Z - SIDEWALK);
    const back = front - side * ROW_DEPTH;
    const z = (front + back) / 2;
    const tower = avenue !== 0;
    const floors = tower ? rnd.int(9, 14) : rnd.int(3, 6);
    const color = rnd.pick(tower && rnd.chance(0.5) ? STONE : BRICK);
    const top = SHOP + floors * FLOOR;

    this.boxes.stand(x, 0, z, width, top, ROW_DEPTH, color);
    this.block(x, 0, z, width, top, ROW_DEPTH);
    this.boxes.stand(x, 0, front + side * 0.02, width - 0.02, SHOP - 0.15, 0.1, rnd.pick([0x3b3f45, 0x5a4a3c, 0x6b6a64]));
    this.boxes.stand(x, top, front + side * 0.15, width, 0.7, 0.9, 0x5e564c); // cornice
    this.boxes.stand(x, top, back - side * -0.15, width, 0.5, 0.3, color);
    this.windows(x, front, width, 0, side, SHOP, floors);
    this.windows(x, back, width, 0, -side, SHOP, floors, 3.2);
    if (tower) {
      const wall = x + (avenue * width) / 2;
      this.windows(wall, z, ROW_DEPTH, avenue, 0, SHOP, floors);
      this.shopfront(wall, z, ROW_DEPTH - 3, avenue, 0);
    }
    this.shopfront(x, front + side * 0.07, width, 0, side);

    let roof = top;
    if (tower && rnd.chance(0.75)) {
      // Stepped-back upper floors, as on older Manhattan towers.
      const extra = rnd.int(4, 8);
      const w = width * 0.65;
      const d = ROW_DEPTH * 0.65;
      this.boxes.stand(x, top, z, w, extra * FLOOR, d, color);
      for (const n of [-1, 1]) {
        this.windows(x, z + (n * d) / 2, w, 0, n, top, extra);
        this.windows(x + (n * w) / 2, z, d, n, 0, top, extra);
      }
      roof = top + extra * FLOOR;
    } else {
      this.boxes.stand(x - width * 0.2, top, z - side * 4, 2.4, 2.6, 3, 0x6a625a); // stair hut
      this.boxes.stand(x + width * 0.2, top, z - side * 5, 1.6, 1, 1.6, 0x9aa0a4); // roof unit
    }
    if (tower || rnd.chance(0.35)) this.waterTank(x, roof, z + (roof === top ? side * 3 : 0));
    if (!tower && rnd.chance(0.65)) this.fireEscape(x, front, side, floors);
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
    this.boxes.stand(0, CURB, 0, 2 * half - 4, 2, 0.12, 0x6b5a48);
    this.block(0, CURB, 0, 2 * half - 4, 2, 0.12);
  }

  streetFurniture(): void {
    const { rnd } = this;
    const metal = 0x3d4246;
    for (const side of [-1, 1]) {
      const curb = side * (HALF_Z - 0.8);
      for (let x = -56; x <= 56; x += 28) {
        this.cylinders.stand(x, CURB, curb, 0.42, 0.05, 0.42, 0x2c3033); // base plate, left behind when it snaps
        this.prop('lamp', x, CURB, curb, () => {
          this.loose.cylinders.stand(x, CURB, curb, 0.18, 7.5, 0.18, metal);
          this.post(x, CURB, curb, 0.18, 7.5);
          this.loose.boxes.stand(x, 7.5, curb + side * 1.1, 0.12, 0.12, 2.4, metal);
          this.loose.boxes.stand(x, 7.35, curb + side * 2.2, 0.3, 0.14, 0.8, 0xe8e2c8);
          this.block(x, 7.4, curb + side * 1.4, 0.2, 0.2, 2.4, THIN);
        });
      }
      for (let x = -46; x <= 50; x += 12) {
        const height = rnd.range(3.8, 4.8);
        const crown = rnd.range(2.8, 3.8);
        this.paint.stand(x, CURB, curb, 1.4, 0.03, 1.4, 0x4a3b2c);
        this.cylinders.stand(x, CURB, curb, 0.24, height, 0.24, 0x55422f);
        this.post(x, CURB, curb, 0.24, height);
        this.solids.push({
          shape: 'ball', x, y: height + 1, z: curb, w: crown * 0.95, h: crown, d: crown, layer: CAMERA_ONLY,
        });
        this.blobs.add(x, height + 1, curb, crown, crown * 0.95, crown, rnd.pick([0x4f7a3a, 0x5d8742, 0x426b35]));
      }
      this.cylinders.stand(side * 22, CURB, curb, 0.4, 0.06, 0.4, 0x2c3033);
      this.prop('hydrant', side * 22, CURB, curb, () => {
        this.loose.cylinders.stand(side * 22, CURB, curb, 0.34, 0.75, 0.34, 0xb3332a);
        this.post(side * 22, CURB, curb, 0.34, 0.85);
        this.loose.blobs.add(side * 22, CURB + 0.78, curb, 0.36, 0.3, 0.36, 0xb3332a);
        this.loose.cylinders.add(side * 22, CURB + 0.52, curb, 0.16, 0.56, 0.16, 0xd8d2c0, { z: Math.PI / 2 });
      });
      for (let i = 0; i < 12; i++) {
        const s = rnd.range(0.6, 0.95);
        const x = rnd.pick([-34, 6, 33]) + rnd.range(-1.2, 1.2);
        const z = curb - side * rnd.range(0, 0.7);
        this.prop('bag', x, CURB, z, () => {
          this.loose.blobs.add(x, CURB + s * 0.38, z, s, s * 0.8, s, 0x1d1e21);
          const across = s * 0.76;
          this.solids.push({ shape: 'ball', x, y: CURB + across / 2, z, w: across, h: across, d: across, layer: THIN });
        });
      }
      for (const end of [-1, 1]) {
        const x = end * (HALF_X - 0.7);
        this.cylinders.stand(x, CURB, curb, 0.46, 0.05, 0.46, 0x2c3033);
        const lamps: SignalLamp[] = [];
        const lights = (lx: number, top: number, lz: number, avenue: boolean) => {
          (['red', 'amber', 'green'] as const).forEach((light, i) => {
            lamps.push({ index: this.loose.lamps.matrices.length, light, avenue });
            const flat = avenue ? [0.26, 0.14] as const : [0.14, 0.26] as const;
            this.loose.lamps.add(lx, top - i * 0.33, lz, flat[0], 0.26, flat[1], 0x333333);
          });
        };
        this.prop('signal', x, CURB, curb, () => {
          this.loose.cylinders.stand(x, CURB, curb, 0.2, 5.6, 0.2, metal);
          this.post(x, CURB, curb, 0.2, 5.6);
          this.loose.boxes.stand(x + end * 2.4, 5.5, curb, 5, 0.14, 0.14, metal);
          this.block(x + end * 2.4, 5.5, curb, 5, 0.14, 0.14, THIN);
          this.loose.boxes.stand(x + end * 4.6, 4.5, curb, 0.4, 1.1, 0.4, CAB);
          this.block(x + end * 4.6, 4.5, curb, 0.4, 1.1, 0.4, THIN);
          // Avenue drivers come from the south on the east side and from the north on the west side.
          lights(x + end * 4.6, 5.38, curb + end * 0.2, true);
          if (end === side) {
            // Only these two corners have a side street running up to them.
            this.loose.boxes.stand(x - end * 0.15, 3, curb + side * 0.3, 0.4, 1.1, 0.4, CAB);
            lights(x - end * 0.35, 3.88, curb + side * 0.3, false);
          }
        });
        this.props[this.props.length - 1]!.lamps = lamps;
      }
    }
    this.subwayEntrance(HALF_X - 1.7, 4);
  }

  /** Litter bins, clear of the walking line down the middle of the sidewalk. */
  trashCans(): void {
    const green = 0x2f4a3d;
    for (const side of [-1, 1]) for (const x of [-62, -28.5, 16, 41, 60]) {
      const z = side * (HALF_Z - 0.75);
      this.prop('can', x, CURB, z, () => {
        this.loose.cylinders.stand(x, CURB, z, 0.56, 0.86, 0.56, green);
        this.loose.cylinders.stand(x, CURB + 0.82, z, 0.62, 0.07, 0.62, 0x22352c);
        this.loose.blobs.add(x, CURB + 0.88, z, 0.46, 0.2, 0.46, 0xc9c2b2);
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
      this.cylinders.stand(x + s * 0.9, CURB, z - 2.5, 0.12, 2.6, 0.12, green);
      this.blobs.add(x + s * 0.9, 2.9, z - 2.5, 0.45, 0.45, 0.45, 0x8fe0a8);
    }
    this.boxes.stand(x, CURB, z + 2.5, 1.9, 1.1, 0.1, green);
    this.block(x, CURB, z + 2.5, 1.9, 1.1, 0.1, THIN);
  }

  /** A parked car: simpler than the one you drive, but heavy, and it can be shunted. */
  car(x: number, z: number, alongZ: boolean, color: number): void {
    this.prop('car', x, 0, z, () => this.carShapes(x, z, alongZ, color));
  }

  private carShapes(x: number, z: number, alongZ: boolean, color: number): void {
    const { boxes, cylinders } = this.loose;
    const y = alongZ ? Math.PI / 2 : 0;
    const at = (f: number, s: number): [number, number] => (alongZ ? [x + s, z - f] : [x + f, z + s]);
    boxes.stand(x, 0.35, z, 4.5, 0.65, 1.8, color, { y });
    const [cx, cz] = at(-0.25, 0);
    // Reaches the road, so feet cannot slide under the bumper.
    this.block(x, 0, z, alongZ ? 1.8 : 4.5, 1, alongZ ? 4.5 : 1.8);
    this.block(cx, 1, cz, alongZ ? 1.6 : 2.3, 0.58, alongZ ? 2.3 : 1.6);
    boxes.stand(cx, 1, cz, 2.3, 0.55, 1.6, 0x1f2830, { y });
    boxes.stand(cx, 1.5, cz, 2, 0.08, 1.55, color, { y });
    if (color === CAB) boxes.stand(cx, 1.58, cz, 0.3, 0.2, 0.8, 0xf6f1df, { y });
    for (const f of [-1.4, 1.4]) for (const s of [-0.82, 0.82]) {
      const [wx, wz] = at(f, s);
      cylinders.add(wx, 0.34, wz, 0.68, 0.24, 0.68, 0x17181a, { y, x: Math.PI / 2 });
    }
  }

  parkedCars(): void {
    const { rnd } = this;
    const color = () => (rnd.chance(0.22) ? CAB : rnd.pick(PAINT));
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
  }
}

/**
 * The road surface. It is tiled and drawn slightly further back than it really is,
 * because one huge flat box hides lane paint that sits 2 cm above it.
 */
function createRoad(): Mesh {
  const road = new Mesh(
    new PlaneGeometry(1000, 1000, 25, 25).rotateX(-Math.PI / 2),
    new MeshLambertMaterial({ color: 0x3a3c40, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4 }),
  );
  road.receiveShadow = true;
  return road;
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
  return b;
}

export function createBlock(seed: number) {
  const b = layOutBlock(seed);
  const group = new Group();
  group.add(createRoad(), ...[b.boxes, b.paint, b.glass, b.cylinders, b.cones, b.blobs].map((s) => s.build()), b.signs.build());
  // Props need to find the drawn copy that belongs to each batch.
  const looseMeshes = new Map(Object.values(b.loose).map((batch) => [batch, batch.build()] as const));
  group.add(...looseMeshes.values());
  return { group, solids: b.solids, props: b.props, looseMeshes, lampMesh: looseMeshes.get(b.loose.lamps)! };
}
