export interface Look {
  coat: number; shirt: number; skin: number; pants: number; hair: number; shoes: number;
  /** Which realistic body they have, by its name in public/models/people.json. */
  body: string;
  /** On stage: the color of the metallic jacket, and of the tubes of light sewn onto it. */
  stage?: { jacket: number; glow: number };
  /** New clothes over the ones the body came with: a color each, or nothing. */
  dyed?: { top?: number; pants?: number; shoes?: number };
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

/** The player: brown hoodie, dark jeans. */
export const PLAYER_LOOK: Look = {
  coat: 0x3a2a22, shirt: 0x2a1e18, skin: 0xc99a78, pants: 0x2a2e36, hair: 0x2a1c14, shoes: 0x1c1c1e, hat: false, long: false, tall: 1, body: 'Male_Adult_20',
};

const person = (
  body: string, coat: number, shirt: number, skin: number, pants: number, hair: number, shoes: number, tall: number, extra: 'hat' | 'long' | null = null,
): Look => ({ body, coat, shirt, skin, pants, hair, shoes, tall, hat: extra === 'hat', long: extra === 'long' });

const STRANGERS: Look[] = [
  person('Male_Adult_04', 0x26282b, 0x2f8fb8, 0x8a5a3c, 0x4b3d2c, 0x15100c, 0xd9d5cc, 1.02),
  person('Female_Adult_08', 0x8d8f92, 0x8d8f92, 0xe0b594, 0x3f5c80, 0x2a1c14, 0x6b4326, 0.98, 'long'),
  person('Male_Adult_08', 0x9ab8d8, 0x9ab8d8, 0xd0a282, 0x2c3344, 0x3b2a1c, 0x1c1c1e, 1.01),
  person('Business_Male_05', 0x24262b, 0x6d3f86, 0x7a4d33, 0x23262e, 0x0f0d0b, 0x0c0c0d, 1),
  person('Female_Adult_01', 0xd77a94, 0xd77a94, 0xe3bd9f, 0x4a6b90, 0xc79a5a, 0x6b4a30, 0.97, 'long'),
  person('Male_Adult_12', 0x4a6284, 0xe9e6df, 0x5a3826, 0x86a0c0, 0x0f0d0b, 0xe2ddd0, 1.03),
  person('Female_Adult_03', 0x7a2f96, 0x7a2f96, 0xd8ab88, 0x202126, 0x0f0d0b, 0x141416, 0.96, 'long'),
  person('Male_Adult_09', 0x24262c, 0x24262c, 0xd0a282, 0x86a0b8, 0x15130f, 0x3a2d22, 1.01),
  person('Delivery_Male_01', 0xa82f2a, 0xa82f2a, 0xc99a78, 0x7f98b4, 0x2a2624, 0x1c1a18, 1.02, 'hat'),
  person('Business_Female_01', 0x1d2027, 0xe9e6df, 0x7a4d33, 0x1d2027, 0x15100c, 0x5a3c26, 0.99),
  person('Male_Adult_17', 0x2450a8, 0xd9dbdd, 0xa8714c, 0x2c3344, 0x0f0d0b, 0xe9e6df, 1),
  person('Female_Adult_14', 0xa39a88, 0x4a3a32, 0xe0b594, 0x26303c, 0x5a3a22, 0x3a2a22, 0.98),
  person('Male_Adult_03', 0x5a544c, 0x6b2030, 0xd8ab88, 0x1f2023, 0xb0aba2, 0x24201d, 0.99),
  person('Female_Adult_05', 0xd99a9c, 0x9ab0c8, 0xe3bd9f, 0x3f5c80, 0x1c1410, 0x1c1c1e, 0.97),
  person('Male_Adult_10', 0x8a2026, 0x8a2026, 0xd0a282, 0x2a2c31, 0x0f0d0b, 0xe9e6df, 0.98),
  person('Female_Adult_17', 0x4fae7a, 0x4fae7a, 0xe3bd9f, 0xa9c4dd, 0xb98a50, 0x7a5a40, 0.99),
  person('Male_Adult_06', 0xc22a24, 0xc22a24, 0xe0b594, 0x33485e, 0x6b4326, 0x4a6284, 1.02),
  person('Female_Adult_12', 0x202226, 0x6d2f8a, 0xe3bd9f, 0x2c3a4a, 0x5a2a1c, 0x17181b, 0.95, 'long'),
];

/** How many different strangers there are. */
export const KINDS = STRANGERS.length;

const officer = (body: string, skin: number, hair: number, tall: number, extra: 'long' | null = null): Look =>
  ({ ...person(body, 0x141d33, 0x0b1020, skin, 0x10131c, hair, 0x0a0a0b, tall, extra), uniform: true });

const OFFICERS: Look[] = [
  officer('Police_Male_07', 0xc99a78, 0x1c1714, 1.01), officer('Security_Male_01', 0xd8ab88, 0x5a4a3c, 1.01), officer('Security_Female_01', 0xe0b594, 0x1c1410, 0.99), officer('Police_Male_06', 0xd0a282, 0x2a1c14, 1.02),
];

const SWAT: Look = { ...person('Police_Male_02', 0x15171a, 0x0b0c0e, 0x8a5a3c, 0x17191c, 0x0f0d0b, 0x0a0a0b, 1.05), swat: true };
/** From this number on they belong to the special unit. */
export const SPECIAL = 100;

export const officerLook = (face: number): Look => (face >= SPECIAL ? SWAT : OFFICERS[face % OFFICERS.length]!);

/** Out for the night. The first is the DJ, then the bouncer, then the stage crew in matching gold. */
const CLUB: Look[] = [
  person('Male_Adult_17', 0x2450a8, 0xd9dbdd, 0xa8714c, 0x2c3344, 0x0f0d0b, 0xe9e6df, 1),
  person('Business_Male_01', 0x0b0c0e, 0xe9e6df, 0xd0a282, 0x0d0e11, 0x1c1410, 0x0a0a0b, 1.08),
  person('Male_Adult_10', 0x8a2026, 0x8a2026, 0xd0a282, 0x2a2c31, 0x0f0d0b, 0xe9e6df, 1),
  person('Female_Party_02', 0x4a3a3c, 0x4a3a3c, 0x9b6a48, 0x141416, 0x1c1410, 0x141416, 0.98, 'long'),
  person('Male_Adult_12', 0x4a6284, 0xe9e6df, 0x5a3826, 0x86a0c0, 0x0f0d0b, 0xe2ddd0, 1.02),
  person('Female_Adult_03', 0x7a2f96, 0x7a2f96, 0xd8ab88, 0x202126, 0x0f0d0b, 0x141416, 0.97, 'long'),
  person('Male_Adult_04', 0x26282b, 0x2f8fb8, 0x8a5a3c, 0x4b3d2c, 0x15100c, 0xd9d5cc, 1.02),
  person('Female_Adult_08', 0x8d8f92, 0x8d8f92, 0xe0b594, 0x3f5c80, 0x2a1c14, 0x6b4326, 0.98, 'long'),
  person('Male_Adult_09', 0x24262c, 0x24262c, 0xd0a282, 0x86a0b8, 0x15130f, 0x3a2d22, 1.01),
  person('Female_Adult_17', 0x4fae7a, 0x4fae7a, 0xe3bd9f, 0xa9c4dd, 0xb98a50, 0x7a5a40, 0.98),
  person('Business_Male_05', 0x24262b, 0x6d3f86, 0x7a4d33, 0x23262e, 0x0f0d0b, 0x0c0c0d, 1),
];

/** Dana, who hands out the errands. */
export const DANA = 3000;
const DANA_LOOK = person('Female_Adult_07', 0x3a2420, 0x7a2530, 0xd8ab88, 0x5f7894, 0x3a2418, 0x4a2c20, 1);

/** Vincent, then his men. */
export const GANG = 3100;
const GANG_LOOKS = [person('Business_Male_04', 0x3a3a3c, 0x55585c, 0xd8ab88, 0x232326, 0xc99a78, 0x0c0c0d, 1.02), person('Business_Male_01', 0x0b0c0e, 0xe9e6df, 0xd0a282, 0x0d0e11, 0x1c1410, 0x0a0a0b, 1.05)];

/** The stage crew: three people, one act. */
export const STAGE_CREW = 2100;
/** Passengers and customers: a few faces that take turns, all made before the game starts. */
export const FARES = [3, 8, 11, 14, 17, 22] as const;
const CREW: Look[] = [
  { ...person('Female_Adult_12', 0xb9bcc6, 0x15161a, 0xe3bd9f, 0x17181c, 0x5a2a1c, 0xe9e6df, 0.98, 'long'), stage: { jacket: 0xc9ccd6, glow: 0xff2fb0 } },
  { ...person('Male_Adult_04', 0xd0a03a, 0x15161a, 0x8a5a3c, 0x17181c, 0x15100c, 0xe9e6df, 1.02), stage: { jacket: 0xe0ac3a, glow: 0x2fe8ff } },
  { ...person('Male_Adult_10', 0x8f7bd8, 0x15161a, 0xd0a282, 0x17181c, 0x0f0d0b, 0xe9e6df, 1), stage: { jacket: 0x9a86ea, glow: 0x7dff3a } },
];

export const strangerLook = (face: number): Look => (face >= STAGE_CREW && face < STAGE_CREW + 3 ? CREW[face - STAGE_CREW]! : face >= GANG ? GANG_LOOKS[Math.min(1, face - GANG)]! : face === DANA ? DANA_LOOK : face >= 2000 ? CLUB[(face - 2000) % CLUB.length]! : STRANGERS[face % STRANGERS.length]!);
