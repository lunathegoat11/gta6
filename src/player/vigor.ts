const TIRES = 26; // seconds of running on a full breath
const RECOVERS = 9; // seconds to get it back while walking
const FOCUS = 7; // seconds of slow motion
const CALMS = 75; // seconds until it is back by itself

/** How long someone can run, and how long they can hold on to a moment. */
export class Vigor {
  stamina = 1;
  focus = 1;
  /** Time is going slowly now. */
  focused = false;
  /** Out of breath: has to get some back before running again. */
  winded = false;

  toggle(): boolean {
    if (this.focused) this.focused = false;
    else if (this.focus > 0.12) this.focused = true;
    return this.focused;
  }

  /** dt is real time. running means really on the run. */
  tick(dt: number, running: boolean): void {
    this.stamina = Math.min(1, Math.max(0, this.stamina + (running ? -dt / TIRES : dt / RECOVERS)));
    if (this.stamina === 0) this.winded = true;
    else if (this.stamina > 0.25) this.winded = false;
    this.focus = Math.min(1, Math.max(0, this.focus + (this.focused ? -dt / FOCUS : dt / CALMS)));
    if (this.focus === 0) this.focused = false;
  }

  /** Something that took nerve: near misses, head shots, big jumps. */
  earn(amount: number): void {
    this.focus = Math.min(1, this.focus + amount);
  }

  rest(): void {
    this.stamina = this.focus = 1;
    this.focused = this.winded = false;
  }

  /** How fast the world goes. */
  get pace(): number {
    return this.focused ? 0.32 : 1;
  }
}
