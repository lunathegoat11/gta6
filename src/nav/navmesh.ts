import {
  NavMesh, NavMeshCreateParams, NavMeshQuery, QueryFilter, Recast, RecastBuildContext, TriangleAreasArray, TrianglesArray, VerticesArray,
  allocCompactHeightfield, allocContourSet, allocHeightfield, allocPolyMesh, allocPolyMeshDetail, buildCompactHeightfield, buildContours,
  buildDistanceField, buildPolyMesh, buildPolyMeshDetail, buildRegions, calcGridSize, createHeightfield, createNavMeshData, erodeWalkableArea,
  filterLedgeSpans, filterLowHangingWalkableObstacles, filterWalkableLowHeightSpans, freeCompactHeightfield, freeContourSet, freeHeightfield,
  freePolyMesh, freePolyMeshDetail, init, markBoxArea, markWalkableTriangles, rasterizeTriangles,
} from 'recast-navigation';
import { getPositionsAndIndices } from '@recast-navigation/three';
import { BoxGeometry, Mesh, PlaneGeometry } from 'three';
import { RADIUS } from '../player/player';
import { SIZES } from '../vehicle/ride';
import { AVENUE, AVENUE_X, HALF_X, HALF_Z, STREET, STREET_Z } from '../world/grid';
import { CAMERA_ONLY, type Solid } from '../world/solids';

/** What the ground is. Walking on a road costs more than walking around it. */
export const SIDEWALK = 0;
export const ROAD = 1;
const NOWHERE = 0; // Recast's own number for ground nobody can stand on, before a navmesh is made of it

/** The block with the streets around it and the sidewalks across them. */
export const EDGE_X = HALF_X + AVENUE + 4.3;
export const EDGE_Z = HALF_Z + STREET + 4.3;
const CELL = 0.16;
const LAYER = 0.08;
const TALL = 1.75;
const CLIMB = 0.36; // curbs, but no counters and no cars
const LOW_STAGE = 0.8; // a wide thing no higher than this is floor, not furniture

/** Only what the navmesh has to know about the city, so that tests can build it without drawing anything. */
export interface Ground {
  solids: readonly Solid[];
  props: readonly { solids: readonly Solid[] }[];
  parked: readonly { x: number; z: number; heading: number; kind: keyof typeof SIZES }[];
}

export interface CityMesh { navMesh: NavMesh; query: NavMeshQuery }

/** Anything that is walked on and not around. */
const isFloor = (s: Solid): boolean => s.shape === 'box' && !s.turn && s.y + s.h / 2 < LOW_STAGE + 0.2 && s.w * s.d > 6 && Math.min(s.w, s.d) > 2;
const inside = (s: { x: number; z: number; w: number; d: number }): boolean => Math.abs(s.x) - s.w / 2 < EDGE_X && Math.abs(s.z) - s.d / 2 < EDGE_Z;

/**
 * Builds the navmesh from the very shapes Rapier collides with, so the two can't disagree. Floors are rasterized;
 * everything else is cut out of them. Roads become an area of their own before the ground is divided into polygons,
 * or one polygon could be half sidewalk and half road.
 */
export async function buildCityMesh({ solids, props, parked }: Ground): Promise<CityMesh> {
  await init();
  const all = [...solids, ...props.flatMap((p) => p.solids)].filter((s) => s.layer !== CAMERA_ONLY && inside(s));
  const road = new Mesh(new PlaneGeometry(EDGE_X * 2, EDGE_Z * 2).rotateX(-Math.PI / 2));
  const floors = all.filter(isFloor).map((s) => {
    const m = new Mesh(new BoxGeometry(s.w, s.h, s.d));
    m.position.set(s.x, s.y, s.z);
    return m;
  });
  const meshes = [road, ...floors];
  for (const m of meshes) m.updateMatrixWorld(true);
  const [positions, indices] = getPositionsAndIndices(meshes);
  for (const m of meshes) m.geometry.dispose();

  const context = new RecastBuildContext();
  const [min, max]: [number, number, number][] = [[-EDGE_X, -0.4, -EDGE_Z], [EDGE_X, 4, EDGE_Z]];
  const grid = calcGridSize(min!, max!, CELL);
  const climb = Math.floor(CLIMB / LAYER);
  const tall = Math.ceil(TALL / LAYER);
  const check = (ok: boolean, what: string): void => {
    if (!ok) throw new Error(`Navmesh: could not ${what}`);
  };

  const vertices = new VerticesArray();
  vertices.copy(positions);
  const triangles = new TrianglesArray();
  triangles.copy(Int32Array.from(indices));
  const count = indices.length / 3;
  const areas = new TriangleAreasArray();
  areas.resize(count);
  const heights = allocHeightfield();
  check(createHeightfield(context, heights, grid.width, grid.height, min!, max!, CELL, LAYER), 'lay out the grid');
  markWalkableTriangles(context, 50, vertices, positions.length / 3, triangles, count, areas);
  check(rasterizeTriangles(context, vertices, positions.length / 3, triangles, areas, count, heights, climb), 'rasterize the ground');
  for (const a of [vertices, triangles, areas]) a.destroy();
  filterLowHangingWalkableObstacles(context, climb, heights);
  filterLedgeSpans(context, tall, climb, heights);
  filterWalkableLowHeightSpans(context, tall, heights);

  const open = allocCompactHeightfield();
  check(buildCompactHeightfield(context, tall, climb, heights, open), 'compact the ground');
  freeHeightfield(heights);
  for (const s of all) {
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
    markBoxArea(context, [p.x - w, -1, p.z - d], [p.x + w, 2, p.z + d], NOWHERE, open);
  }
  check(erodeWalkableArea(context, Math.ceil(RADIUS / CELL), open), 'keep a distance from walls');
  // After that, so that nobody keeps a distance from the curb. What is ground level is road.
  for (const [x, z, w, d] of [[0, STREET_Z, EDGE_X, STREET / 2], [0, -STREET_Z, EDGE_X, STREET / 2], [AVENUE_X, 0, AVENUE / 2, EDGE_Z], [-AVENUE_X, 0, AVENUE / 2, EDGE_Z]] as const) {
    markBoxArea(context, [x - w, -0.3, z - d], [x + w, 0.12, z + d], ROAD_MARK, open);
  }

  check(buildDistanceField(context, open), 'measure the open ground');
  check(buildRegions(context, open, 0, 64, 400), 'divide the ground');
  const contours = allocContourSet();
  check(buildContours(context, open, 1.1, Math.round(14 / CELL), contours, Recast.RC_CONTOUR_TESS_WALL_EDGES), 'draw the outlines');
  const polys = allocPolyMesh();
  check(buildPolyMesh(context, contours, 6, polys), 'make polygons');
  const detail = allocPolyMeshDetail();
  check(buildPolyMeshDetail(context, polys, open, 1.2, LAYER, detail), 'add heights');
  freeCompactHeightfield(open);
  freeContourSet(contours);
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
  const made = createNavMeshData(params);
  params.destroy();
  freePolyMesh(polys);
  freePolyMeshDetail(detail);
  context.destroy();
  check(made.success, 'finish');
  const navMesh = new NavMesh();
  check(navMesh.initSolo(made.navMeshData!), 'start');
  return { navMesh, query: new NavMeshQuery(navMesh) };
}
const ROAD_MARK = 5;

/** How much each metre of road counts for someone, compared with a metre of sidewalk. */
export function roadCosts(filter: QueryFilter, cost: number): QueryFilter {
  filter.setAreaCost(SIDEWALK, 1);
  filter.setAreaCost(ROAD, cost);
  return filter;
}
