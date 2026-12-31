import { BufferAttribute, BufferGeometry, CapsuleGeometry, CylinderGeometry, LatheGeometry, SphereGeometry, Vector2 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SIZES, type CarKind } from './ride';
import { paint, slab } from './shapes';

/*
 * Car bodies are lofted: an outline is swept from the back bumper to the front one while its width and
 * height follow curves, the way a boat hull is drawn. Shapes are our own, not any real or game car.
 * The origin is on the road under the middle of the car; it faces +z and its left is +x.
 */

type Curve = [z: number, value: number][];

interface Design {
  /** Top of the bodywork along the car, half its width, and its lower edge. */
  deck: Curve;
  half: Curve;
  sill: Curve;
  /** Windows and roof, if they are separate from the body. base and top say where they start and end. */
  cabin?: { base: [number, number, number]; top: [number, number, number]; from: number; to: number };
}

const DESIGNS: Record<Exclude<CarKind, 'cab'>, Design> = {
  coupe: {
    deck: [[-2.15, 0.7], [-2.08, 0.87], [-1.7, 0.95], [-0.9, 0.95], [0.55, 0.92], [1.1, 0.88], [1.75, 0.8], [2.05, 0.73], [2.15, 0.64]],
    half: [[-2.15, 0.68], [-2, 0.83], [-1.35, 0.9], [-0.3, 0.865], [0.5, 0.865], [1.35, 0.9], [1.9, 0.82], [2.08, 0.75], [2.15, 0.67]],
    sill: [[-2.15, 0.36], [-1.95, 0.27], [0, 0.2], [1.95, 0.22], [2.15, 0.3]],
    cabin: { base: [-1.55, 0.78, 0.77], top: [-0.8, -0.02, 0.56], from: 0.9, to: 1.31 },
  },
  sedan: {
    deck: [[-2.3, 0.72], [-2.22, 0.92], [-1.8, 0.98], [-1, 0.97], [0.8, 0.95], [1.25, 0.92], [1.95, 0.86], [2.2, 0.79], [2.3, 0.7]],
    half: [[-2.3, 0.72], [-2.15, 0.84], [-1.4, 0.9], [0, 0.88], [1.4, 0.9], [2.05, 0.84], [2.22, 0.78], [2.3, 0.7]],
    sill: [[-2.3, 0.38], [-2.1, 0.28], [0, 0.22], [2.1, 0.24], [2.3, 0.32]],
    cabin: { base: [-1.6, 1.02, 0.79], top: [-1.02, 0.22, 0.6], from: 0.94, to: 1.4 },
  },
  van: {
    deck: [[-2.7, 1.95], [-2.62, 2.2], [-2.3, 2.28], [0.4, 2.28], [0.85, 2.2], [1.75, 1.28], [2, 1.14], [2.5, 1.02], [2.63, 0.94], [2.7, 0.84]],
    half: [[-2.7, 0.93], [-2.6, 0.98], [-1, 1], [1, 1], [2.2, 0.96], [2.55, 0.9], [2.7, 0.8]],
    sill: [[-2.7, 0.36], [-2.5, 0.3], [0, 0.25], [2.5, 0.27], [2.7, 0.36]],
  },
};

/** Half the outline seen from the front, from the lower edge up and over to the middle, as shares of width and height. */
const OUTLINE: [number, number][] = [
  [0.9, 0], [0.975, 0.1], [1, 0.32], [1, 0.52], [0.985, 0.7], [0.96, 0.85], [0.92, 0.94], [0.85, 0.985], [0.7, 1.008], [0.36, 1.025], [0, 1.03],
];
const VAN_OUTLINE: [number, number][] = [
  [0.92, 0], [0.98, 0.06], [1, 0.2], [1, 0.36], [0.99, 0.55], [0.965, 0.76], [0.945, 0.9], [0.89, 0.965], [0.74, 0.995], [0.38, 1.008], [0, 1.012],
];
const ACROSS = OUTLINE.length * 2 - 2; // steps from one lower edge to the other
const STATIONS = 54;
const ARCH = 0.415;
const WHEEL = 0.34;

function along(curve: Curve, z: number): number {
  let i = 0;
  while (i < curve.length - 2 && z > curve[i + 1]![0]) i++;
  const [z0, a] = curve[i]!;
  const [z1, b] = curve[i + 1]!;
  const t = Math.max(0, Math.min(1, (z - z0) / (z1 - z0)));
  // Slopes at both ends come from the neighbors, which rounds the corners of the curve.
  const slope = (k: number) => {
    const p = curve[Math.max(0, k - 1)]!;
    const n = curve[Math.min(curve.length - 1, k + 1)]!;
    return (n[1] - p[1]) / (n[0] - p[0]);
  };
  const h = z1 - z0;
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * a + (t3 - 2 * t2 + t) * h * slope(i) + (3 * t2 - 2 * t3) * b + (t3 - t2) * h * slope(i + 1);
}

