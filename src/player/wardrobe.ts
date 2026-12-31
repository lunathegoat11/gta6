import { PLAYER_LOOK, type Look } from '../people/looks';

export interface Garment {
  /** Brand and name together, all in this one list so they are easy to swap. */
  name: string;
  kind: 'top' | 'pants' | 'shoes' | 'head';
  price: number;
  /** Shown in the menu. */
  color: number;
  wears: Partial<Look>;
}

export const GARMENTS: Garment[] = [
  { name: 'Nike Tech Fleece', kind: 'top', price: 130, color: 0x202226, wears: { coat: 0x202226, shirt: 0x8d9298 } },
  { name: 'Carhartt Detroit Jacket', kind: 'top', price: 190, color: 0x8a5a2b, wears: { coat: 0x8a5a2b, shirt: 0x2a2b2f } },
  { name: 'The North Face Nuptse', kind: 'top', price: 330, color: 0xd9a514, wears: { coat: 0xd9a514, shirt: 0x101114 } },
  { name: 'Supreme Box Logo Hoodie', kind: 'top', price: 450, color: 0xb3161c, wears: { coat: 0xb3161c, shirt: 0xe9e6df } },
  { name: "Levi's 501", kind: 'pants', price: 90, color: 0x3a5578, wears: { pants: 0x3a5578 } },
  { name: 'Adidas Track Pants', kind: 'pants', price: 75, color: 0x121316, wears: { pants: 0x121316 } },
  { name: 'Dickies 874', kind: 'pants', price: 45, color: 0x9a8560, wears: { pants: 0x9a8560 } },
  { name: 'Nike Air Force 1', kind: 'shoes', price: 115, color: 0xf0eee9, wears: { shoes: 0xf0eee9 } },
  { name: 'Air Jordan 1', kind: 'shoes', price: 190, color: 0xb01c22, wears: { shoes: 0xb01c22 } },
  { name: 'Timberland 6-Inch', kind: 'shoes', price: 210, color: 0xb9803c, wears: { shoes: 0xb9803c } },
  { name: 'Carhartt Beanie, black', kind: 'head', price: 25, color: 0x17181b, wears: { hat: true, hair: 0x17181b } },
];

/** What the player owns and has on. */
export class Wardrobe {
  look: Look = { ...PLAYER_LOOK };
  private owned = new Set<Garment>();
  private on = new Map<Garment['kind'], Garment>();

  has(g: Garment): boolean {
    return this.owned.has(g);
  }

  wearing(g: Garment): boolean {
    return this.on.get(g.kind) === g;
  }

  /** Puts something on, and buys it first if need be. Returns what it cost, or null if there isn't enough money. */
  wear(g: Garment, cash: number): number | null {
    const cost = this.has(g) ? 0 : g.price;
    if (cost > cash) return null;
    this.owned.add(g);
    this.on.set(g.kind, g);
    this.look = Object.assign({ ...PLAYER_LOOK }, ...[...this.on.values()].map((o) => o.wears)) as Look;
    return cost;
  }
}
