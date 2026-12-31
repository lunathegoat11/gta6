import { TICK } from '../core/physics';

/** Where the mission happens, in metres. Both spots are on the sidewalk, away from the crowd's walking line. */
export const MEET = { x: -40, z: 24 };
export const DROP = { x: 52, z: -23 };
export const MEET_REACH = 3.2;
export const DROP_REACH = 7;
export const TIME_LIMIT = 90;
const STOPPED = 5;

export interface Dialogue {
  lines: string[];
  choices: string[];
}

/** What the mission needs to know about the world each tick. */
export interface Sight {
  playerX: number;
  playerZ: number;
  inCar: boolean;
  carX: number;
  carZ: number;
  carSpeed: number;
  carBurning: boolean;
  stars: number;
  /** Dana is there and in a state to talk. Taken as true if not given. */
  contact?: boolean;
}

export type Phase = 'meet' | 'talk' | 'drive' | 'won' | 'failed';

/**
 * One errand, from a contact on the sidewalk to a drop in the car.
 * The contact gives two lines and two choices; the drive has a clock, a stars limit and a fire limit.
 */
export class Mission {
  phase: Phase = 'meet';
  /** True while the player stands at the contact, so E can start the talk. */
  wait = false;
  /** Seconds left in the drive. */
  left = TIME_LIMIT;
  /** Which choice the player made at the contact. 0 is the quick one, 1 the careful one. */
  choice = -1;
  /** Why it failed, for the screen. */
  reason = '';

  reset(): void {
    this.phase = 'meet';
    this.left = TIME_LIMIT;
    this.choice = -1;
    this.reason = '';
  }

  /** The text box to show now, or null. */
  get dialogue(): Dialogue | null {
    if (this.phase === 'talk') {
      return {
        lines: ['Dana: You are late. The package goes to the pier. Drive it there in ninety seconds, and do not let the cops follow you.'],
        choices: ['Fine. I am going.', 'What is in the package?'],
      };
    }
    if (this.phase === 'won') return { lines: ['Dana: Clean. Good. Come back for the next one.'], choices: ['Enter  Play again'] };
    if (this.phase === 'failed') return { lines: [`Dana: ${this.reason}. Try again.`], choices: ['Enter  Try again'] };
    return null;
  }

  /** Picks a dialogue choice (0 or 1). */
  pick(index: number): void {
    if (this.phase !== 'talk') return;
    this.choice = index;
    this.phase = 'drive';
    this.left = TIME_LIMIT;
  }

  /** Called every physics tick with the world as it is. */
  tick(sight: Sight): void {
    if (this.phase === 'meet') {
      this.wait = sight.contact !== false && Math.hypot(sight.playerX - MEET.x, sight.playerZ - MEET.z) < MEET_REACH;
      return;
    }
    if (this.phase !== 'drive') return;
    this.left -= TICK;
    if (sight.carBurning) return this.fail('The car caught fire');
    if (sight.stars >= 3) return this.fail('The cops had you at three stars');
    if (this.left <= 0) return this.fail('You ran out of time');
    const near = Math.hypot(sight.carX - DROP.x, sight.carZ - DROP.z) < DROP_REACH;
    if (sight.inCar && near && sight.carSpeed < STOPPED) this.phase = 'won';
  }

  /** E at the contact starts the talk. */
  talk(): boolean {
    if (this.phase !== 'meet' || !this.wait) return false;
    this.phase = 'talk';
    return true;
  }

  /** Enter after a win or a fail starts over. */
  again(): void {
    if (this.phase === 'won' || this.phase === 'failed') this.reset();
  }

  private fail(reason: string): void {
    this.phase = 'failed';
    this.reason = reason;
  }

  /** Text for the objective line, or '' when there is none. */
  get objective(): string {
    if (this.phase === 'meet') return 'Find Dana next to the club';
    if (this.phase === 'drive') return `Drop the package at the pier: ${Math.ceil(this.left)} s`;
    return '';
  }
}
