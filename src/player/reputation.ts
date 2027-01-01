import { TICK } from '../core/physics';

/** What people think of the player, from the best to the worst, and how much it takes to get there. */
export const STANDINGS = [
  { name: 'Clean', from: 0 },
  { name: 'Troublemaker', from: 4 },
  { name: 'Criminal', from: 18 },
  { name: 'Dangerous', from: 45 },
  { name: 'Ruthless', from: 85 },
  { name: 'Irredeemable', from: 140 },
] as const;
export const IRREDEEMABLE = STANDINGS.length - 1;

/** What each deed weighs. */
const DEEDS = { theft: 3, assault: 2, robbery: 4, shooting: 4, killing: 11, 'killing an officer': 15 } as const;
export type Deed = keyof typeof DEEDS;
const FORGIVES = 0.09; // points a second, for those who keep quiet

/** Bad deeds add up, and are slowly forgotten. Except at the very end: from there nobody comes back. */
export class Reputation {
  guilt = 0;
  private quiet = 0;
  kills = 0;

  get level(): number {
    let at = 0;
    STANDINGS.forEach((s, i) => { if (this.guilt >= s.from) at = i; });
    return at;
  }

  get name(): string {
    return STANDINGS[this.level]!.name;
  }

  /** Honest work makes people forget a little faster. */
  worked(): void {
    if (this.level < IRREDEEMABLE) this.guilt = Math.max(0, this.guilt - 1.5);
  }

  /** Told of every deed as it happens. */
  told: (deed: Deed) => void = () => {};

  did(deed: Deed): void {
    this.told(deed);
    this.guilt += DEEDS[deed];
    this.quiet = 0;
    if (deed.startsWith('killing')) this.kills++;
  }

  tick(): void {
    this.quiet += TICK;
    if (this.quiet > 20 && this.level < IRREDEEMABLE) this.guilt = Math.max(0, this.guilt - FORGIVES * TICK);
  }

  reset(): void {
    this.guilt = this.quiet = this.kills = 0;
  }
}
