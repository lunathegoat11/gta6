import {
  Detour, NavMesh, NavMeshCreateParams, NavMeshParams, NavMeshQuery, QueryFilter, Recast, RecastBuildContext, TriangleAreasArray, TrianglesArray,
  UnsignedCharArray, VerticesArray, allocCompactHeightfield, allocContourSet, allocHeightfield, allocPolyMesh, allocPolyMeshDetail,
  buildCompactHeightfield, buildContours, buildDistanceField, buildPolyMesh, buildPolyMeshDetail, buildRegions, createHeightfield,
  createNavMeshData, erodeWalkableArea, filterLedgeSpans, filterLowHangingWalkableObstacles, filterWalkableLowHeightSpans,
  freeCompactHeightfield, freeContourSet, freeHeightfield, freePolyMesh, freePolyMeshDetail, init, markBoxArea, markWalkableTriangles,
  rasterizeTriangles, statusFailed,
} from 'recast-navigation';
import { RADIUS } from '../player/size';
import { SIZES } from '../vehicle/ride';
import { HALF_X, HALF_Z, AVENUE, STREET } from '../world/grid';
import { BROOKLYN, HIGHWAY, LIMITS, PIER, RIVER } from '../world/places';
import { CAMERA_ONLY, type Solid } from '../world/solids';

/** What the ground is. Walking on a road costs more than walking around it. */
export const SIDEWALK = 0;
export const ROAD = 1;
const NOWHERE = 0; // Recast's own number for ground nobody can stand on, before a navmesh is made of it

const CELL = 0.16;
const LAYER = 0.08;
const TALL = 1.75;
const CLIMB = 0.36; // curbs, but no counters and no cars
const LOW_STAGE = 0.8; // a wide thing no higher than this is floor, not furniture
/** The city is cut into squares this wide, which are made one by one. */
const CELLS = 320;
export const TILE = CELLS * CELL;
const TILES_X = Math.ceil((LIMITS.east - LIMITS.west) / TILE);
const TILES_Z = Math.ceil((LIMITS.south - LIMITS.north) / TILE);
/** What is made before anyone sets foot in the city: our block and the streets around it. */
const FIRST = { x: HALF_X + AVENUE + 4.3, z: HALF_Z + STREET + 4.3 };

/** Only what the navmesh has to know about the city, so that tests can build it without drawing anything. */
export interface Ground {
  solids: readonly Solid[];
  props: readonly { solids: readonly Solid[] }[];
  parked: readonly { x: number; z: number; heading: number; kind: keyof typeof SIZES }[];
}
/** The same in one list, fit to be sent to a worker. */
export interface Shapes { all: Solid[]; parked: { x: number; z: number; heading: number; kind: keyof typeof SIZES }[] }

export interface Square { tx: number; tz: number }
export const squareAt = (x: number, z: number): Square => ({ tx: Math.floor((x - LIMITS.west) / TILE), tz: Math.floor((z - LIMITS.north) / TILE) });
export const middleOf = ({ tx, tz }: Square) => ({ x: LIMITS.west + (tx + 0.5) * TILE, z: LIMITS.north + (tz + 0.5) * TILE });
export const inCity = ({ tx, tz }: Square): boolean => tx >= 0 && tz >= 0 && tx < TILES_X && tz < TILES_Z;

/** Anything that is walked on and not around. */
const isFloor = (s: Solid): boolean => s.shape === 'box' && !s.turn && s.y + s.h / 2 < LOW_STAGE + 0.2 && s.w * s.d > 6 && Math.min(s.w, s.d) > 2;

export const shapesOf = ({ solids, props, parked }: Ground): Shapes => ({
  all: [...solids, ...props.flatMap((p) => p.solids)].filter((s) => s.layer !== CAMERA_ONLY),
  parked: parked.map(({ x, z, heading, kind }) => ({ x, z, heading, kind })),
});

/** Places at road level that are for walking all the same, as [x, z, half width, half depth]. */
const ON_FOOT = [
  [(RIVER.west + PIER.end) / 2 - 2, PIER.z, (PIER.end - RIVER.west) / 2 + 4, PIER.half], // the pier
  [(BROOKLYN.x + 442) / 2, 0, (442 - BROOKLYN.x) / 2, 240], // Brooklyn's promenade
] as const;
/** And places where nobody walks. */
const OFF_LIMITS = [
  [HIGHWAY.x, 0, (HIGHWAY.east - HIGHWAY.west) / 2, 240],
  [(RIVER.west + RIVER.east) / 2, (LIMITS.north - 40 + PIER.z - PIER.half) / 2, (RIVER.east - RIVER.west) / 2, (PIER.z - PIER.half - LIMITS.north + 40) / 2],
  [(RIVER.west + RIVER.east) / 2, (LIMITS.south + 40 + PIER.z + PIER.half) / 2, (RIVER.east - RIVER.west) / 2, (LIMITS.south + 40 - PIER.z - PIER.half) / 2],
  [(PIER.end + RIVER.east) / 2, PIER.z, (RIVER.east - PIER.end) / 2, PIER.half + 2],
] as const;

