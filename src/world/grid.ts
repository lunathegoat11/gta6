/*
 * One unit is one metre. Avenues run along z, side streets along x.
 * A real Manhattan block is about 80 x 270 m; this one is roughly half scale.
 */
export const BLOCK_X = 140;
export const BLOCK_Z = 56;
export const AVENUE = 16;
export const STREET = 10;
export const HALF_X = BLOCK_X / 2;
export const HALF_Z = BLOCK_Z / 2;
/** Middle of the avenues and of the streets next to our block. */
export const AVENUE_X = HALF_X + AVENUE / 2;
export const STREET_Z = HALF_Z + STREET / 2;
