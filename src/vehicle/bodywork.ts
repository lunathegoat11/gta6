import { BufferAttribute, BufferGeometry, CapsuleGeometry, CylinderGeometry, LatheGeometry, SphereGeometry, TorusGeometry, Vector2 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SIZES, WHEEL, type CarKind } from './ride';
import { paint, slab } from './shapes';

/*
 * Car bodies are lofted: an outline is swept from the back bumper to the front one while its width and
 * height follow curves, the way a boat hull is drawn. The curves are measured off the real cars' side and
 * top views. Windows sit flush in a second, smaller hull on top. The origin is on the road under the
 * middle of the car; it faces +z and its left is +x.
 */

/** Pieces of bodywork that bend, hang and come off by themselves. Everything else is the shell. */
export const PANEL = { shell: 0, hood: 1, trunk: 2, front: 3, rear: 4, doorFL: 5, doorFR: 6, doorRL: 7, doorRR: 8, mirrorL: 9, mirrorR: 10 } as const;
export const PANELS = 11;

type Curve = [z: number, value: number][];

interface Design {
  /** Top of the bodywork along the car, half its width, and its lower edge. */
  deck: Curve;
  half: Curve;
  sill: Curve;
  /** How far the corners sweep back from the middle of the front and the back. */
  bow: [front: number, back: number];
  /** The part with the windows: where it starts and ends, how wide, at the bottom and at the roof. */
  cabin: { base: [number, number, number]; top: [number, number, number]; from: number; to: number };
  /** Side windows, as shares of the cabin's length from back to front. */
  panes: [number, number][];
  /** Door gaps along the car. */
  doors: number[];
  /** Lamps and grille, in metres across and up. Lamps run from the first x out around the corner. */
  lamps: { x: number; y: number; h: number; wrap: number };
  tails: { x: number; y: number; h: number; wrap: number; joined?: boolean };
  grille: { w: number; y: number; h: number; bars: number; chrome?: boolean };
}

const CROWN_VIC: Design = {
  deck: [[-2.55, 0.9], [-2.49, 1.02], [-2, 1.06], [-1.25, 1.04], [0.95, 1.0], [1.5, 0.97], [2.2, 0.92], [2.48, 0.86], [2.55, 0.76]],
  half: [[-2.55, 0.82], [-2.35, 0.91], [-1.5, 0.95], [0, 0.94], [1.5, 0.95], [2.25, 0.91], [2.45, 0.87], [2.55, 0.8]],
  sill: [[-2.55, 0.44], [-2.3, 0.31], [-1.4, 0.24], [1.5, 0.22], [2.3, 0.25], [2.55, 0.34]],
  bow: [0.24, 0.14],
  cabin: { base: [-1.72, 1.12, 0.84], top: [-1.12, 0.22, 0.66], from: 1.0, to: 1.45 },
  panes: [[0.1, 0.5], [0.535, 0.93]], doors: [-1.12, -0.12, 0.92],
  lamps: { x: 0.46, y: 0.73, h: 0.17, wrap: 0.3 }, tails: { x: 0.42, y: 0.86, h: 0.17, wrap: 0.26 },
  grille: { w: 0.42, y: 0.72, h: 0.15, bars: 5, chrome: true },
};

const VAN: Design = {
    deck: [[-2.7, 0.95], [-2.62, 1.06], [-2, 1.07], [1.3, 1.07], [1.8, 1.06], [2.25, 1.02], [2.6, 0.93], [2.7, 0.8]],
    half: [[-2.7, 0.94], [-2.6, 0.98], [-1, 1.0], [1.2, 1.0], [2.2, 0.96], [2.55, 0.9], [2.7, 0.82]],
    sill: [[-2.7, 0.44], [-2.5, 0.36], [0, 0.32], [2.4, 0.32], [2.7, 0.42]],
    bow: [0.3, 0.04],
    cabin: { base: [-2.67, 1.98, 0.97], top: [-2.62, 1.0, 0.86], from: 1.05, to: 2.24 },
    panes: [[0.79, 0.93]], doors: [-0.55, 0.62, 1.58],
    lamps: { x: 0.58, y: 0.73, h: 0.2, wrap: 0.26 }, tails: { x: 0.8, y: 0.77, h: 0.36, wrap: 0.1 },
    grille: { w: 0.5, y: 0.62, h: 0.2, bars: 4 },
};

