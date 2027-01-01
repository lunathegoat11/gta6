import { Vector3 } from 'three';
import { TICK } from '../core/physics';

export const MAX_STARS = 6;
/** They always know roughly where the player is. For each number of stars: seconds between two reports, and how far off those are, metres. */
const REPORTS = [Infinity, 8, 5, 2.5, 1, 0.25, 0.2];
const OFF_BY = [0, 22, 13, 6, 2, 0, 0];
const FORGET = 3.5; // seconds out of sight before they start to search instead of chase

export type Crime = 'theft' | 'assault' | 'ran over' | 'hit a patrol car' | 'hit an officer' | 'gunfire' | 'robbery' | 'shooting' | 'shot an officer' | 'other';
/** What each is worth at the least, and the most stars it can lead to. */
const LAW: Record<Crime, { least: number; most: number }> = {
  theft: { least: 1, most: 2 },
  assault: { least: 1, most: 2 },
  'ran over': { least: 1, most: 4 },
  'hit a patrol car': { least: 2, most: 4 },
  'hit an officer': { least: 3, most: 6 },
  robbery: { least: 2, most: 3 },
  gunfire: { least: 1, most: 2 },
  shooting: { least: 2, most: 4 },
  'shot an officer': { least: 3, most: 6 },
  other: { least: 1, most: MAX_STARS },
};

/** How badly the police want the player, and how much they know. */
export class Wanted {
  stars = 0;
  /** Seconds since any of them last saw the player. */
  unseen = 0;
  /** Where that was. */
  readonly last = new Vector3();
  private sinceReport = 0;
  private pointedOut = 0;
  private bearing = 0;
  /** 0 to 1: how close they are to giving up. */
  gone = 0;

  /** They lost the player and are looking. */
  get searching(): boolean {
    return this.stars > 0 && this.unseen > FORGET;
  }

  /** Radius of the area they search. The more stars, the better they know. */
  get area(): number {
    return 14 + OFF_BY[this.stars]! * 1.4;
  }

  report(crime: Crime, at: Vector3): void {
    const { least, most } = LAW[crime];
    this.stars = Math.max(this.stars, Math.min(most, Math.max(least, this.stars + 1)));
    this.spotted(at);
  }

  /** Someone on the street shows them where the player went. As long as that goes on they won't give up. */
  pointed(at: Vector3): void {
    this.pointedOut = 1;
    this.last.copy(at);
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
    this.sinceReport += TICK;
    if (this.sinceReport > REPORTS[this.stars]!) {
      this.sinceReport = 0;
      this.bearing += 2.4;
      const off = OFF_BY[this.stars]! * (0.5 + 0.5 * Math.abs(Math.sin(this.bearing * 1.7)));
      this.last.set(at.x + Math.sin(this.bearing) * off, at.y, at.z + Math.cos(this.bearing) * off);
    }
    this.pointedOut -= TICK;
    if (this.pointedOut > 0) return;
    this.gone += TICK / (12 + this.stars * 8);
    if (this.gone >= 1) this.clear();
  }
}
