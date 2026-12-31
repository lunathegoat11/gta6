export interface Look {
  coat: number; shirt: number; skin: number; pants: number; hair: number; shoes: number;
  hat: boolean;
  /** Hair down to the shoulders. */
  long: boolean;
  /** Police uniform: badge, belt and a peaked cap. */
  uniform?: boolean;
  /** Special unit: helmet, goggles and a heavy vest. */
  swat?: boolean;
  /** Height compared with the player. */
  tall: number;
}

/** The player: green coat and an orange beanie, easy to find in a crowd. */
export const PLAYER_LOOK: Look = {
  coat: 0x44613f, shirt: 0xd9d4c6, skin: 0xb07a55, pants: 0x2c3650, hair: 0xd9632b, shoes: 0xe8e2d2, hat: true, long: false, tall: 1,
};

const person = (
  coat: number, shirt: number, skin: number, pants: number, hair: number, shoes: number, tall: number, extra: 'hat' | 'long' | null = null,
): Look => ({ coat, shirt, skin, pants, hair, shoes, tall, hat: extra === 'hat', long: extra === 'long' });

const STRANGERS: Look[] = [
  person(0x4a5a72, 0xe3dfd4, 0xc99a78, 0x33353b, 0x1c1714, 0x2a2420, 1.02),
  person(0x8a3f36, 0x2a2b2f, 0x8a5a3c, 0x2b3245, 0x15130f, 0xd9d5cc, 0.94, 'long'),
  person(0x9a937e, 0x5b6470, 0xe0b594, 0x4b4238, 0x6e6a66, 0x3a2d22, 0.98),
  person(0x2f3338, 0xb8463a, 0x6b432c, 0x55606e, 0x15130f, 0xb9b4a8, 1.05),
  person(0x5b6e52, 0xd8c9a0, 0xd0a282, 0x2a2c31, 0x3b2a1c, 0x4a4038, 1, 'hat'),
  person(0xb98a3e, 0x2f3b52, 0xa8714c, 0x383c4c, 0x241a14, 0x24201d, 0.93, 'long'),
  person(0x3d5b66, 0xe8e4da, 0xe3bd9f, 0x6b5a45, 0x9a6a35, 0xe2ddd0, 0.95, 'long'),
  person(0x6d4b5e, 0x1f2125, 0x7a4d33, 0x23262e, 0x0f0d0b, 0x5a4636, 1.03),
  person(0xc9c3b4, 0x3a4a3c, 0x9b6a48, 0x3b4a66, 0x2b1f17, 0x35302b, 0.99, 'hat'),
];

const officer = (skin: number, hair: number, tall: number, extra: 'long' | null = null): Look =>
  ({ ...person(0x141d33, 0x0b1020, skin, 0x10131c, hair, 0x0a0a0b, tall, extra), uniform: true });

const OFFICERS: Look[] = [
  officer(0xc99a78, 0x1c1714, 1.03), officer(0x6b432c, 0x0f0d0b, 1.01), officer(0xe0b594, 0x7a5a36, 0.96, 'long'), officer(0xa8714c, 0x15130f, 1.04),
];

const SWAT: Look = { ...person(0x15171a, 0x0b0c0e, 0x8a5a3c, 0x17191c, 0x0f0d0b, 0x0a0a0b, 1.05), swat: true };
/** From this number on they belong to the special unit. */
export const SPECIAL = 100;

export const officerLook = (face: number): Look => (face >= SPECIAL ? SWAT : OFFICERS[face % OFFICERS.length]!);

/** Out for the night. The first is the DJ, then the bouncer, then the stage crew in matching gold. */
const CLUB: Look[] = [
  person(0x101014, 0x2fe0d0, 0x8a5a3c, 0x15161a, 0x2fe0d0, 0xf0eee9, 1.01, 'hat'),
  person(0x0b0c0e, 0xe9e6df, 0x6b432c, 0x0d0e11, 0x0c0b0a, 0x0a0a0b, 1.13),
  person(0xd8a52a, 0x15161a, 0xa8714c, 0x141518, 0x15130f, 0xf0eee9, 1),
  person(0xc21f6b, 0x15161a, 0xd0a282, 0x17181c, 0x2a1a12, 0xe9e6df, 0.96, 'long'),
  person(0x2a6fd0, 0xe9e6df, 0x6b432c, 0x2a2c31, 0x0f0d0b, 0xe9e6df, 1.04),
  person(0xe9e6df, 0x9aa0a8, 0xe0b594, 0x1b2433, 0x6b3a1c, 0x24201d, 1.02),
  person(0x6a2fb8, 0x15161a, 0x9b6a48, 0x101114, 0x15130f, 0xc9a13a, 0.94, 'long'),
  person(0x15161a, 0xc21f2b, 0xc99a78, 0x33353b, 0x1c1714, 0xe9e6df, 1.03),
  person(0x1fa37a, 0x15161a, 0x7a4d33, 0x15161a, 0x0f0d0b, 0xe9e6df, 0.97, 'long'),
];

export const strangerLook = (face: number): Look => (face >= 2000 ? CLUB[(face - 2000) % CLUB.length]! : STRANGERS[face % STRANGERS.length]!);