const DESIGNS: Record<CarKind, Design> = {
  ambulance: VAN,
  van: VAN,
  cab: CROWN_VIC,
  police: CROWN_VIC,
  sedan: {
    deck: [[-2.42, 0.92], [-2.35, 1.05], [-1.95, 1.09], [-1.2, 1.06], [0.95, 0.99], [1.45, 0.95], [2.02, 0.87], [2.33, 0.77], [2.42, 0.66]],
    half: [[-2.42, 0.76], [-2.2, 0.87], [-1.5, 0.92], [0, 0.905], [1.42, 0.92], [2.1, 0.87], [2.32, 0.8], [2.42, 0.72]],
    sill: [[-2.42, 0.42], [-2.2, 0.3], [-1.4, 0.22], [1.5, 0.2], [2.2, 0.22], [2.42, 0.3]],
    bow: [0.4, 0.24],
    cabin: { base: [-2.02, 1.16, 0.81], top: [-1.02, 0.14, 0.61], from: 0.99, to: 1.4 },
    panes: [[0.16, 0.5], [0.535, 0.9]], doors: [-1.12, -0.08, 0.92],
    lamps: { x: 0.46, y: 0.68, h: 0.12, wrap: 0.5 }, tails: { x: 0.46, y: 0.88, h: 0.15, wrap: 0.36 },
    grille: { w: 0.58, y: 0.44, h: 0.22, bars: 6 },
  },
  coupe: {
    deck: [[-2.36, 0.94], [-2.3, 1.08], [-1.9, 1.11], [-1.2, 1.05], [0.6, 0.98], [1.3, 0.97], [2.0, 0.92], [2.3, 0.86], [2.36, 0.77]],
    half: [[-2.36, 0.82], [-2.2, 0.9], [-1.45, 0.96], [-0.2, 0.91], [0.6, 0.91], [1.4, 0.95], [2.05, 0.9], [2.28, 0.84], [2.36, 0.77]],
    sill: [[-2.36, 0.42], [-2.15, 0.29], [-1.3, 0.2], [1.4, 0.18], [2.15, 0.19], [2.36, 0.28]],
    bow: [0.32, 0.14],
    cabin: { base: [-1.9, 0.78, 0.8], top: [-0.72, -0.2, 0.57], from: 0.98, to: 1.33 },
    panes: [[0.33, 0.88]], doors: [-0.72, 0.62],
    lamps: { x: 0.5, y: 0.75, h: 0.12, wrap: 0.3 }, tails: { x: 0.36, y: 0.88, h: 0.16, wrap: 0.06 },
    grille: { w: 0.48, y: 0.71, h: 0.2, bars: 4 },
  },
  sport: {
    deck: [[-2.25, 0.6], [-2.15, 0.83], [-1.7, 0.98], [-1, 1.0], [0.9, 0.9], [1.5, 0.8], [1.95, 0.68], [2.17, 0.57], [2.25, 0.46]],
    half: [[-2.25, 0.74], [-2, 0.89], [-1.3, 0.94], [-0.3, 0.875], [0.6, 0.865], [1.32, 0.9], [1.9, 0.82], [2.14, 0.73], [2.25, 0.62]],
    sill: [[-2.25, 0.36], [-2.05, 0.26], [-1.2, 0.18], [1.4, 0.17], [2.05, 0.18], [2.25, 0.25]],
    bow: [0.5, 0.42],
    cabin: { base: [-2.0, 1.02, 0.77], top: [-0.62, 0.1, 0.53], from: 0.9, to: 1.25 },
    panes: [[0.3, 0.87]], doors: [-0.55, 0.78],
    lamps: { x: 0.44, y: 0.62, h: 0.19, wrap: 0.42 }, tails: { x: 0.3, y: 0.76, h: 0.09, wrap: 0.4, joined: true },
    grille: { w: 0.66, y: 0.32, h: 0.1, bars: 2 },
  },
  suv: {
    deck: [[-2.5, 1.12], [-2.45, 1.17], [-2, 1.18], [0.9, 1.16], [1.5, 1.14], [2.15, 1.1], [2.44, 1.06], [2.5, 0.98]],
    half: [[-2.5, 0.88], [-2.35, 0.94], [-1.5, 0.97], [0, 0.96], [1.5, 0.97], [2.2, 0.94], [2.42, 0.91], [2.5, 0.85]],
    sill: [[-2.5, 0.5], [-2.3, 0.38], [-1.4, 0.32], [1.5, 0.32], [2.2, 0.36], [2.5, 0.46]],
    bow: [0.18, 0.08],
    cabin: { base: [-2.43, 1.1, 0.88], top: [-2.2, 0.4, 0.73], from: 1.13, to: 1.85 },
    panes: [[0.05, 0.27], [0.31, 0.6], [0.635, 0.92]], doors: [-1.42, -0.4, 0.9],
    lamps: { x: 0.56, y: 0.84, h: 0.2, wrap: 0.22 }, tails: { x: 0.7, y: 0.9, h: 0.34, wrap: 0.16 },
    grille: { w: 0.54, y: 0.86, h: 0.32, bars: 5, chrome: true },
  },
};

/** Half the outline seen from the front, from the lower edge up and over to the middle, as shares of width and height. */
const OUTLINE: [number, number][] = [
  [0.86, 0], [0.945, 0.04], [0.972, 0.13], [0.98, 0.28], [0.997, 0.46], [1, 0.6], [0.994, 0.68], [0.972, 0.73], [0.962, 0.8], [0.945, 0.87],
  [0.915, 0.925], [0.86, 0.962], [0.74, 0.985], [0.4, 1.002], [0, 1.008],
];
const MIDDLE = OUTLINE.length - 1;
const ACROSS = MIDDLE * 2; // steps from one lower edge to the other
const STATIONS = 60;
const ARCH = WHEEL + 0.065;
const BELOW_DECK = 9; // outline points up to here can be cut away by a wheel arch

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

const endOf = (d: Design) => d.deck[d.deck.length - 1]![0];

/** How far a point this share of the way out to the side lies behind the middle of the car at z. */
function sweep(d: Design, z: number, share: number): number {
  const end = endOf(d);
  const near = Math.max(0, 1 - (end - Math.abs(z)) / 1.2);
  return -Math.sign(z) * d.bow[z > 0 ? 0 : 1] * near * near * Math.min(1, Math.abs(share)) ** 2.2;
}

type Point = [number, number, number];

/** A point on the bodywork: z along the car, f from 0 (left lower edge) to ACROSS (right one). */
function surface(d: Design, z: number, f: number): Point {
  const mirrored = f > MIDDLE;
  const g = mirrored ? ACROSS - f : f;
  const i = Math.min(MIDDLE - 1, Math.floor(g));
  const [x0, y0] = OUTLINE[i]!;
  const [x1, y1] = OUTLINE[i + 1]!;
  const low = along(d.sill, z);
  const share = x0 + (x1 - x0) * (g - i);
  const x = share * along(d.half, z);
  return [mirrored ? -x : x, low + (y0 + (y1 - y0) * (g - i)) * (along(d.deck, z) - low), z + sweep(d, z, share)];
}

