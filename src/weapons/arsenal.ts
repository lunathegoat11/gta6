import { TICK } from '../core/physics';

export type Gun = 'pistol' | 'smg' | 'shotgun' | 'rifle';
export const GUNS: Gun[] = ['pistol', 'smg', 'shotgun', 'rifle'];

export interface Spec {
  /** All names sit here, so they are easy to swap. */
  name: string;
  price: number;
  /** One box of ammunition: what it costs and how many rounds are in it. */
  box: { price: number; rounds: number };
  /** Health one bullet costs someone. */
  harm: number;
  /** Seconds between shots, and whether holding the trigger keeps firing. */
  haste: number;
  auto: boolean;
  /** How far shots stray when aimed, radians, and how much each one adds for a moment. */
  stray: number;
  kick: number;
  pellets: number;
  magazine: number;
  reload: number;
  range: number;
  most: number;
}

export const SPECS: Record<Gun, Spec> = {
  pistol: { name: 'Glock 17', price: 600, box: { price: 40, rounds: 34 }, harm: 0.34, haste: 0.17, auto: false, stray: 0.006, kick: 0.012, pellets: 1, magazine: 17, reload: 1.3, range: 70, most: 170 },
  smg: { name: 'H&K MP5', price: 1900, box: { price: 90, rounds: 60 }, harm: 0.24, haste: 0.078, auto: true, stray: 0.011, kick: 0.007, pellets: 1, magazine: 30, reload: 1.8, range: 70, most: 300 },
  shotgun: { name: 'Remington 870', price: 1300, box: { price: 60, rounds: 12 }, harm: 0.2, haste: 0.82, auto: false, stray: 0.042, kick: 0.05, pellets: 8, magazine: 6, reload: 2.4, range: 32, most: 60 },
  rifle: { name: 'Colt M4', price: 3200, box: { price: 140, rounds: 60 }, harm: 0.42, haste: 0.095, auto: true, stray: 0.005, kick: 0.009, pellets: 1, magazine: 30, reload: 2.1, range: 120, most: 300 },
};

/** What the player carries: guns, ammunition and money. */
export class Arsenal {
  readonly owned: Gun[] = [];
  held: Gun | null = null;
  cash = 800;
  /** Seconds left of a reload; 0 when there is none. */
  reloading = 0;
  /** Extra spread from the last few shots, radians. */
  heat = 0;
  private loaded: Record<Gun, number> = { pistol: 0, smg: 0, shotgun: 0, rifle: 0 };
  private spare: Record<Gun, number> = { pistol: 0, smg: 0, shotgun: 0, rifle: 0 };
  private wait = 0;

  /** For the saved game. */
  pack(): Partial<Record<Gun, [number, number]>> {
    return Object.fromEntries(this.owned.map((g) => [g, [this.loaded[g], this.spare[g]]]));
  }

  unpack(cash: number, guns: Partial<Record<Gun, [number, number]>>): void {
    this.cash = Math.max(0, Math.round(cash));
    this.owned.length = 0;
    for (const g of GUNS) {
      const had = guns[g];
      if (!had) continue;
      this.owned.push(g);
      this.loaded[g] = Math.min(SPECS[g].magazine, Math.max(0, had[0] | 0));
      this.spare[g] = Math.min(SPECS[g].most, Math.max(0, had[1] | 0));
    }
  }

  get rounds(): { loaded: number; spare: number } | null {
    return this.held ? { loaded: this.loaded[this.held], spare: this.spare[this.held] } : null;
  }

  has(gun: Gun): boolean {
    return this.owned.includes(gun);
  }

  ammo(gun: Gun): number {
    return this.loaded[gun] + this.spare[gun];
  }

  /** Buys a gun with a full magazine and one more, or a box of ammunition if it is already owned. */
  buy(gun: Gun): 'gun' | 'ammo' | 'poor' | 'full' {
    const { price, box, magazine, most } = SPECS[gun];
    if (this.has(gun)) {
      if (this.ammo(gun) >= most) return 'full';
      if (this.cash < box.price) return 'poor';
      this.cash -= box.price;
      this.spare[gun] = Math.min(most - this.loaded[gun], this.spare[gun] + box.rounds);
      return 'ammo';
    }
    if (this.cash < price) return 'poor';
    this.cash -= price;
    this.owned.push(gun);
    this.owned.sort((a, b) => GUNS.indexOf(a) - GUNS.indexOf(b));
    this.loaded[gun] = this.spare[gun] = magazine;
    this.hold(gun);
    return 'gun';
  }

  hold(gun: Gun | null): void {
    if (gun && !this.has(gun)) return;
    if (gun !== this.held) this.reloading = this.heat = 0;
    this.wait = Math.max(this.wait, 0.25);
    this.held = gun;
  }

  reload(): boolean {
    const gun = this.held;
    if (!gun || this.reloading > 0 || this.loaded[gun] === SPECS[gun].magazine || this.spare[gun] === 0) return false;
    this.reloading = SPECS[gun].reload;
    return true;
  }

  tick(): void {
    this.wait = Math.max(0, this.wait - TICK);
    this.heat *= Math.exp(-5 * TICK);
    if (this.reloading <= 0 || !this.held) return;
    this.reloading = Math.max(0, this.reloading - TICK);
    if (this.reloading > 0) return;
    const gun = this.held;
    const more = Math.min(SPECS[gun].magazine - this.loaded[gun], this.spare[gun]);
    this.loaded[gun] += more;
    this.spare[gun] -= more;
  }

  /** Pulls the trigger. fresh is the first moment of a pull. True if a shot goes off; 'click' if it is empty. */
  fire(fresh: boolean): boolean | 'click' {
    const gun = this.held;
    if (!gun || this.wait > 0 || this.reloading > 0 || !(fresh || SPECS[gun].auto)) return false;
    if (this.loaded[gun] === 0) {
      if (!fresh) return false;
      this.reload();
      return 'click';
    }
    this.loaded[gun]--;
    this.wait = SPECS[gun].haste;
    this.heat = Math.min(0.07, this.heat + SPECS[gun].kick);
    return true;
  }

  /** What a trip to the hospital or the precinct costs. */
  fine(): number {
    const cost = Math.min(500, Math.round(this.cash * 0.1));
    this.cash -= cost;
    this.reloading = 0;
    return cost;
  }
}
