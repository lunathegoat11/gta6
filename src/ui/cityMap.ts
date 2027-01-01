import { AVENUE, AVENUE_X, BLOCK_X, BLOCK_Z, STREET, STREET_Z } from '../world/grid';
import { BRIDGE, BROOKLYN, HIGHWAY, LIMITS, PIER, RIVER } from '../world/places';

export const MAP = {
  land: '#2b2f3a', block: '#3a3f4c', roof: '#4a5061', road: '#8d93a3', avenue: '#a4aaba', highway: '#c9a46a', water: '#1b4a63', bridge: '#b9bfce', park: '#3e5a45', route: '#ff5fae',
} as const;
const OUTER = STREET_Z + BLOCK_Z + STREET;

/** The whole city as a flat drawing, one unit a metre. Whoever calls it has set up the scale. */
export function drawCity(ctx: CanvasRenderingContext2D): void {
  const fill = (color: string, x: number, z: number, w: number, d: number) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, z, w, d);
  };
  fill(MAP.road, -500, -500, 768, 1000);
  for (let i = -3; i <= 1; i++) for (let j = -6; j <= 6; j++) {
    const [x, z] = [i * (BLOCK_X + AVENUE), j * (BLOCK_Z + STREET)];
    fill(MAP.block, x - BLOCK_X / 2, z - BLOCK_Z / 2, BLOCK_X, BLOCK_Z);
    for (const s of [-1, 1]) fill(MAP.roof, x - BLOCK_X / 2 + 4.5, z + s * 13.5 - 10, BLOCK_X - 9, 20);
  }
  for (const x of [-AVENUE_X, AVENUE_X]) fill(MAP.avenue, x - AVENUE / 2, -500, AVENUE, 1000);
  fill(MAP.highway, HIGHWAY.west, -500, HIGHWAY.east - HIGHWAY.west, 1000);
  fill(MAP.park, HIGHWAY.east, -500, RIVER.west - HIGHWAY.east, 1000);
  fill(MAP.water, RIVER.west, -500, RIVER.east - RIVER.west, 1000);
  fill(MAP.block, RIVER.west - 2, PIER.z - PIER.half, PIER.end - RIVER.west + 2, PIER.half * 2);
  fill(MAP.road, BROOKLYN.x, -500, 400, 1000);
  fill(MAP.park, BROOKLYN.x, -500, 11, 1000);
  for (const z of [-170, -102, -34, 42, 110]) {
    fill(MAP.block, 442, z, BROOKLYN.loop - 452, 58);
    for (const s of [0, 1]) fill(MAP.roof, 446.5, z + 4.5 + s * 29, BROOKLYN.loop - 461, 20);
  }
  fill(MAP.block, BROOKLYN.end - 8, -500, 400, 1000);
  fill(MAP.roof, BROOKLYN.end + 4, -500, 400, 1000);
  fill(MAP.bridge, BRIDGE.up, BRIDGE.z - 6, BRIDGE.land - BRIDGE.up, 12);
  ctx.strokeStyle = 'rgb(255 255 255 / 16%)';
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 8]);
  ctx.strokeRect(LIMITS.west, LIMITS.north, LIMITS.east - LIMITS.west, LIMITS.south - LIMITS.north);
  ctx.setLineDash([]);
}

const CROSS: [number, string][] = [[OUTER, 'E 11 St'], [STREET_Z, 'E 12 St'], [-STREET_Z, 'E 13 St'], [-OUTER, 'E 14 St'], [OUTER + 66, 'E 10 St'], [-OUTER - 66, 'E 15 St']];

/** What a place is called: the part of town and the nearest street. y tells the bridge from what lies under it. */
export function placeName(x: number, z: number, y = 0): { area: string; street: string } {
  if (Math.abs(z - BRIDGE.z) < 9 && x > BRIDGE.up && x < BRIDGE.land && y > 1) return { area: x > (RIVER.west + RIVER.east) / 2 ? 'Brooklyn' : 'Manhattan', street: 'Brooklyn Bridge' };
  if (x >= BROOKLYN.x) return { area: 'DUMBO, Brooklyn', street: x > BROOKLYN.loop - 14 ? 'Water St' : x < 442 ? 'The Promenade' : 'Front St' };
  if (x > RIVER.west - 6 && Math.abs(z - PIER.z) < PIER.half + 2) return { area: 'East River', street: 'Pier 36' };
  if (x > HIGHWAY.east) return { area: 'East River', street: 'East River Park' };
  if (x > HIGHWAY.west - 2) return { area: 'Lower East Side', street: 'FDR Drive' };
  let street = '';
  let least = Infinity;
  for (const [at, name] of CROSS) if (Math.abs(z - at) < least) [least, street] = [Math.abs(z - at), name];
  for (const [at, name] of [[AVENUE_X, '1 Av'], [-AVENUE_X, '2 Av']] as const) if (Math.abs(x - at) < Math.min(least, AVENUE / 2 + 3)) [least, street] = [Math.abs(x - at), name];
  return { area: z < -66 ? 'Gramercy' : z > 66 ? 'Alphabet City' : 'East Village', street };
}