/** A point on the flat of the nose (side 1) or the tail (-1), x metres across and y up. */
function face(d: Design, side: 1 | -1, x: number, y: number, lift: number): Point {
  // Above the bumper the body leans back, so walk in from the end until it is this tall here.
  let z = side * endOf(d);
  let steps = 0;
  for (; steps < 260 && topAt(d, z, x) < y; steps++) z -= side * 0.003;
  // Where it leans, off the surface means up as well as out.
  const leaning = Math.min(1, steps / 12);
  return [x, y + lift * 1.3 * leaning, z + sweep(d, z, x / along(d.half, z)) + side * lift * (1 + leaning)];
}

/** How high the bodywork reaches at z, x metres from the middle. */
function topAt(d: Design, z: number, x: number): number {
  const share = Math.abs(x) / along(d.half, z);
  if (share >= 1) return -Infinity;
  let i = MIDDLE;
  while (i > 5 && OUTLINE[i - 1]![0] < share) i--;
  const [x1, y1] = OUTLINE[i]!;
  const [x0, y0] = OUTLINE[Math.max(0, i - 1)]!;
  const low = along(d.sill, z);
  return low + (y1 + ((y0 - y1) * (share - x1)) / Math.max(1e-6, x0 - x1)) * (along(d.deck, z) - low);
}

function mesh(points: number[], faces: number[], colors?: number[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  if (colors) g.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  g.setIndex(faces);
  g.computeVertexNormals();
  return g;
}

/** Where the panels begin and end along the car. */
function lines(d: Design, axle: number) {
  const end = endOf(d);
  const [back, front] = d.cabin.base;
  const gates = d.doors.length;
  const doors: { from: number; to: number; left: number; right: number }[] = [
    { from: d.doors[gates - 2]!, to: Math.min(d.doors[gates - 1]!, axle - ARCH - 0.01), left: PANEL.doorFL, right: PANEL.doorFR },
  ];
  if (gates > 2 && d !== VAN) doors.push({ from: Math.max(d.doors[0]!, ARCH + 0.01 - axle), to: d.doors[1]!, left: PANEL.doorRL, right: PANEL.doorRR });
  return {
    end,
    hood: { from: front + 0.02, to: end - 0.2 },
    trunk: back + end > 0.34 ? { from: 0.1 - end, to: back - 0.02 } : null,
    /** The bumpers wrap this far around the corners. */
    front: end - 0.3, rear: 0.26 - end, doors,
  };
}
const LID = 11.36; // place on the outline of the gap beside the hood
const BUMPER = 5; // outline points up to here belong to the bumpers
const DOOR: readonly [number, number] = [2, 10];
const INSET = 0.045; // how far behind a panel the dark inside of the car begins

/** The bodywork in pieces. Behind every panel there is something dark, for when it is bent or gone. */
function hull(d: Design, axle: number): { geometry: BufferGeometry; panel: number }[] {
  const points: number[] = [];
  const faces: number[] = [];
  const shade: number[] = [];
  /** The panel of each face. */
  const owner: number[] = [];
  const cut = lines(d, axle);
  const { end } = cut;
  const outline = [...Array.from({ length: ACROSS + 1 }, (_, i) => i), LID, ACROSS - LID].sort((a, b) => a - b);
  const wide = outline.length;
  const marks = [cut.hood.from, cut.hood.to, cut.front, cut.rear, ...cut.doors.flatMap((q) => [q.from, q.to]), ...(cut.trunk ? [cut.trunk.from, cut.trunk.to] : [])];
  const stations = [...marks];
  for (let s = 0; s <= STATIONS; s++) {
    // Closer together at both ends, where the shape turns fastest.
    const t = s / STATIONS;
    const z = -end + 2 * end * (t - Math.sin(t * Math.PI * 2) * 0.09);
    if (marks.every((m) => Math.abs(m - z) > 0.022)) stations.push(z);
  }
  stations.sort((a, b) => a - b);
  for (const z of stations) for (const j of outline) {
    const p = surface(d, z, j);
    const off = Math.min(Math.abs(p[2] - axle), Math.abs(p[2] + axle));
    const g = Math.min(j, ACROSS - j);
    let dark = g === 0 ? 0.08 : g === 1 ? 0.25 : g === 2 ? 0.8 : 1;
    if (off < ARCH && g <= BELOW_DECK) {
      const arch = WHEEL + Math.sqrt(ARCH * ARCH - off * off);
      if (p[1] < arch) {
        p[1] = arch;
        dark = 0.5;
      }
    }
    const { base } = d.cabin;
    if (g > 11 && z > base[0] + 0.12 && z < base[1] - 0.12) dark = 0.04; // inside the car
    points.push(...p);
    shade.push(dark, dark, dark);
  }
  const panelAt = (z: number, j: number): number => {
    const g = Math.min(j, ACROSS - j);
    if (g > LID) {
      if (z > cut.hood.from && z < cut.hood.to) return PANEL.hood;
      if (cut.trunk && z > cut.trunk.from && z < cut.trunk.to) return PANEL.trunk;
    }
    if (g < BUMPER) {
      if (z > cut.front) return PANEL.front;
      if (z < cut.rear) return PANEL.rear;
    }
    if (g > DOOR[0] && g < DOOR[1]) for (const q of cut.doors) if (z > q.from && z < q.to) return j < MIDDLE ? q.left : q.right;
    return PANEL.shell;
  };
  for (let s = 0; s < stations.length - 1; s++) for (let j = 0; j < wide - 1; j++) {
    const a = s * wide + j;
    faces.push(a, a + 1, a + wide, a + 1, a + wide + 1, a + wide);
    const panel = panelAt((stations[s]! + stations[s + 1]!) / 2, (outline[j]! + outline[j + 1]!) / 2);
    owner.push(panel, panel);
  }
  // Nose and tail: rows from one side of the outline to the other, curved like the corners.
  const columns = 18;
  for (const side of [-1, 1] as const) {
    const first = points.length / 3;
    for (let g = 0; g <= MIDDLE; g++) {
      const [x, y] = surface(d, side * end, g);
      for (let c = 0; c <= columns; c++) {
        const across = x * (1 - (2 * c) / columns);
        points.push(across, y, side * end + sweep(d, side * end, across / along(d.half, side * end)));
        const dark = g === 0 ? 0.08 : g === 1 ? 0.25 : 1;
        shade.push(dark, dark, dark);
      }
    }
    for (let g = 0; g < MIDDLE; g++) for (let c = 0; c < columns; c++) {
      const a = first + g * (columns + 1) + c;
      const [b, u, v] = [a + 1, a + columns + 1, a + columns + 2];
      if (side === 1) faces.push(a, u, b, b, u, v);
      else faces.push(a, b, u, b, v, u);
      const panel = g >= BUMPER ? PANEL.shell : side === 1 ? PANEL.front : PANEL.rear;
      owner.push(panel, panel);
    }
  }
  // Light falls on it as on one piece, so that no gap shows before something has happened to it.
  const whole = mesh(points, faces, shade);
  const normals = whole.getAttribute('normal');
  const piece = (wanted: (panel: number) => boolean, inset: number, wider = 1): BufferGeometry | null => {
    const place = new Map<number, number>();
    const [at, out, tint, index]: [number[], number[], number[], number[]] = [[], [], [], []];
    owner.forEach((panel, f) => {
      if (!wanted(panel)) return;
      for (let k = 0; k < 3; k++) {
        const v = faces[f * 3 + k]!;
        let n = place.get(v);
        if (n === undefined) {
          place.set(v, (n = at.length / 3));
          const [x, y, z] = [normals.getX(v), normals.getY(v), normals.getZ(v)];
          at.push((points[v * 3]! - x * inset) * wider, points[v * 3 + 1]! - y * inset, points[v * 3 + 2]! - z * inset);
          out.push(x, y, z);
          const light = inset ? 0.018 : shade[v * 3]!;
          tint.push(light, light, light);
        }
        index.push(n);
      }
    });
    if (!index.length) return null;
    const g = mesh(at, index, tint);
    g.setAttribute('normal', new BufferAttribute(new Float32Array(out), 3));
    return g;
  };
  const pieces = [
    { geometry: piece((p) => p !== PANEL.shell && p !== PANEL.hood, INSET)!, panel: PANEL.shell as number },
    { geometry: piece((p) => p === PANEL.hood, 0.2, 1.05)!, panel: PANEL.shell as number }, // room for an engine
  ];
  for (let panel = 0; panel < PANELS; panel++) {
    const geometry = piece((p) => p === panel, 0);
    if (geometry) pieces.push({ geometry, panel });
  }
  whole.dispose();
  return pieces;
}

/** Turns a rectangle of a surface into a thin plate lying on it. */
function plate(color: number, at: (u: number, v: number) => Point, across: number, up: number): BufferGeometry {
  const points: number[] = [];
  const faces: number[] = [];
  for (let v = 0; v <= up; v++) for (let u = 0; u <= across; u++) {
    points.push(...at(u / across, v / up));
    if (u < across && v < up) {
      const a = v * (across + 1) + u;
      faces.push(a, a + 1, a + across + 1, a + 1, a + across + 2, a + across + 1);
    }
  }
  return paint(mesh(points, faces), color);
}

/** The same shape on the other side of the car, still facing out. */
function mirrored(g: BufferGeometry): BufferGeometry {
  const m = g.clone();
  const p = m.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setX(i, -p.getX(i));
  return flipped(m);
}

function flipped(g: BufferGeometry): BufferGeometry {
  const index = g.getIndex()!;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    index.setX(i, index.getX(i + 1));
    index.setX(i + 1, a);
  }
  g.computeVertexNormals();
  return g;
}

