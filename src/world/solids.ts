import type { Turn } from './shapeBatch';

/** Collision layers, as bit flags. */
export const SOLID = 1; // stops the player and the camera
export const THIN = 2; // stops the player only
export const CAMERA_ONLY = 4; // stops the camera only
export const PLAYER = 8;
export const VEHICLE = 16;
export const TRAFFIC = 32; // cars driven by the game; the camera ignores them, or it would jump whenever one passed

/** A plain description of a collision shape, independent of the physics library. */
export interface Solid {
  shape: 'box' | 'cylinder' | 'ball';
  x: number; y: number; z: number; // centre
  w: number; h: number; d: number; // full size; cylinders and balls use w as the diameter
  turn?: Turn;
  layer: number;
}