/**
 * Builds one square of the navmesh from the very shapes Rapier collides with, so the two can't disagree. Floors are
 * rasterized; everything else is cut out of them. Roads become an area of their own before the ground is divided into
 * polygons, or one polygon could be half sidewalk and half road. Null where there is nothing to stand on.
 */
export function buildSquare({ all, parked }: Shapes, { tx, tz }: Square): Uint8Array | null {
  const border = Math.ceil(RADIUS / CELL) + 3; // neighbours are looked at too, or the squares would not fit together
  const side = CELLS + border * 2;
  const edge = border * CELL;
  const [x0, z0] = [LIMITS.west + tx * TILE - edge, LIMITS.north + tz * TILE - edge];
  const [x1, z1] = [x0 + side * CELL, z0 + side * CELL];
  const near = (x: number, z: number, w: number, d: number) => x + w > x0 && x - w < x1 && z + d > z0 && z - d < z1;

  const points: number[] = [];
  const faces: number[] = [];
  const floor = (ax: number, az: number, bx: number, bz: number, y: number) => {
    const n = points.length / 3;
    points.push(ax, y, az, ax, y, bz, bx, y, bz, bx, y, az);
    faces.push(n, n + 1, n + 2, n, n + 2, n + 3);
  };
  const here = all.filter((s) => {
    const reach = s.turn ? Math.max(s.w, s.d) / 2 : 0;
    return near(s.x, s.z, reach || s.w / 2, reach || (s.shape === 'box' ? s.d : s.w) / 2);
  });
  floor(x0, z0, x1, z1, 0);
  for (const s of here) if (isFloor(s)) floor(Math.max(x0, s.x - s.w / 2), Math.max(z0, s.z - s.d / 2), Math.min(x1, s.x + s.w / 2), Math.min(z1, s.z + s.d / 2), s.y + s.h / 2);

  const context = new RecastBuildContext();
  const [min, max]: [number, number, number][] = [[x0, -0.4, z0], [x1, 4, z1]];
  const climb = Math.floor(CLIMB / LAYER);
  const tall = Math.ceil(TALL / LAYER);
  const check = (ok: boolean, what: string): void => {
    if (!ok) throw new Error(`Navmesh: could not ${what}`);
  };

  const vertices = new VerticesArray();
  vertices.copy(Float32Array.from(points));
  const triangles = new TrianglesArray();
  triangles.copy(Int32Array.from(faces));
  const count = faces.length / 3;
  const areas = new TriangleAreasArray();
  areas.resize(count);
  const heights = allocHeightfield();
  check(createHeightfield(context, heights, side, side, min!, max!, CELL, LAYER), 'lay out the grid');
  markWalkableTriangles(context, 50, vertices, points.length / 3, triangles, count, areas);
  check(rasterizeTriangles(context, vertices, points.length / 3, triangles, areas, count, heights, climb), 'rasterize the ground');
  for (const a of [vertices, triangles, areas]) a.destroy();
  filterLowHangingWalkableObstacles(context, climb, heights);
  filterLedgeSpans(context, tall, climb, heights);
  filterWalkableLowHeightSpans(context, tall, heights);

  const open = allocCompactHeightfield();
  check(buildCompactHeightfield(context, tall, climb, heights, open), 'compact the ground');
  freeHeightfield(heights);
  for (const s of here) {
    const [bottom, top] = [s.y - s.h / 2, s.y + s.h / 2];
    // Too low to matter, or too high to bump into.
    if (isFloor(s) || top < CLIMB + 0.1 || bottom > TALL + 0.2) continue;
    const reach = s.turn ? Math.max(s.w, s.d) / 2 : 0;
    const [w, d] = [reach || s.w / 2, reach || (s.shape === 'box' ? s.d : s.w) / 2];
    markBoxArea(context, [s.x - w, bottom - 1, s.z - d], [s.x + w, top + 0.2, s.z + d], NOWHERE, open);
  }
  for (const p of parked) {
    const { length, width } = SIZES[p.kind];
    const along = Math.abs(Math.cos(p.heading)) > 0.7;
    const [w, d] = along ? [width / 2, length / 2] : [length / 2, width / 2];
    if (near(p.x, p.z, w, d)) markBoxArea(context, [p.x - w, -1, p.z - d], [p.x + w, 2, p.z + d], NOWHERE, open);
  }
  for (const [x, z, w, d] of OFF_LIMITS) if (near(x, z, w, d)) markBoxArea(context, [x - w, -1, z - d], [x + w, 3, z + d], NOWHERE, open);
  check(erodeWalkableArea(context, Math.ceil(RADIUS / CELL), open), 'keep a distance from walls');
  // After that, so that nobody keeps a distance from the curb. What is ground level is road, with a few exceptions.
  markBoxArea(context, [x0, -0.3, z0], [x1, 0.12, z1], ROAD_MARK, open);
  for (const [x, z, w, d] of ON_FOOT) if (near(x, z, w, d)) markBoxArea(context, [x - w, -0.3, z - d], [x + w, 0.12, z + d], Recast.RC_WALKABLE_AREA, open);

  check(buildDistanceField(context, open), 'measure the open ground');
  check(buildRegions(context, open, border, 64, 400), 'divide the ground');
  const contours = allocContourSet();
  check(buildContours(context, open, 1.1, Math.round(14 / CELL), contours, Recast.RC_CONTOUR_TESS_WALL_EDGES), 'draw the outlines');
  const polys = allocPolyMesh();
  check(buildPolyMesh(context, contours, 6, polys), 'make polygons');
  const detail = allocPolyMeshDetail();
  const some = polys.npolys() > 0;
  if (some) check(buildPolyMeshDetail(context, polys, open, 1.2, LAYER, detail), 'add heights');
  freeCompactHeightfield(open);
  freeContourSet(contours);
  let data: Uint8Array | null = null;
  if (some) {
    for (let i = 0; i < polys.npolys(); i++) {
      polys.setAreas(i, polys.areas(i) === ROAD_MARK ? ROAD : SIDEWALK);
      polys.setFlags(i, 1);
    }
    const params = new NavMeshCreateParams();
    params.setPolyMeshCreateParams(polys);
    params.setPolyMeshDetailCreateParams(detail);
    params.setWalkableHeight(TALL);
    params.setWalkableRadius(RADIUS);
    params.setWalkableClimb(CLIMB);
    params.setCellSize(CELL);
    params.setCellHeight(LAYER);
    params.setBuildBvTree(true);
    params.setTileX(tx);
    params.setTileY(tz);
    const made = createNavMeshData(params);
    params.destroy();
    check(made.success, 'finish');
    data = Uint8Array.from(made.navMeshData!.toTypedArray() as Uint8Array);
    made.navMeshData!.destroy();
  }
  freePolyMesh(polys);
  freePolyMeshDetail(detail);
  context.destroy();
  return data;
}
const ROAD_MARK = 5;
export const ready = init;