/** On the left flank, between two places along the car and two on the outline, pushed out a little. */
function flank(d: Design, color: number, z0: number, z1: number, f0: number, f1: number, lift = 0.004): BufferGeometry {
  const steps = Math.max(1, Math.round(Math.abs(z1 - z0) / 0.07));
  return flipped(plate(color, (u, v) => {
    const [x, y, z] = surface(d, z0 + (z1 - z0) * u, f0 + (f1 - f0) * v);
    return [x + lift, y, z];
  }, steps, Math.max(1, Math.ceil((f1 - f0) * 1.5))));
}

/** Where on the outline the flank is this high above the road, at z. */
function level(d: Design, z: number, y: number): number {
  for (let f = 0; f < MIDDLE; f += 0.05) if (surface(d, z, f)[1] >= y) return f;
  return MIDDLE;
}

/** A band around a front or back corner: x0 metres from the middle, outward, then along the flank. */
function corner(d: Design, color: number, side: 1 | -1, x0: number, y: number, h: number, wrap: number, lift: number): BufferGeometry[] {
  const end = endOf(d);
  // Low noses only reach the height of their lamps some way back.
  let z = side * (end - 0.012);
  for (let i = 0; i < 80 && y + h / 2 > along(d.sill, z) + 0.9 * (along(d.deck, z) - along(d.sill, z)); i++) z -= side * 0.01;
  const x1 = surface(d, z, level(d, z, y))[0] - 0.004;
  const front = plate(color, (u, v) => face(d, side, x0 + (x1 - x0) * u, y + (v - 0.5) * h * (1 - 0.22 * (1 - u)), lift), 8, 2);
  if (side === -1) flipped(front);
  const reach = z - side * wrap;
  const steps = 8;
  const around = plate(color, (u, v) => {
    const at = z + (reach - z) * u;
    const tall = h * (1 - 0.45 * u);
    const p = surface(d, at, level(d, at, y + 0.1 * h * u + (v - 0.5) * tall));
    return [p[0] + lift, y + 0.1 * h * u + (v - 0.5) * tall, p[2] + side * lift];
  }, steps, 2);
  if (side === -1) flipped(around);
  return [front, around];
}