/** A point on the bodywork: z along the car, f from 0 (left lower edge) to ACROSS (right one). */
function surface(design: Design, outline: [number, number][], z: number, f: number): [number, number, number] {
  const mirrored = f > ACROSS / 2;
  const g = mirrored ? ACROSS - f : f;
  const i = Math.min(outline.length - 2, Math.floor(g));
  const [x0, y0] = outline[i]!;
  const [x1, y1] = outline[i + 1]!;
  const low = along(design.sill, z);
  const x = (x0 + (x1 - x0) * (g - i)) * along(design.half, z);
  return [mirrored ? -x : x, low + (y0 + (y1 - y0) * (g - i)) * (along(design.deck, z) - low), z];
}

function mesh(points: number[], faces: number[], colors?: number[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  if (colors) g.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  g.setIndex(faces);
  g.computeVertexNormals();
  return g;
}

function hull(design: Design, outline: [number, number][], axle: number): BufferGeometry {
  const points: number[] = [];
  const faces: number[] = [];
  const shade: number[] = [];
  const back = design.deck[0]![0];
  const front = design.deck[design.deck.length - 1]![0];
  const wide = ACROSS + 1;
  for (let s = 0; s <= STATIONS; s++) {
    // Closer together at both ends, where the shape turns fastest.
    const t = s / STATIONS;
    const z = back + (front - back) * (t - Math.sin(t * Math.PI * 2) * 0.075);
    for (let j = 0; j < wide; j++) {
      const p = surface(design, outline, z, j);
      const off = Math.min(Math.abs(z - axle), Math.abs(z + axle));
      const g = Math.min(j, ACROSS - j);
      let dark = g === 0 ? 0.12 : g === 1 ? 0.3 : 1;
      if (off < ARCH && g < 6) {
        const arch = WHEEL + Math.sqrt(ARCH * ARCH - off * off);
        if (p[1] < arch) {
          p[1] = arch;
          dark = 0.5;
        }
      }
      const { cabin } = design;
      if (cabin && g > 7 && z > cabin.base[0] + 0.1 && z < cabin.base[1] - 0.1) dark = 0.05; // inside the car
      points.push(...p);
      shade.push(dark, dark, dark);
    }
  }
  for (let s = 0; s < STATIONS; s++) for (let j = 0; j < ACROSS; j++) {
    const a = s * wide + j;
    faces.push(a, a + 1, a + wide, a + 1, a + wide + 1, a + wide);
  }
  // Both ends are closed with a fan around their middle.
  for (const s of [0, STATIONS]) {
    const centre = points.length / 3;
    const z = s === 0 ? back - 0.015 : front + 0.015;
    points.push(0, (along(design.deck, z) + along(design.sill, z)) / 2, z);
    shade.push(1, 1, 1);
    for (let j = 0; j < wide; j++) {
      const a = s * wide + j;
      const b = s * wide + ((j + 1) % wide);
      if (s === 0) faces.push(centre, b, a);
      else faces.push(centre, a, b);
    }
  }
  return mesh(points, faces, shade);
}

/** A patch lying just above the bodywork, for seams, windows painted dark, and the like. */
function patch(
  design: Design, outline: [number, number][], color: number,
  z0: number, z1: number, f0: number, f1: number, lift = 0.006, taper = 0,
): BufferGeometry {
  const across = Math.max(1, Math.round((f1 - f0) * 2));
  const steps = Math.max(1, Math.round((z1 - z0) / 0.12));
  const points: number[] = [];
  const faces: number[] = [];
  for (let s = 0; s <= steps; s++) for (let j = 0; j <= across; j++) {
    const f = f0 + ((f1 - f0) * j) / across;
    const z = z0 + ((z1 - taper * (j / across) - z0) * s) / steps;
    points.push(...surface(design, outline, z, f));
    if (s < steps && j < across) {
      const a = s * (across + 1) + j;
      faces.push(a, a + 1, a + across + 1, a + 1, a + across + 2, a + across + 1);
    }
  }
  const g = mesh(points, faces);
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + n.getX(i) * lift, p.getY(i) + n.getY(i) * lift, p.getZ(i) + n.getZ(i) * lift);
  return paint(g, color);
}

