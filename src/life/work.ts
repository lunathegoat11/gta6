import { stats } from '../core/stats';

/** Somewhere people wait, live or order food. All of them can be reached from the road. */
export interface Place { name: string; x: number; z: number; far?: boolean }

/** far ones are a ride away; nobody is sent there on foot. */
export const PLACES: readonly Place[] = [
  { name: 'E 12 St & 1 Av', x: 66.4, z: 26.9 },
  { name: 'Threadbare', x: 24, z: 26.9 },
  { name: 'Afterimage', x: -28, z: 26.9 },
  { name: 'E 12 St & 2 Av', x: -66, z: 26.4 },
  { name: 'E 13 St & 2 Av', x: -66, z: -26.8 },
  { name: 'Big Quiet Records', x: 15, z: -26.9 },
  { name: 'E 13 St & 1 Av', x: 65.4, z: -25 },
  { name: 'E 11 St & 1 Av', x: 87.6, z: 92.6 },
  { name: 'E 14 St & 1 Av', x: 87.6, z: -92.6 },
  { name: 'E 14 St & 2 Av', x: -87.6, z: -92.6 },
  { name: 'E 11 St & 2 Av', x: -87.6, z: 92.6 },
  { name: 'Pier 36', x: 296, z: 97, far: true },
  { name: 'the river walk', x: 263, z: 76, far: true },
  { name: 'Water St, Brooklyn', x: 536.6, z: -6, far: true },
  { name: 'Brooklyn, by the water', x: 443.4, z: 52, far: true },
  { name: 'Water St & the bridge', x: 536.6, z: 74, far: true },
];

/** What a job sees of the world, and the little it may do to it. */
export interface Street {
  at(): { x: number; z: number };
  /** Sitting in a taxi, in some other car, or on foot. */
  riding(): 'taxi' | 'car' | null;
  speed(): number;
  /** The worst knock the car took since the last look, metres per second. */
  knock(): number;
  /** Police after the player, or the player down or under arrest. */
  trouble(): boolean;
  /** Puts someone on the sidewalk. */
  stand(place: Place): void;
  /** Whether they are still there and in a mood to do business. */
  waiting(): boolean;
  board(): void;
  alight(place: Place): void;
  /** Whoever was waiting goes about their day. */
  dismiss(): void;
  pay(dollars: number): void;
  say(text: string): void;
  /** An honest day's work, for the player's name. */
  honest(): void;
}

export type Job = 'taxi' | 'courier';

const NEAR = 7; // metres from the curb a passenger will walk to a cab
const HAND = 2.4;
const DROPS = 3; // deliveries in one shift
const BONUS = 25;
/** What they call you, after how many jobs done, and how much better it pays. */
export const RANKS = [
  { name: 'New here', from: 0, pay: 1 },
  { name: 'Regular', from: 5, pay: 1.15 },
  { name: 'Trusted', from: 15, pay: 1.35 },
  { name: 'Best in the city', from: 35, pay: 1.6 },
] as const;

const far = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
/** Streets run north and east, so that is how far it really is. */
const byRoad = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.abs(a.x - b.x) + Math.abs(a.z - b.z);

/** Honest work: one shift at a time. */
export class Work {
  job: Job | null = null;
  /** Where to go next. */
  stop: Place | null = null;
  /** In the back of the cab right now. */
  aboard = false;
  /** Seconds left to deliver, and how happy the passenger is, 0 to 1. */
  left = 0;
  comfort = 1;
  earned = 0;
  done = 0;
  private from: Place | null = null;
  private drop = 0;
  private given = 0;
  private outFor = 0;

  constructor(private street: Street, private chance: () => number = Math.random) {}

  get rank(): (typeof RANKS)[number] {
    return [...RANKS].reverse().find((r) => this.done >= r.from)!;
  }

  get objective(): string {
    if (!this.job || !this.stop) return '';
    if (this.job === 'taxi') return this.aboard ? `Taxi: take them to ${this.stop.name}. Mood ${Math.round(this.comfort * 100)}%` : `Taxi: pick up at ${this.stop.name}`;
    return `Delivery ${this.drop} of ${DROPS}: ${this.stop.name}. ${Math.max(0, Math.ceil(this.left))} s`;
  }

  start(job: Job): boolean {
    if (this.job || this.street.trouble()) return false;
    this.job = job;
    this.earned = this.drop = 0;
    this.next();
    return true;
  }