/** The inside of a wheel arch, so nothing shows through above the tire. */
function liner(z: number): BufferGeometry {
  const g = new CylinderGeometry(ARCH + 0.012, ARCH + 0.012, 0.42, 18, 1, true, 0, Math.PI).rotateZ(Math.PI / 2);
  return paint(flipped(g).translate(0.68, WHEEL, z), 0x0b0c0d);
}

interface RingPoint { x: number; z: number; /** Side windows count from the back, 0 to 1; -1 elsewhere. */ t: number; glass: boolean }

/** The windows and the roof. Everything lies in one smooth skin; only the material changes from glass to paint. */
function cabin(d: Design): { frame: BufferGeometry; black: BufferGeometry; glass: BufferGeometry } {
  const c = d.cabin;
  // Along one side, with points exactly where windows begin and end.
  const marks = new Set<number>([0, 1]);
  for (const [a, b] of d.panes) for (let i = 0; i <= 5; i++) marks.add(a + ((b - a) * i) / 5);
  for (let i = 1; i < 8; i++) if (d.panes.every(([a, b]) => i / 8 < a - 0.03 || i / 8 > b + 0.03)) marks.add(i / 8);
  const side = [...marks].sort((a, b) => a - b);
  const turn = 5;
  const ends = 8;
  const inPane = (t: number) => d.panes.some(([a, b]) => t > a && t < b);
  const ring = (back: number, front: number, half: number, r: number): RingPoint[] => {
    const out: RingPoint[] = [];
    side.forEach((t, i) => out.push({ x: half, z: back + r + (front - back - 2 * r) * t, t, glass: i < side.length - 1 && inPane((t + side[i + 1]!) / 2) }));
    for (let i = 1; i < turn; i++) {
      const a = (i / turn) * (Math.PI / 2);
      out.push({ x: half - r + r * Math.cos(a), z: front - r + r * Math.sin(a), t: -1, glass: false });
    }
    for (let i = 0; i <= ends; i++) {
      const x = (half - r) * (1 - (2 * i) / ends);
      // Screens curve forward in the middle.
      out.push({ x, z: front + 0.07 * (1 - (x / half) ** 2) - 0.005, t: -1, glass: i < ends });
    }
    for (let i = 1; i < turn; i++) {
      const a = (i / turn) * (Math.PI / 2);
      out.push({ x: -(half - r + r * Math.sin(a)), z: front - r + r * Math.cos(a), t: -1, glass: false });
    }
    for (let i = side.length - 1; i >= 0; i--) out.push({ x: -half, z: back + r + (front - back - 2 * r) * side[i]!, t: side[i]!, glass: i > 0 && inPane((side[i]! + side[i - 1]!) / 2) });
    for (let i = 1; i < turn; i++) {
      const a = (i / turn) * (Math.PI / 2);
      out.push({ x: -(half - r + r * Math.cos(a)), z: back + r - r * Math.sin(a), t: -1, glass: false });
    }
    for (let i = 0; i <= ends; i++) {
      const x = -(half - r) * (1 - (2 * i) / ends);
      out.push({ x, z: back - 0.05 * (1 - (x / half) ** 2) + 0.005, t: -1, glass: i < ends && d !== VAN });
    }
    for (let i = 1; i < turn; i++) {
      const a = (i / turn) * (Math.PI / 2);
      out.push({ x: half - r + r * Math.sin(a), z: back + r - r * Math.cos(a), t: -1, glass: false });
    }
    return out;
  };
  const [b0, b1, bw] = c.base;
  const [t0, t1, tw] = c.top;
  const levels = [-0.08, 0.05, 0.1, 0.35, 0.62, 0.86, 0.92, 1];
  const points: number[] = [];
  let info: RingPoint[] = [];
  const add = (r: RingPoint[], y: number, dome: number) => {
    info = r;
    for (const p of r) points.push(p.x, y + dome * (1 - (p.x / bw) ** 2), p.z);
  };
  for (const v of levels) {
    const bulge = 0.028 * Math.sin(Math.max(0, v) * Math.PI);
    add(ring(b0 + (t0 - b0) * v - bulge * 0.6, b1 + (t1 - b1) * v + bulge * 0.6, bw + (tw - bw) * v + bulge, 0.12), c.from + (c.to - c.from) * v, 0);
  }
  const middle = (t0 + t1) / 2;
  for (const [share, up] of [[0.965, 0.02], [0.88, 0.036], [0.6, 0.046], [0.3, 0.052], [0.02, 0.054]] as const) {
    add(ring(middle + (t0 - middle) * share, middle + (t1 - middle) * share, tw * share, Math.min(0.12, tw * share * 0.9)), c.to + up * 0.8, 0.012);
  }
  const count = info.length;
  const rows = points.length / 3 / count;
  const [frame, black, glass]: [number[], number[], number[]] = [[], [], []];
  const [doorsFrom, doorsTo] = [d.panes[0]![0], d.panes[d.panes.length - 1]![1]];
  for (let r = 0; r < rows - 1; r++) for (let i = 0; i < count; i++) {
    const next = (i + 1) % count;
    const [a, b, e, f] = [r * count + i, r * count + next, (r + 1) * count + i, (r + 1) * count + next];
    const p = info[i]!;
    const t = p.t < 0 || info[next]!.t < 0 ? -1 : (p.t + info[next]!.t) / 2;
    const window = r >= 2 && r < 5;
    const edge = r === 1 || r === 5;
    const between = t > doorsFrom && t < doorsTo;
    const into = p.glass && window ? glass : (p.glass && edge) || (between && (window || edge)) ? black : frame;
    into.push(a, e, b, b, e, f);
  }
  const white = points.map(() => 1);
  // Points nobody uses are harmless, and keeping them lets every part dent the same way.
  return { frame: mesh(points, frame, white), black: paint(mesh(points, black), 0x0a0b0c), glass: mesh(points, glass) };
}

