import { Vector3 } from 'three';
import { TICK } from '../core/physics';

export const MAX_STARS = 5;
const FORGET = 3.5; // seconds out of sight before they start to search instead of chase

export type Crime = 'theft' | 'assault' | 'ran over' | 'hit a patrol car' | 'hit an officer' | 'gunfire' | 'shooting' | 'shot an officer' | 'other';
/** What each is worth at the least, and the most stars it can lead to. */
const LAW: Record<Crime, { least: number; most: number }> = {
  theft: { least: 1, most: 2 },
  assault: { least: 1, most: 2 },
  'ran over': { least: 1, most: 4 },
  'hit a patrol car': { least: 2, most: 4 },
  'hit an officer': { least: 3, most: 5 },
  gunfire: { least: 1, most: 2 },
  shooting: { least: 2, most: 4 },
  'shot an officer': { least: 3, most: 5 },
  other: { least: 1, most: MAX_STARS },
};

/** How badly the police want the player, and how much they know. */
export class Wanted {
  stars = 0;
  /** Seconds since any of them last saw the player. */
  unseen = 0;
  /** Where that was. */
  readonly last = new Vector3();
  /** 0 to 1: how close they are to giving up. */
  gone = 0;

  /** They lost the player and are looking. */
  get searching(): boolean {
    return this.stars > 0 && this.unseen > FORGET;
  }

  /** Radius of the area they search. */
  get area(): number {
    return 30 + this.stars * 9;
  }

  report(crime: Crime, at: Vector3): void {
    const { least, most } = LAW[crime];
    this.stars = Math.max(this.stars, Math.min(most, Math.max(least, this.stars + 1)));
    this.spotted(at);
  }

  spotted(at: Vector3): void {
    this.unseen = this.gone = 0;
    this.last.copy(at);
  }

  clear(): void {
    this.stars = this.unseen = this.gone = 0;
  }

  /** One physics tick in which nobody saw the player. */
  hide(at: Vector3): void {
    if (this.stars === 0) return;
    this.unseen += TICK;
    if (!this.searching) return;
    // Outside the area they look in, they lose interest twice as fast.
    const pace = at.distanceTo(this.last) > this.area ? 2 : 1;
    this.gone += (TICK * pace) / (10 + this.stars * 7);
    if (this.gone >= 1) this.clear();
  }
}