/** Anything worth a mark on the map. */
export interface Blip {
  x: number; z: number;
  color: string;
  /** One of ICONS, or nothing for a plain dot. */
  icon?: keyof typeof ICONS;
  label?: string;
  /** Only while it is in reach: not pinned to the edge. */
  near?: boolean;
  /** Which way it points, for people and cars. */
  turn?: number;
}

/** Small white pictures on a colored tile, drawn on a grid of 24. */
export const ICONS = {
  gun: 'M3 8h15v3h-2l-1 2h-4l-2 6H5l2-6H5L3 11z',
  shirt: 'M8 4l4 2 4-2 5 4-3 3-1-1v10H7V10l-1 1-3-3z',
  cart: 'M3 4h3l1 3h14l-2 8H8L6 6H3zM9 17a2 2 0 110 4 2 2 0 010-4zm8 0a2 2 0 110 4 2 2 0 010-4z',
  drink: 'M4 4h16l-7 8v6h4v2H7v-2h4v-6z',
  home: 'M12 3l9 8h-3v9h-5v-6h-2v6H6v-9H3z',
  spray: 'M8 3h6v3H8zM7 8h8v13H7zM17 3h2v2h-2zM17 7h2v2h-2zM20 5h2v2h-2z',
  taxi: 'M8 4h8v2l2 1 2 5v7h-3v-2H7v2H4v-7l2-5 2-1zM8 9l-1 3h10l-1-3z',
  bag: 'M5 8h14l1 12H4zM9 8a3 3 0 016 0h-2a1 1 0 00-2 0z',
  cross: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6z',
  star: 'M12 2l3 7 7 .6-5.400 4.800L18.300 22 12 18l-6.300 4 1.700-7.600L2 9.600 9 9z',
  key: 'M8 6a5 5 0 014.600 7H22v4h-3v-2h-2v2h-3v-2h-1.400A5 5 0 118 6zm0 3a2 2 0 100 4 2 2 0 000-4z',
  letter: 'M12 3l8 18h-4l-1.500-4h-5L8 21H4zm0 6l-1.600 5h3.200z',
  flag: 'M5 3h2v18H5zM8 4h11l-3 4 3 4H8z',
  food: 'M6 3h2v6h1V3h2v7l-2 2v9H7v-9l-2-2V3zM15 3c3 1 4 5 3 9h-2v9h-2V3z',
  race: 'M4 3h2v18H4zM7 4h4v3h3V4h4v3h-4v3h4v3h-4v-3h-3v3H7v-3h3V7H7z',
  person: 'M12 3a4 4 0 110 8 4 4 0 010-8zM5 21c0-5 3-8 7-8s7 3 7 8z',
  heart: 'M12 21C5 15 2 11 3 7c1-4 7-5 9 0 2-5 8-4 9 0 1 4-2 8-9 14z',
} as const;
const shapes = new Map<string, Path2D>();

/** size is in pixels of the canvas as it is on the screen; the context stands on the blip, upright. */
export function drawBlip(ctx: CanvasRenderingContext2D, b: Blip, size: number): void {
  if (!b.icon) {
    ctx.fillStyle = b.color;
    ctx.strokeStyle = 'rgb(0 0 0 / 70%)';
    ctx.lineWidth = size * 0.14;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.36, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fill();
    return;
  }
  let shape = shapes.get(b.icon);
  if (!shape) shapes.set(b.icon, (shape = new Path2D(ICONS[b.icon])));
  ctx.fillStyle = b.color;
  ctx.strokeStyle = 'rgb(0 0 0 / 55%)';
  ctx.lineWidth = size * 0.07;
  ctx.beginPath();
  ctx.roundRect(-size / 2, -size / 2, size, size, size * 0.28);
  ctx.stroke();
  ctx.fill();
  ctx.save();
  ctx.scale((size * 0.72) / 24, (size * 0.72) / 24);
  ctx.translate(-12, -12);
  ctx.fillStyle = '#14161d';
  ctx.fill(shape);
  ctx.restore();
}

/** Corners of a way by road, from where one is to where one wants to be. */
export function drawRoute(ctx: CanvasRenderingContext2D, way: readonly { x: number; z: number }[], width: number): void {
  if (way.length < 2) return;
  const line = () => {
    ctx.beginPath();
    way.forEach((p, i) => (i ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z)));
    ctx.stroke();
  };
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgb(20 8 20 / 70%)';
  ctx.lineWidth = width * 1.5;
  line();
  ctx.strokeStyle = MAP.route;
  ctx.lineWidth = width;
  line();
}