/** Lays the picture of cracked glass over the windows: about one web of cracks on each. */
function cracksOn(g: BufferGeometry): BufferGeometry {
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const aside = Math.abs(n.getX(i)) > Math.abs(n.getZ(i));
    uv[i * 2] = (aside ? p.getZ(i) * 0.8 : p.getX(i) * 0.62) + 0.5;
    uv[i * 2 + 1] = p.getY(i) * 1.25;
  }
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  return g;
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
  /** The panel each point of the paint and of the trim belongs to. */
  panels: { paint: Uint8Array; trim: Uint8Array };
  /** What gives way in a crash, and what doesn't. */
  frame: Frame;
}

/** The measures damage goes by, in metres. */
export interface Frame {
  end: number; half: number; axle: number;
  /** The stiff part with the people in it, from back to front, and the lower edge of its windows. */
  cabin: [back: number, front: number]; belt: number;
  hood: { from: number; to: number }; trunk: { from: number; to: number } | null;
  /** Hinges of the doors: the panel and where its front edge is. */
  doors: { panel: number; side: 1 | -1; hinge: number }[];
}

const DARK = 0x111315;
const SEAM = 0x060708;
const CHROME = 0xc4c8cb;
const LENS = 0xf4f3ec;
const INK = 0x08090b;
const RED = 0x5a0b0b;

