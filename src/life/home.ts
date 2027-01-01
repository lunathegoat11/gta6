export const RENT = { move: 600, day: 75 };
/** In front of the door of the Houston Arms. */
export const DOOR = { x: -25.4, z: -24.6 };
const DEBT_DAYS = 3;

const FOOD_LASTS = 22 * 60; // seconds of play from full to empty
const ENERGY_LASTS = 32 * 60;

export interface Life { day: number; food: number; energy: number; home: boolean; owed: number; settled: boolean; jobs: number }

/** The ordinary side of things: somewhere to sleep, something to eat. Only asked of those who chose it. */
export class Living {
  day = 1;
  food = 1;
  energy = 1;
  home = false;
  /** Rent not paid yet. */
  owed = 0;
  /** Has taken a job or a flat. Until then nobody gets hungry. */
  settled = false;

  /** Time passes. Returns something worth telling the player. */
  tick(dt: number, running: boolean): string {
    if (!this.settled) return '';
    const [food, energy] = [this.food, this.energy];
    this.food = Math.max(0, food - dt / FOOD_LASTS);
    this.energy = Math.max(0, energy - (dt / ENERGY_LASTS) * (running ? 2 : 1));
    const fell = (was: number, is: number, mark: number) => was > mark && is <= mark;
    if (fell(food, this.food, 0.2)) return 'You are getting hungry';
    if (fell(food, this.food, 0)) return 'You are starving. Wounds no longer heal';
    if (fell(energy, this.energy, 0.2)) return this.home ? 'You are tired. Go home and sleep' : 'You are tired. You need somewhere to sleep';
    if (fell(energy, this.energy, 0)) return 'Too tired to run';
    return '';
  }

  get heals(): boolean {
    return !this.settled || this.food > 0;
  }

  get runs(): boolean {
    return !this.settled || this.energy > 0;
  }

  eat(amount: number): void {
    this.food = Math.min(1, this.food + amount);
  }

  /** Signs the lease. */
  move(): void {
    this.home = this.settled = true;
    this.owed = 0;
  }

  /** A night's sleep. Takes the rent from cash and returns what is left of it, and what the morning brings. */
  sleep(cash: number): { cash: number; news: string } {
    this.day++;
    this.energy = 1;
    this.food = Math.max(0.15, this.food - 0.25);
    this.owed += RENT.day;
    const paid = Math.min(cash, this.owed);
    this.owed -= paid;
    if (this.owed > RENT.day * DEBT_DAYS) {
      this.home = false;
      this.owed = 0;
      return { cash: cash - paid, news: `Day ${this.day}. You are behind on the rent. The landlord changed the locks` };
    }
    return { cash: cash - paid, news: `Day ${this.day}. ${this.owed ? `You still owe $${this.owed} rent` : `Rent paid, $${paid}`}` };
  }

  pack(jobs: number): Life {
    const { day, food, energy, home, owed, settled } = this;
    return { day, food, energy, home, owed, settled, jobs };
  }

  unpack(l: Partial<Life> | undefined): void {
    if (!l) return;
    const share = (v: unknown) => Math.min(1, Math.max(0, typeof v === 'number' && Number.isFinite(v) ? v : 1));
    this.day = Math.max(1, Math.floor(Number(l.day) || 1));
    [this.food, this.energy] = [share(l.food), share(l.energy)];
    this.home = l.home === true;
    this.settled = l.settled === true;
    this.owed = Math.max(0, Number(l.owed) || 0);
  }
}