/** The inside of a wheel arch, so nothing shows through above the tire. */
function liner(z: number, left: boolean): BufferGeometry {
  const g = new CylinderGeometry(ARCH + 0.012, ARCH + 0.012, 0.36, 14, 1, true, 0, Math.PI).rotateZ(Math.PI / 2);
  const index = g.getIndex()!;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    index.setX(i, index.getX(i + 1));
    index.setX(i + 1, a);
  }
  g.computeVertexNormals();
  return paint(g.translate((left ? 1 : -1) * 0.64, WHEEL, z), 0x0b0c0d);
}

interface RingPoint { x: number; z: number; pillar: boolean }

/** A rectangle with round corners, seen from above, always with the same number of points. */
function ring(back: number, front: number, half: number, corner: number): RingPoint[] {
  const out: RingPoint[] = [];
  const zs = [back, front];
  const sides = 10;
  const turn = 5;
  const ends = 6;
  // Left side forward, front, right side backward, rear.
  for (const [sx, end] of [[1, 1], [-1, 0]] as const) {
    const from = zs[1 - end]! + (end ? corner : -corner);
    const to = zs[end]! + (end ? -corner : corner);
    for (let i = 0; i <= sides; i++) out.push({ x: sx * half, z: from + ((to - from) * i) / sides, pillar: i === 4 });
    for (let i = 1; i < turn; i++) {
      const a = (i / turn) * (Math.PI / 2);
      out.push({ x: sx * (half - corner + corner * Math.cos(a)), z: to + (end ? 1 : -1) * corner * Math.sin(a), pillar: true });
    }
    for (let i = 0; i <= ends; i++) {
      out.push({ x: sx * (half - corner) * (1 - (2 * i) / ends), z: zs[end]!, pillar: i === 0 });
    }
    for (let i = 1; i < turn; i++) {
      const a = (i / turn) * (Math.PI / 2);
      out.push({ x: -sx * (half - corner + corner * Math.sin(a)), z: to + (end ? 1 : -1) * corner * Math.cos(a), pillar: true });
    }
  }
  return out;
}

function cabin(c: NonNullable<Design['cabin']>): { frame: BufferGeometry; glass: BufferGeometry } {
  const [b0, b1, bw] = c.base;
  const [t0, t1, tw] = c.top;
  const levels: [number, number][] = [[0, 0], [0.3, 0.02], [0.62, 0.035], [0.9, 0.015], [1, 0]]; // height, bulge
  const points: number[] = [];
  let count = 0;
  let pillars: boolean[] = [];
  const add = (back: number, front: number, half: number, y: number, corner: number) => {
    const r = ring(back, front, half, corner);
    count = r.length;
    pillars = r.map((p) => p.pillar);
    for (const p of r) points.push(p.x, y, p.z);
  };
  for (const [v, bulge] of levels) {
    add(b0 + (t0 - b0) * v - bulge, b1 + (t1 - b1) * v + bulge, bw + (tw - bw) * v + bulge, c.from + (c.to - c.from) * v, 0.16 + 0.06 * v);
  }
  const middle = (t0 + t1) / 2;
  for (const [share, up] of [[0.92, 0.028], [0.6, 0.05], [0.02, 0.06]] as const) {
    add(middle + (t0 - middle) * share, middle + (t1 - middle) * share, tw * share, c.to + up, 0.2 * share);
  }
  const rows = points.length / 3 / count;
  const frame: number[] = [];
  const glass: number[] = [];
  for (let r = 0; r < rows - 1; r++) for (let i = 0; i < count; i++) {
    const next = (i + 1) % count;
    const [a, b, d, e] = [r * count + i, r * count + next, (r + 1) * count + i, (r + 1) * count + next];
    const solid = r >= 3 || pillars[i]!;
    (solid ? frame : glass).push(a, d, b, b, d, e);
  }
  const white = points.map(() => 1);
  // Points nobody uses are harmless, and keeping them lets both halves dent the same way.
  return { frame: mesh(points, frame, white), glass: mesh(points, glass) };
}

export interface Bodywork {
  /** White, to be tinted with the car's color. */
  paint: BufferGeometry;
  glass: BufferGeometry | null;
  /** Bumpers, lamps, seams and everything else with colors of its own. */
  trim: BufferGeometry;
  /** Where brake lights and indicators go: across, up, along. */
  tail: [number, number, number];
  nose: [number, number, number];
  /** Where the driver's hips are, or null when the windows are too dark to see in. */
  seat: [number, number, number] | null;
}

const DARK = 0x15171a;
const SEAM = 0x0c0d0f;
const CHROME = 0xb9bec2;
const LENS = 0xf3f0e2;
const INK = 0x0d1216;