function build(kind: CarKind): Bodywork {
  const d = DESIGNS[kind];
  const { length, axle } = SIZES[kind];
  const end = endOf(d);
  const { lamps, tails, grille } = d;
  const trim: BufferGeometry[] = [slab(DARK, 1.25, 0.3, length - 1.3, 0.36, 0)]; // the underside, seen through the wheel arches
  const cut = lines(d, axle);
  const trimOf: number[] = [];
  /** Whatever was added to the trim since the last call sits on this panel. */
  const on = (panel: number) => { while (trimOf.length < trim.length) trimOf.push(panel); };
  // Steel behind the bumpers, and an engine under the hood.
  trim.push(slab(0x5c6064, 1.05, 0.13, 0.07, 0.5, end - 0.14), slab(0x5c6064, 1.05, 0.13, 0.07, 0.5, 0.14 - end));
  if (d !== VAN) {
    const y = along(d.deck, cut.hood.from + 0.5) - 0.24;
    trim.push(slab(0x2b2e31, 0.62, 0.2, 0.56, y, cut.hood.from + 0.5), slab(0x55595c, 0.34, 0.06, 0.44, y + 0.11, cut.hood.from + 0.5), slab(0x1a1c1e, 0.3, 0.16, 0.22, y, cut.hood.from + 0.3, {}, 0.5));
  }
  const pair = (g: BufferGeometry) => trim.push(g, mirrored(g));
  const front = (color: number, w: number, y: number, h: number, lift: number, x = 0) =>
    trim.push(plate(color, (u, v) => face(d, 1, x - w * (1 - 2 * u), y + (v - 0.5) * h, lift), 12, 2));
  const rear = (color: number, w: number, y: number, h: number, lift: number, x = 0) =>
    trim.push(flipped(plate(color, (u, v) => face(d, -1, x - w * (1 - 2 * u), y + (v - 0.5) * h, lift), 12, 2)));

  const body = hull(d, axle);
  const paintwork = body.map((p) => p.geometry);
  const paintOf = body.map((p) => p.panel);
  const painted = (panel: number) => { while (paintOf.length < paintwork.length) paintOf.push(panel); };
  const c = cabin(d);
  paintwork.push(c.frame);
  painted(PANEL.shell);
  trim.push(c.black);

  // Inside: seats, dashboard and a wheel, dim behind the glass.
  const y = d.cabin.from;
  const [zb, zf, w] = d.cabin.base;
  const seatAt = d === VAN ? 0.75 : Math.max(zb + 1.15, -0.45);
  for (const s of [-1, 1]) trim.push(slab(0x1c1e22, 0.44, 0.42, 0.13, y + 0.1, seatAt - 0.12, { sides: 0.05 }, s * 0.38), slab(0x1c1e22, 0.22, 0.14, 0.09, Math.min(y + 0.36, SIZES[kind].height - 0.27), seatAt - 0.16, {}, s * 0.38));
  trim.push(slab(DARK, w * 1.75, 0.1, 0.32, y + 0.0, zf - 0.36));
  trim.push(paint(new TorusGeometry(0.17, 0.016, 5, 14).rotateX(-0.45).translate(0.38, y + 0.08, seatAt + 0.52), DARK));

  // Mirrors, at the foot of the windshield.
  const post = zf - 0.42 * ((zf - d.cabin.top[1]) / 1);
  const out = w + 0.02;
  on(PANEL.shell);
  for (const s of [-1, 1]) {
    paintwork.push(paint(new SphereGeometry(1, 12, 8).scale(0.105, 0.075, 0.07).translate(s * (out + 0.075), y + 0.1, post), 0xffffff));
    trim.push(slab(INK, 0.15, 0.1, 0.01, y + 0.1, post - 0.066, {}, s * (out + 0.075)));
    trim.push(slab(DARK, 0.1, 0.03, 0.05, y + 0.04, post, {}, s * out));
    on(s > 0 ? PANEL.mirrorL : PANEL.mirrorR);
    painted(s > 0 ? PANEL.mirrorL : PANEL.mirrorR);
  }

  // Door gaps, handles, a dark strip along the bottom, and lips around the wheels.
  const belt = level(d, 0, y - 0.02);
  for (const z of d.doors) if (Math.abs(Math.abs(z) - axle) > ARCH || z > 0) pair(flank(d, SEAM, z, z + 0.012, 1.6, belt, 0.0025));
  on(PANEL.shell);
  for (const z of d.doors.slice(0, -1)) {
    const door = cut.doors.find((q) => z + 0.18 > q.from && z + 0.18 < q.to);
    const handle = flank(d, kind === 'cab' || kind === 'police' ? INK : CHROME, z + 0.1, z + 0.27, level(d, z, y - 0.17), level(d, z, y - 0.14), 0.014);
    trim.push(handle);
    on(door?.left ?? PANEL.shell);
    trim.push(mirrored(handle));
    on(door?.right ?? PANEL.shell);
  }
  pair(flank(d, DARK, -axle + ARCH + 0.03, axle - ARCH - 0.03, 0.2, 1.7, 0.006));
  for (const z of [-axle, axle]) {
    pair(liner(z));
    const side = surface(d, z, 4)[0];
    trim.push(...[1, -1].map((s) => paint(new TorusGeometry(ARCH + 0.006, 0.014, 5, 22, Math.PI).rotateY(Math.PI / 2).translate(s * (side - 0.024), WHEEL, z), kind === 'suv' || d === VAN ? DARK : SEAM)));
  }
  // The gaps around hood and trunk.
  const hood = d.cabin.base[1] + 0.02;
  for (const s of [1, -1]) {
    const line = (u: number, v: number): Point => {
      const z = hood + (end - 0.2 - hood) * u;
      const [x, h, at] = surface(d, z, 11.3 + v * 0.12);
      return [x * s, h + 0.003, at];
    };
    const g = plate(SEAM, line, 16, 1);
    trim.push(s === 1 ? flipped(g) : g);
  }

  // The front: dark frames, lamps, grille and an air intake under the bumper.
  for (const [color, grow, lift] of [[INK, 0.03, 0.004], [LENS, -0.03, 0.009]] as const) {
    for (const g of corner(d, color, 1, lamps.x - grow, lamps.y, lamps.h + grow, lamps.wrap + grow, lift)) pair(g);
  }
  on(PANEL.shell);
  /** What is fixed to the front or the back at this height: the bumper or the car itself. */
  const at = (y: number, side: 1 | -1) => on(y < surface(d, side * end, BUMPER)[1] ? (side === 1 ? PANEL.front : PANEL.rear) : PANEL.shell);
  front(INK, grille.w, grille.y, grille.h, 0.006);
  for (let i = 0; i < grille.bars; i++) front(grille.chrome ? CHROME : 0x2a2d31, grille.w - 0.02, grille.y + ((i + 0.5) / grille.bars - 0.5) * grille.h, grille.h / grille.bars / 3.2, 0.014);
  if (grille.chrome) for (const s of [-1, 1]) front(CHROME, grille.w + 0.01, grille.y + (s * grille.h) / 2, 0.018, 0.016);
  at(grille.y, 1);
  const low = along(d.sill, end);
  if (grille.y - grille.h / 2 > low + 0.2) front(INK, 0.6, low + 0.1, 0.1, 0.006);
  on(PANEL.front);
  const badge = kind === 'sport' ? 0.5 : grille.y + (grille.h > 0.18 ? 0 : 0.15);
  front(CHROME, 0.055, badge, 0.06, 0.02);
  at(badge, 1);
  front(0xe9e4d2, 0.15, Math.max(low + 0.09, Math.min(grille.y - 0.16, 0.5)), 0.13, 0.02); // plates are cream, as New York's were
  on(PANEL.front);

  // The back.
  for (const [color, grow, lift] of [[INK, 0.02, 0.004], [RED, -0.02, 0.009]] as const) {
    for (const g of corner(d, color, -1, tails.x - grow, tails.y, tails.h + grow, tails.wrap + grow, lift)) pair(g);
  }
  if (tails.joined) rear(RED, tails.x, tails.y, tails.h * 0.55, 0.008);
  rear(SEAM, along(d.half, -end) * 0.93, tails.y - Math.min(0.2, tails.h * 0.9), 0.01, 0.003);
  on(PANEL.shell);
  const plateAt = Math.min(tails.y, 0.8) - (kind === 'sport' ? 0.22 : 0.04);
  rear(0xe9e4d2, 0.16, Math.min(tails.y, 0.8) - (kind === 'sport' ? 0.22 : 0.04), 0.15, 0.012);
  at(plateAt, -1);
  rear(CHROME, 0.05, tails.y + (tails.joined ? 0.1 : 0.09), 0.05, 0.012);
  on(PANEL.shell);
  rear(DARK, along(d.half, -end) * 0.92, along(d.sill, -end) + 0.06, 0.12, 0.008);
  on(PANEL.rear);
  for (const s of [-1, 1]) trim.push(paint(new CylinderGeometry(0.036, 0.036, 0.12, 12).rotateX(Math.PI / 2).translate(s * 0.5, along(d.sill, -end) - 0.03, -end + 0.12), CHROME));

  on(PANEL.shell);

  // What makes one of them that one.
  const roof = d.cabin.to + 0.06;
  if (kind === 'cab') {
    trim.push(slab(0xf6f1df, 0.62, 0.17, 0.24, roof + 0.06, -0.4, { front: 0.05, back: 0.05, sides: 0.04 }), slab(INK, 0.5, 0.1, 0.25, roof + 0.05, -0.4, {}, 0));
  }
  if (kind === 'police') {
    trim.push(slab(INK, 1.16, 0.05, 0.3, roof + 0.02, -0.35), slab(0xb01010, 0.52, 0.11, 0.28, roof + 0.09, -0.35, { sides: 0.03 }, 0.3), slab(0x1030b8, 0.52, 0.11, 0.28, roof + 0.09, -0.35, { sides: 0.03 }, -0.3));
    // Blue bands along the doors, and a push bar.
    // In pieces, so that each door takes its own along.
    const edges = [0.27 - end, ...cut.doors.flatMap((q) => [q.from, q.to]), end - 0.35].sort((a, b) => a - b);
    for (let i = 0; i < edges.length - 1; i++) {
      const [a, b] = [edges[i]!, edges[i + 1]!];
      if (b - a < 0.02) continue;
      const door = cut.doors.find((q) => (a + b) / 2 > q.from && (a + b) / 2 < q.to);
      for (const [low, high] of [[4.6, 5.7], [6.1, 6.45]] as const) {
        const band = flank(d, 0x12357e, a, b, low, high, 0.004);
        trim.push(band);
        on(door?.left ?? PANEL.shell);
        trim.push(mirrored(band));
        on(door?.right ?? PANEL.shell);
      }
    }
    for (const s of [-1, 1]) trim.push(slab(INK, 0.05, 0.42, 0.05, 0.62, end + 0.07, {}, s * 0.28));
    for (const h of [0.45, 0.8]) trim.push(slab(INK, 0.86, 0.05, 0.05, h, end + 0.07));
    on(PANEL.front);
  }
  if (kind === 'ambulance') {
    trim.push(slab(0xb01010, 0.3, 0.13, 0.5, roof + 0.07, 0.75, { sides: 0.03 }, 0.55), slab(0xb01010, 0.3, 0.13, 0.5, roof + 0.07, 0.75, { sides: 0.03 }, -0.55), slab(0xf4f4f0, 0.7, 0.1, 0.4, roof + 0.05, 0.75));
    for (const s of [-1, 1]) {
      const wall = s * (d.cabin.base[2] + 0.012);
      trim.push(slab(0xb3121f, 0.03, 0.24, 3.2, y + 0.12, -0.95, {}, wall));
      const high = s * (d.cabin.base[2] - 0.045);
      trim.push(slab(0xb3121f, 0.03, 0.56, 0.18, y + 0.66, -1.1, {}, high), slab(0xb3121f, 0.03, 0.18, 0.56, y + 0.66, -1.1, {}, high));
    }
  }
  if (kind === 'coupe') {
    for (const s of [-1, 1]) {
      const stripe = plate(0xe8e4da, (u, v) => {
        const [x, h, at] = surface(d, hood + 0.04 + (end - 0.24 - hood) * u, MIDDLE - s * (0.35 + v * 0.45));
        return [x, h + 0.004, at];
      }, 14, 1);
      trim.push(s === 1 ? stripe : flipped(stripe));
    }
    on(PANEL.hood);
    trim.push(slab(INK, 1.3, 0.03, 0.22, 1.16, -end + 0.2));
  }
  if (kind === 'suv') for (const s of [-1, 1]) trim.push(slab(CHROME, 0.035, 0.035, 2.1, roof + 0.02, -0.9, {}, s * 0.6));
  if (kind === 'sport') paintwork.push(slab(0xffffff, 1.24, 0.03, 0.2, 1.0, -end + 0.38));

  on(PANEL.shell);
  painted(PANEL.shell);
  const spread = (parts: BufferGeometry[], of: number[]) => Uint8Array.from(parts.flatMap((g, i) => Array.from({ length: g.getAttribute('position').count }, () => of[i]!)));

  const tidy = (g: BufferGeometry) => {
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(name)) g.deleteAttribute(name);
    return g;
  };
  const spot = (side: 1 | -1, x: number, h: number): Point => face(d, side, x, h, side === 1 ? -0.02 : -0.016);
  return {
    paint: mergeGeometries(paintwork.map(tidy)), glass: cracksOn(tidy(c.glass)), trim: mergeGeometries(trim.map(tidy)),
    tail: spot(-1, Math.min(tails.x + 0.17, along(d.half, -end) * 0.93), tails.y), nose: spot(1, lamps.x + 0.16, lamps.y),
    seat: [0.38, y - 0.06, seatAt],
    panels: { paint: spread(paintwork, paintOf), trim: spread(trim, trimOf) },
    frame: {
      end, half: along(d.half, 0), axle, cabin: [zb, zf], belt: y, hood: cut.hood, trunk: cut.trunk,
      doors: cut.doors.flatMap((q) => [{ panel: q.left, side: 1 as const, hinge: q.to }, { panel: q.right, side: -1 as const, hinge: q.to }]),
    },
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

/** A tire with rounded shoulders on a rim with ten slim spokes. Its axis runs along x. */
export function wheelShape(radius: number, sides = 24): BufferGeometry {
  const w = 0.112;
  const profile = [[0.7, w * 0.84], [0.76, w], [0.94, w * 0.95], [1, w * 0.7], [1, -w * 0.7], [0.94, -w * 0.95], [0.76, -w], [0.7, -w * 0.84]] as const;
  const lip = [[0.62, w * 0.55], [0.7, w * 0.9], [0.73, w * 0.93], [0.73, -w * 0.93], [0.7, -w * 0.9], [0.62, -w * 0.55]] as const;
  const turned = (points: readonly (readonly [number, number])[]) => new LatheGeometry(points.map(([r, y]) => new Vector2(r * radius, y)).reverse(), sides);
  const parts = [
    paint(turned(profile), 0x0d0e0f),
    paint(turned(lip), 0x8b9094),
    paint(new CylinderGeometry(radius * 0.64, radius * 0.64, w * 0.7, sides), 0x101214), // the dark behind the spokes
    paint(new CylinderGeometry(radius * 0.13, radius * 0.15, w * 1.62, 12), 0x9a9fa3),
  ];
  for (let i = 0; i < 10; i++) {
    const spoke = slab(i % 2 ? 0x74797d : 0x868b8f, radius * 0.085, w * 1.5, radius * 0.56, 0, radius * 0.38);
    parts.push(spoke.rotateY(((i + (i % 2 ? -0.22 : 0.22)) / 10) * Math.PI * 2));
  }
  const merged = mergeGeometries(parts.map((g) => {
    g.deleteAttribute('uv');
    return g;
  }));
  return merged.rotateZ(Math.PI / 2);
}
