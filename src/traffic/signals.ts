import { TICK } from '../core/physics';
import { AVENUE_X, STREET_Z } from '../world/grid';

export type Light = 'red' | 'amber' | 'green';

const GREEN_AVENUE = 9;
const GREEN_STREET = 6.5;
const AMBER = 2;
const CLEAR = 1.8; // everyone on red, so the crossing empties before the others start
const CYCLE = GREEN_AVENUE + GREEN_STREET + 2 * (AMBER + CLEAR);

/** The lights at one crossing. */
export class Signal {
  private time: number;

  constructor(readonly x: number, readonly z: number, start: number) {
    this.time = start;
  }

  tick(): void {
    this.time = (this.time + TICK) % CYCLE;
  }

  /** What drivers on the avenue or on the side street see. */
  light(avenue: boolean): Light {
    const t = avenue ? this.time : (this.time + CYCLE - (GREEN_AVENUE + AMBER + CLEAR)) % CYCLE;
    const green = avenue ? GREEN_AVENUE : GREEN_STREET;
    return t < green ? 'green' : t < green + AMBER ? 'amber' : 'red';
  }
}

/** The four corners of our block. Along each avenue the second light turns green a little after the first. */
export function createSignals(): Signal[] {
  const wave = CYCLE - 4;
  return [
    new Signal(AVENUE_X, STREET_Z, 0), new Signal(AVENUE_X, -STREET_Z, wave),
    new Signal(-AVENUE_X, -STREET_Z, CYCLE / 2), new Signal(-AVENUE_X, STREET_Z, (CYCLE / 2 + wave) % CYCLE),
  ];
}
