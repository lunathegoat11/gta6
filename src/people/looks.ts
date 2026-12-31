export interface Look { coat: number; skin: number; pants: number; hair: number; shoes: number; hat: boolean }

/** The player, for now: green coat and an orange beanie, easy to find in a crowd. */
export const PLAYER_LOOK: Look = { coat: 0x44613f, skin: 0xb07a55, pants: 0x2c3650, hair: 0xd9632b, shoes: 0xe8e2d2, hat: true };

const STRANGERS: Look[] = [
  { coat: 0x4a5a72, skin: 0xc99a78, pants: 0x33353b, hair: 0x1c1714, shoes: 0x2a2420, hat: false },
  { coat: 0x8a3f36, skin: 0x8a5a3c, pants: 0x2b3245, hair: 0x15130f, shoes: 0xd9d5cc, hat: false },
  { coat: 0x9a937e, skin: 0xe0b594, pants: 0x4b4238, hair: 0x6e6a66, shoes: 0x3a2d22, hat: false },
  { coat: 0x2f3338, skin: 0x6b432c, pants: 0x55606e, hair: 0x15130f, shoes: 0xb9b4a8, hat: false },
  { coat: 0x5b6e52, skin: 0xd0a282, pants: 0x2a2c31, hair: 0x3b2a1c, shoes: 0x4a4038, hat: true },
  { coat: 0xb98a3e, skin: 0xa8714c, pants: 0x383c4c, hair: 0x241a14, shoes: 0x24201d, hat: false },
];

export const strangerLook = (face: number): Look => STRANGERS[face % STRANGERS.length]!;