function build(kind: CarKind): Bodywork {
  const design = DESIGNS[kind === 'cab' ? 'sedan' : kind];
  const { length, axle } = SIZES[kind];
  const outline = kind === 'van' ? VAN_OUTLINE : OUTLINE;
  const end = length / 2;
  const both = (make: (left: boolean) => BufferGeometry) => [make(true), make(false)];
  const onSides = (color: number, z0: number, z1: number, f0: number, f1: number, lift?: number, taper = 0) =>
    both((left) => {
      const g = patch(design, outline, color, z0, z1, f0, f1, lift, taper);
      if (left) return g;
      // Mirrored, with the triangles turned around so they still face out.
      const p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) p.setX(i, -p.getX(i));
      const index = g.getIndex()!;
      for (let i = 0; i < index.count; i += 3) {
        const a = index.getX(i);
        index.setX(i, index.getX(i + 1));
        index.setX(i + 1, a);
      }
      g.computeVertexNormals();
      return g;
    });
  const seam = (z: number, f0: number, f1: number) => onSides(SEAM, z, z + 0.014, f0, f1, 0.003);

  const paintwork = [hull(design, outline, axle)];
  let glass: BufferGeometry | null = null;
  const trim: BufferGeometry[] = [
    slab(DARK, 1.5, 0.36, length - 0.5, 0.42, 0), // the underside, seen through the wheel arches
  ];
  if (design.cabin) {
    const c = cabin(design.cabin);
    paintwork.push(c.frame);
    glass = c.glass;
    const [zb, zf, w] = design.cabin.base;
    const y = design.cabin.from + 0.06;
    for (const s of [-1, 1]) {
      trim.push(slab(DARK, 0.42, 0.3, 0.12, y + 0.13, zb + 0.95, { sides: 0.05 }, s * 0.36));
      paintwork.push(slab(0xffffff, 0.2, 0.12, 0.13, y + 0.06, zf - 0.38, { front: 0.03, sides: 0.02 }, s * (w + 0.13)));
      trim.push(slab(DARK, 0.15, 0.09, 0.01, y + 0.06, zf - 0.45, {}, s * (w + 0.13)));
    }
    trim.push(slab(DARK, 1.3, 0.07, 0.3, y - 0.01, zf - 0.32));
  }

  const nose: [number, number, number] = [0.6, { coupe: 0.55, sedan: 0.6, cab: 0.6, van: 0.72 }[kind], end - 0.03];
  const tail: [number, number, number] = [0.6, kind === 'van' ? 0.95 : 0.7, -end];
  if (kind === 'van') {
    trim.push(
      patch(design, outline, INK, 0.98, 1.74, 7.3, ACROSS - 7.3), // windshield
      ...onSides(INK, 0.35, 1.25, 4.1, 6.1, 0.007, 0.35),
      ...seam(0.25, 1.4, 6.6), ...seam(1.4, 1.4, 4.2), ...seam(-1.1, 1.4, 6.6),
      slab(SEAM, 0.015, 1.5, 0.02, 1.2, -end - 0.01),
    );
  } else {
    const doors = kind === 'coupe' ? [-0.62, 0.72] : [-1.0, -0.12, 0.86];
    for (const z of doors) trim.push(...seam(z, 1.3, 6.5));
    for (const z of doors.slice(0, -1)) trim.push(...onSides(CHROME, z + 0.1, z + 0.28, 4.3, 4.55, 0.016));
    trim.push(...seam(axle - 0.62 + 0.95, 6.4, 7));
    if (kind === 'coupe') trim.push(patch(design, outline, 0xeee3cc, -1.95, 2, 9.15, 9.6), patch(design, outline, 0xeee3cc, -1.95, 2, ACROSS - 9.6, ACROSS - 9.15));
  }
  trim.push(
    // Bumpers follow the bodywork around the corners.
    patch(design, outline, DARK, end - 0.24, end - 0.005, 0.2, 2.1, 0.022), patch(design, outline, DARK, end - 0.24, end - 0.005, ACROSS - 2.1, ACROSS - 0.2, 0.022),
    patch(design, outline, DARK, -end + 0.005, -end + 0.24, 0.2, 2.1, 0.022), patch(design, outline, DARK, -end + 0.005, -end + 0.24, ACROSS - 2.1, ACROSS - 0.2, 0.022),
    slab(DARK, 1.15, 0.13, 0.07, 0.4, end, { front: 0.02 }), slab(DARK, 1.3, 0.13, 0.07, 0.45, -end, { back: 0.02 }),
    slab(INK, 0.62, 0.1, 0.04, nose[1], end + 0.004), // grille
    slab(CHROME, 0.6, 0.012, 0.05, nose[1], end + 0.004), slab(CHROME, 0.64, 0.014, 0.05, nose[1] + 0.055, end + 0.004),
    slab(0xe9e4d2, 0.32, 0.14, 0.03, 0.57, -end - 0.025), // plate
    ...both((left) => new CylinderGeometry(0.035, 0.035, 0.1, 8).rotateX(Math.PI / 2).translate((left ? 1 : -1) * 0.5, 0.31, -end + 0.02)).map((g) => paint(g, CHROME)),
    // Each headlamp is a lens in a dark frame, with a piece that runs around the corner on the lower cars.
    ...(kind === 'van' ? [] : [...onSides(INK, end - 0.17, end - 0.015, 3, 5, 0.008), ...onSides(LENS, end - 0.14, end - 0.03, 3.3, 4.6, 0.013)]),
    ...both((left) => slab(INK, 0.3, 0.13, 0.03, nose[1], end + 0.012, {}, (left ? 1 : -1) * (nose[0] - 0.12))),
    ...both((left) => slab(LENS, 0.26, 0.09, 0.03, nose[1], end + 0.018, {}, (left ? 1 : -1) * (nose[0] - 0.12))),
    ...both((left) => liner(axle, left)), ...both((left) => liner(-axle, left)),
  );
  if (kind === 'cab') {
    trim.push(slab(0xf6f1df, 0.62, 0.17, 0.26, 1.53, -0.4, { front: 0.06, back: 0.06, sides: 0.04 }));
    trim.push(...onSides(DARK, -1.0, 0.95, 4.75, 5.1, 0.004));
  }
  const tidy = (g: BufferGeometry) => {
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(name)) g.deleteAttribute(name);
    return g;
  };
  return {
    paint: mergeGeometries(paintwork.map(tidy)), glass: glass && tidy(glass), trim: mergeGeometries(trim.map(tidy)),
    tail, nose, seat: design.cabin ? [0.36, design.cabin.from - 0.03, design.cabin.base[0] + 1.2] : null,
  };
}

