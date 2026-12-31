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
  { name: 'Nike Tech Fleece', kind: 'top', price: 130, color: 0x202226, wears: { dyed: { top: 0x202226 } } },
  { name: 'Carhartt Detroit Jacket', kind: 'top', price: 190, color: 0x8a5a2b, wears: { dyed: { top: 0x8a5a2b } } },
  { name: 'The North Face Nuptse', kind: 'top', price: 330, color: 0xd9a514, wears: { dyed: { top: 0xd9a514 } } },
  { name: 'Supreme Box Logo Hoodie', kind: 'top', price: 450, color: 0xb3161c, wears: { dyed: { top: 0xb3161c } } },
  { name: "Levi's 501", kind: 'pants', price: 90, color: 0x3a5578, wears: { dyed: { pants: 0x3a5578 } } },
  { name: 'Adidas Track Pants', kind: 'pants', price: 75, color: 0x121316, wears: { dyed: { pants: 0x121316 } } },
  { name: 'Dickies 874', kind: 'pants', price: 45, color: 0x9a8560, wears: { dyed: { pants: 0x9a8560 } } },
  { name: 'Nike Air Force 1', kind: 'shoes', price: 115, color: 0xf0eee9, wears: { dyed: { shoes: 0xf0eee9 } } },
  { name: 'Air Jordan 1', kind: 'shoes', price: 190, color: 0xb01c22, wears: { dyed: { shoes: 0xb01c22 } } },
  { name: 'Timberland 6-Inch', kind: 'shoes', price: 210, color: 0xb9803c, wears: { dyed: { shoes: 0xb9803c } } },
  { name: 'Carhartt Beanie, black', kind: 'head', price: 25, color: 0x17181b, wears: { hat: true } },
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

  /** Names, for the saved game. */
  pack(): { owned: string[]; worn: string[] } {
    return { owned: [...this.owned].map((g) => g.name), worn: [...this.on.values()].map((g) => g.name) };
  }

  unpack(owned: string[], worn: string[]): void {
    for (const g of GARMENTS) if (owned.includes(g.name)) this.owned.add(g);
    for (const g of GARMENTS) if (this.owned.has(g) && worn.includes(g.name)) this.wear(g, 0);
  }

  /** Puts something on, and buys it first if need be. Returns what it cost, or null if there isn't enough money. */
  wear(g: Garment, cash: number): number | null {
    const cost = this.has(g) ? 0 : g.price;
    if (cost > cash) return null;
    this.owned.add(g);
    this.on.set(g.kind, g);
    const worn = [...this.on.values()].map((o) => o.wears);
    this.look = { ...PLAYER_LOOK, hat: worn.some((w) => w.hat), dyed: Object.assign({}, ...worn.map((w) => w.dyed)) as Look['dyed'] };
    return cost;
  }
}
