const SOAKS_IN = 0.09; // share of a glass that goes to the head each second
const WEARS_OFF = 1 / 75; // and how much of it leaves again
/** From here on the bartender says no. */
export const ENOUGH = 0.9;

const STAGES = [[0.04, 'Buzzed'], [0.25, 'Tipsy'], [0.5, 'Drunk'], [0.75, 'Hammered'], [0.93, 'About to pass out']] as const;

/** What alcohol does. It takes a while to arrive, which is how people have one too many. */
export class Drink {
  /** 0 sober, 1 on the floor. */
  level = 0;
  /** Drunk, but not felt yet. */
  private waiting = 0;
  private time = 0;
  private sinceTrip = 0;

  /** booze below zero is water. */
  have(booze: number): void {
    if (booze > 0) this.waiting += booze;
    else {
      this.waiting = Math.max(0, this.waiting + booze * 0.5);
      this.level = Math.max(0, this.level + booze * 0.5);
    }
  }

  /** What they have had, felt or not. */
  get had(): number {
    return this.level + this.waiting;
  }

  get name(): string {
    let name = '';
    for (const [from, called] of STAGES) if (this.level >= from) name = called;
    return name;
  }

  sober(): void {
    this.level = this.waiting = 0;
  }

  /** Each frame. 'trips' when they stumble, 'out' when it was too much. */
  update(dt: number, moving: boolean): 'trips' | 'out' | null {
    this.time += dt;
    const sip = Math.min(this.waiting, SOAKS_IN * dt);
    this.waiting -= sip;
    this.level = Math.max(0, this.level + sip - (sip > 0 ? 0 : WEARS_OFF * dt));
    if (this.level >= 1) {
      this.sober();
      return 'out';
    }
    this.sinceTrip += moving ? dt : 0;
    if (this.level < 0.55 || this.sinceTrip < 9 - this.level * 7) return null;
    this.sinceTrip = 0;
    return 'trips';
  }

  /** How far off course feet and steering go right now, -1 to 1. */
  get sway(): number {
    const t = this.time;
    return (Math.sin(t * 0.83) * 0.6 + Math.sin(t * 1.9 + 1.3) * 0.4) * this.level;
  }

  /** What the camera does: roll and turn in radians, and degrees of view. */
  get sea(): { roll: number; turn: number; wide: number } {
    const t = this.time;
    const k = this.level;
    return { roll: Math.sin(t * 0.9) * 0.1 * k, turn: Math.sin(t * 0.63 + 1) * 0.07 * k, wide: Math.sin(t * 0.71) * 10 * k };
  }
}