  /** Ends the shift. why is said out loud. */
  end(why = ''): void {
    if (!this.job) return;
    const { earned } = this;
    this.street.dismiss();
    this.job = this.stop = this.from = null;
    this.aboard = false;
    this.street.say(`${why ? `${why} ` : ''}Shift over. You made $${earned}`);
  }

  private pick(near: { x: number; z: number }, least: number, most: number, ride: boolean): Place {
    const fits = PLACES.filter((p) => (ride || !p.far) && byRoad(near, p) >= least && byRoad(near, p) <= most);
    const from = fits.length ? fits : PLACES.filter((p) => ride || !p.far);
    return from[Math.min(from.length - 1, Math.floor(this.chance() * from.length))]!;
  }

  private next(): void {
    const at = this.street.at();
    this.outFor = 0;
    if (this.job === 'taxi') {
      this.aboard = false;
      // People hail cabs close by; where they want to go is another matter.
      this.stop = this.pick(at, 35, 260, true);
    } else {
      this.drop++;
      this.stop = this.pick(at, 45, 230, false);
      // Enough for someone who jogs and doesn't get lost.
      this.given = this.left = 14 + byRoad(at, this.stop) / 3.4;
    }
    this.from = null;
    this.street.stand(this.stop);
  }

  tick(dt: number): void {
    const { street, job, stop } = this;
    if (!job || !stop) return;
    if (street.trouble()) return this.end(this.aboard ? 'They got out and ran.' : 'Word gets around fast.');
    const at = street.at();
    const riding = street.riding();
    if (job === 'courier') {
      this.left -= dt;
      if (this.left <= 0) return this.end('Too late. The food is cold.');
      if (!street.waiting()) return this.end('The customer is gone.');
      if (riding || far(at, stop) > HAND) return;
      const quick = this.left / this.given;
      this.reward(12 + byRoad(at, { x: 1.5, z: 24 }) * 0.05, quick * 10, 'Delivered.');
      if (this.drop < DROPS) return this.next();
      this.earned += BONUS;
      street.pay(BONUS);
      return this.end(`All ${DROPS} delivered, $${BONUS} bonus.`);
    }

    // A driver may step out for a moment, but not for a walk.
    this.outFor = riding === 'taxi' ? 0 : this.outFor + dt;
    if (this.outFor > (this.aboard ? 6 : 25)) return this.end(this.aboard ? 'Your passenger left.' : 'You left the cab.');
    if (riding !== 'taxi') return;
    const stopped = street.speed() < 0.8;
    if (!this.aboard) {
      if (!street.waiting()) {
        street.say('That one changed their mind');
        return this.next();
      }
      if (!stopped || far(at, stop) > NEAR) return;
      street.board();
      this.aboard = true;
      this.comfort = 1;
      this.from = stop;
      this.stop = this.pick(stop, 110, 900, true);
      street.knock(); // whatever happened before they got in
      return street.say(`“${this.stop.name}, please.”`);
    }
    const knock = street.knock();
    if (knock > 1.2) this.comfort -= 0.06 + knock * 0.035;
    if (street.speed() > 27) this.comfort -= dt * 0.025; // over 60 mph
    if (this.comfort <= 0.1) return this.end('“Stop! Let me out of here!”');
    if (!stopped || far(at, stop) > NEAR + 1) return;
    const meter = 6 + byRoad(this.from!, stop) * 0.09;
    street.alight(stop);
    this.reward(meter, meter * 0.45 * Math.max(0, this.comfort * 2 - 1), this.comfort > 0.9 ? '“Smooth. Keep the change.”' : this.comfort > 0.5 ? '“Thanks.”' : '“I have had better rides.”');
    this.next();
  }

  private reward(base: number, tip: number, word: string): void {
    const fare = Math.round(base * this.rank.pay);
    const extra = Math.round(Math.max(0, tip));
    const before = this.rank;
    this.done++;
    if (this.job === 'taxi') stats.fares++;
    else stats.deliveries++;
    this.earned += fare + extra;
    this.street.pay(fare + extra);
    this.street.honest();
    this.street.say(`${word} $${fare}${extra ? ` + $${extra} tip` : ''}${this.rank === before ? '' : `. You are now: ${this.rank.name}`}`);
  }
}