const made = new Map<CarKind, Bodywork>();
export function bodyworkFor(kind: CarKind): Bodywork {
  let b = made.get(kind);
  if (!b) made.set(kind, (b = build(kind)));
  return b;
}

/** Head, hair, shoulders and arms on the wheel, with the hips at the origin. */
export function driverShape(shirt: number, skin: number, hair: number): BufferGeometry {
  const shapes = [
    paint(new CapsuleGeometry(0.17, 0.12, 4, 10).scale(1.15, 1, 0.75).translate(0, 0.08, 0), shirt),
    paint(new SphereGeometry(0.105, 12, 9).scale(0.92, 1.12, 1).translate(0, 0.37, 0.02), skin),
    paint(new SphereGeometry(0.113, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.52).scale(0.95, 1.12, 1.02).translate(0, 0.385, 0), hair),
  ];
  for (const s of [-1, 1]) {
    shapes.push(paint(new CapsuleGeometry(0.045, 0.34, 3, 6).rotateX(Math.PI / 2 - 0.1).translate(s * 0.17, 0.13, 0.22), shirt));
  }
  return mergeGeometries(shapes);
}

/** A tire with rounded shoulders and a five-spoke rim. Its axis runs along x. */
export function wheelShape(radius: number, sides = 18): BufferGeometry {
  const w = 0.115;
  const profile = [[0.6, w * 0.8], [0.72, w], [0.93, w * 0.94], [1, w * 0.66], [1, -w * 0.66], [0.93, -w * 0.94], [0.72, -w], [0.6, -w * 0.8]] as const;
  const tire = new LatheGeometry(profile.map(([r, y]) => new Vector2(r * radius, y)).reverse(), sides);
  const parts = [
    paint(tire, 0x151618),
    paint(new CylinderGeometry(radius * 0.66, radius * 0.66, w * 1.1, sides), 0x2b2e31),
    paint(new CylinderGeometry(radius * 0.17, radius * 0.17, w * 2, 10), 0xc3c7ca),
  ];
  for (let i = 0; i < 5; i++) {
    const spoke = slab(0xa4a9ad, radius * 0.2, w * 1.85, radius * 0.5, 0, radius * 0.38);
    parts.push(spoke.rotateY((i / 5) * Math.PI * 2));
  }
  const merged = mergeGeometries(parts.map((g) => {
    g.deleteAttribute('uv');
    return g;
  }));
  return merged.rotateZ(Math.PI / 2);
}