/** Where people can walk. It grows square by square, outward from wherever the player is. */
export class CityMesh {
  readonly navMesh = new NavMesh();
  readonly query: NavMeshQuery;
  private done = new Set<number>();

  constructor() {
    const params = NavMeshParams.create({
      orig: { x: LIMITS.west, y: -0.4, z: LIMITS.north }, tileWidth: TILE, tileHeight: TILE, maxTiles: 256, maxPolys: 1 << 14,
    });
    if (!this.navMesh.initTiled(params)) throw new Error('Navmesh: could not start');
    this.query = new NavMeshQuery(this.navMesh);
  }

  private key = ({ tx, tz }: Square): number => tz * TILES_X + tx;

  /** Whether people can find their way at a place yet. */
  knows(at: Square): boolean {
    return this.done.has(this.key(at));
  }

  add(at: Square, data: Uint8Array | null): void {
    if (this.knows(at)) return;
    this.done.add(this.key(at));
    if (!data) return;
    const own = new UnsignedCharArray();
    own.copy(data);
    const { status } = this.navMesh.addTile(own, Detour.DT_TILE_FREE_DATA, 0);
    if (statusFailed(status)) throw new Error('Navmesh: a square does not fit');
  }

  /** The nearest square to a place that hasn't been made, or null if the city is complete. */
  missing(x: number, z: number, asked: (at: Square) => boolean = () => false): Square | null {
    let best: Square | null = null;
    let least = Infinity;
    for (let tz = 0; tz < TILES_Z; tz++) for (let tx = 0; tx < TILES_X; tx++) {
      const at = { tx, tz };
      if (this.knows(at) || asked(at)) continue;
      const m = middleOf(at);
      const far = Math.hypot(m.x - x, m.z - z);
      if (far < least) [best, least] = [at, far];
    }
    return best;
  }
}

/** The part of the city one starts in. The rest follows from streamCity(), or not at all. */
export async function buildCityMesh(ground: Ground): Promise<CityMesh> {
  await init();
  const city = new CityMesh();
  const shapes = shapesOf(ground);
  const [from, to] = [squareAt(-FIRST.x, -FIRST.z), squareAt(FIRST.x, FIRST.z)];
  for (let tz = from.tz; tz <= to.tz; tz++) for (let tx = from.tx; tx <= to.tx; tx++) city.add({ tx, tz }, buildSquare(shapes, { tx, tz }));
  return city;
}

/** How much each metre of road counts for someone, compared with a metre of sidewalk. */
export function roadCosts(filter: QueryFilter, cost: number): QueryFilter {
  filter.setAreaCost(SIDEWALK, 1);
  filter.setAreaCost(ROAD, cost);
  return filter;
}
