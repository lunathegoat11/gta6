import { STREET_Z } from './grid';

/** The river runs north and south past the end of the streets, with the highway on this bank and Brooklyn on the other. */
export const RIVER = { west: 268, east: 430 };
export const HIGHWAY = { x: 246, west: 228, east: 260, median: 1.4 };
/** Middle of each lane, southbound first. Everybody keeps right. */
export const HIGHWAY_LANES = { south: [241.2, 237.4, 233.6], north: [250.8, 254.6, 258] } as const;
/** The bridge carries on from the street on the south side of our block. */
export const BRIDGE = {
  z: STREET_Z, up: 130, top: 222, down: 438, land: 522, height: 8.2, narrow: 5, wide: 6.9, towers: [302, 396],
};
export const PIER = { z: 99, half: 8, end: 318 };
export const BROOKLYN = { x: 430, loop: 548, end: 566 };
/** Carts and trucks with something to eat: where the seller stands, and which way they look. */
export const STANDS = [
  { x: 9.7, z: -25.4, heading: Math.PI, name: 'Hot dogs on 13th' },
  { x: 121.9, z: -38.7, heading: Math.PI, name: 'Taco truck' },
  { x: 269.8, z: 103, heading: Math.PI, name: 'Pier 36 Grill' },
  { x: 441.3, z: 58.2, heading: Math.PI / 2, name: 'Brooklyn Bites' },
  { x: 437.4, z: 10, heading: -Math.PI / 2, name: 'Hot dogs by the water' },
] as const;
/** The garage across the street: the middle of its floor, half its door, how deep it is and where the door hangs. */
export const GARAGE = { x: -49, z: -49, half: 3.5, high: 4.1, deep: 14, front: -42.5 };
export const inGarage = (x: number, z: number): boolean => Math.abs(x - GARAGE.x) < GARAGE.half && z < GARAGE.front - 1.5 && z > GARAGE.front - GARAGE.deep;
/** The emergency entrance, and the curb in front of it where the ambulance stands. */
export const HOSPITAL = { x: 60, z: -93.4 };
/** How far one can go. */
export const LIMITS = { west: -212, east: BROOKLYN.end, north: -212, south: 212 };
/** Cross streets that reach the highway. */
export const RAMPS_Z = [-99, 99];

/** Half the width of the bridge's road at a place along it. */
export function bridgeHalf(x: number): number {
  const t = Math.max(0, Math.min(1, (x - BRIDGE.top + 14) / 14)) * Math.max(0, Math.min(1, (BRIDGE.land - x) / 20));
  return BRIDGE.narrow + (BRIDGE.wide - BRIDGE.narrow) * t;
}

/** Height of the bridge's road, 0 where it is an ordinary street. */
export function bridgeHeight(x: number): number {
  const { up, top, down, land, height } = BRIDGE;
  if (x <= up || x >= land) return 0;
  if (x < top) return (height * (x - up)) / (top - up);
  if (x > down) return (height * (land - x)) / (land - down);
  return height;
}

/** Water, with nothing under one's feet. */
export function overWater(x: number, z: number): boolean {
  if (x < RIVER.west + 0.6 || x > RIVER.east - 0.6) return false;
  return !(Math.abs(z - PIER.z) < PIER.half && x < PIER.end);
}

/** Height of the road at a place. Whoever drives north or south there is on the highway, below the bridge. */
export function roadHeight(x: number, z: number, northSouth = false): number {
  return !northSouth && Math.abs(z - BRIDGE.z) < BRIDGE.wide ? bridgeHeight(x) : 0;
}
