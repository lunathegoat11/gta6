import { stats } from '../core/stats';
import { NAMES, type CarKind } from '../vehicle/ride';
import { HOSPITAL } from '../world/places';
import { PLACES, type Place } from './work';

interface At { x: number; z: number }
const far = (a: At, b: At) => Math.hypot(a.x - b.x, a.z - b.z);
const byRoad = (a: At, b: At) => Math.abs(a.x - b.x) + Math.abs(a.z - b.z);

/** Cars somebody overseas will pay for, and how much when they come without a scratch. */
export const LIST: readonly { kind: CarKind; pays: number }[] = [
  { kind: 'sedan', pays: 900 }, { kind: 'cab', pays: 1100 }, { kind: 'suv', pays: 1600 }, { kind: 'van', pays: 1300 }, { kind: 'police', pays: 3000 }, { kind: 'sport', pays: 4200 },
];

export interface Race { name: string; start: At & { heading: number }; gates: At[]; gold: number; silver: number; limit: number; pays: number }
/** Against the clock, through gates of light. */
export const RACES: readonly Race[] = [
  { name: 'Around the Block', start: { x: 78, z: 62, heading: Math.PI }, gates: [{ x: 78, z: 0 }, { x: 78, z: -66 }, { x: 40, z: -99 }, { x: -40, z: -99 }, { x: -78, z: -60 }, { x: -78, z: 10 }, { x: -78, z: 70 }, { x: -30, z: 99 }, { x: 40, z: 99 }, { x: 78, z: 70 }], gold: 44, silver: 54, limit: 75, pays: 600 },
  { name: 'Bridge and Back', start: { x: 96, z: 33, heading: Math.PI / 2 }, gates: [{ x: 180, z: 35 }, { x: 302, z: 35 }, { x: 420, z: 35 }, { x: 500, z: 35 }, { x: 548, z: 43 }, { x: 500, z: 31 }, { x: 396, z: 31 }, { x: 260, z: 31 }, { x: 150, z: 31 }, { x: 78, z: 33 }], gold: 58, silver: 70, limit: 95, pays: 1200 },
  { name: 'FDR Sprint', start: { x: 160, z: -99, heading: Math.PI / 2 }, gates: [{ x: 228, z: -99 }, { x: 238, z: -40 }, { x: 238, z: 40 }, { x: 236, z: 92 }, { x: 170, z: 99 }, { x: 90, z: 99 }, { x: 78, z: 50 }, { x: 78, z: -40 }, { x: 78, z: -90 }, { x: 150, z: -99 }], gold: 52, silver: 64, limit: 88, pays: 1800 },
];

/** Left all over the city by someone who never came back for them. */
export const PACKAGES: readonly (At & { y?: number })[] = [
  { x: 0, z: 1.6 }, { x: -66, z: 2 }, { x: 64, z: -2 }, { x: -45, z: -53 }, { x: -89, z: -24.6 }, { x: -150, z: 24.6 }, { x: -205, z: 60 }, { x: 88, z: 50 }, { x: 150, z: -41.5 }, { x: 224, z: -106 },
  { x: 266.4, z: -150 }, { x: 266.5, z: 60 }, { x: 315, z: 104 }, { x: 302, z: 28.3, y: 8.3 }, { x: 396, z: 37.8, y: 8.3 }, { x: 433, z: -120 }, { x: 434, z: 150 }, { x: 447, z: 46 }, { x: 536, z: -108 }, { x: 560, z: 176 },
];

/** What these jobs see of the city, and what they can do to it. */
export interface City {
  at(): At & { y: number };
  /** What the player drives, if anything. */
  driving(): CarKind | null;
  speed(): number;
  condition(): number;
  /** Police after the player, or the player down, asleep or under arrest. */
  trouble(): boolean;
  /** Someone hurt waits at a place; whether they still do; into the back; out again. */
  stand(place: Place): void;
  waiting(): boolean;
  board(): void;
  alight(place: At): void;
  dismiss(): void;
  /** Picks a car that runs from the law. False if there is none about. */
  flee(): boolean;
  /** Where it is, and whether it still goes; null once it has been stopped. */
  outlaw(): (At & { health: number }) | null;
  /** Lets it drive on like anybody else. */
  pardon(): void;
  pay(dollars: number): void;
  say(title: string, text: string, good?: boolean): void;
  /** A job or a level begins, or is over. */
  announce(title: string, under: string): void;
  result(ok: boolean, title: string, text: string, rows: { text: string; done?: boolean; value?: string }[]): void;
  honest(): void;
  sound(what: 'gate' | 'get' | 'start'): void;
}

export type Gig = 'paramedic' | 'vigilante' | 'race';
const STOP = 9;

/** The jobs that come with a vehicle, races, the list of cars and the hidden packages. */
export class Gigs {
  gig: Gig | null = null;
  level = 0;
  /** Seconds left. */
  left = 0;
  goal: At | null = null;
  /** The gate after the next one, for the eye. */
  then: At | null = null;
  race: Race | null = null;
  /** Packages found, and cars delivered, by their number. */
  found = new Set<number>();
  sold = new Set<CarKind>();
  /** Best time in each race, in seconds. */
  best: Record<string, number> = {};
  private gate = 0;
  private took = 0;
  private onBoard = false;
  private todo = 0;
  private earned = 0;
  private out = 0;
  private countdown = 0;
  /** Seconds to breathe between two levels. */
  private rest = 0;

  constructor(private city: City, private chance: () => number = Math.random) {}

  get objective(): string {
    if (!this.gig) return '';
    if (this.rest > 0) return 'Good work. Stand by';
    if (this.gig === 'race') return this.countdown > 0 ? 'Get ready' : 'Drive through the *y:gates*';
    if (this.gig === 'vigilante') return 'Stop the *r:getaway car*. Ram it until it stops';
    return this.onBoard ? 'Take them to the *y:hospital*' : `Pick up the *b:patient*. ${this.todo === 1 ? 'The last one' : `${this.todo} to go`}`;
  }

  get timer(): { label: string; value: number | string } | null {
    if (!this.gig) return null;
    if (this.gig === 'race') return this.countdown > 0 ? { label: this.race!.name, value: String(Math.ceil(this.countdown)) } : { label: `Gate ${this.gate + 1} of ${this.race!.gates.length}`, value: this.left };
    return { label: `Level ${this.level}`, value: this.left };
  }

  /** Held at the start line until the lights turn green. */
  get held(): boolean {
    return this.countdown > 0;
  }

  /** What pressing J would start in this car. */
  offer(): { gig: Gig; name: string } | null {
    const kind = this.city.driving();
    if (this.gig || !kind) return null;
    if (kind === 'ambulance') return { gig: 'paramedic', name: 'Start a paramedic shift' };
    if (kind === 'police') return { gig: 'vigilante', name: 'Hunt criminals' };
    return null;
  }

  /** The race whose start the player has driven up to. */
  raceHere(): Race | null {
    if (this.gig || !this.city.driving()) return null;
    return RACES.find((r) => far(r.start, this.city.at()) < 7) ?? null;
  }

  start(gig: Gig, race: Race | null = null): boolean {
    if (this.gig || this.city.trouble()) return false;
    this.gig = gig;
    this.level = this.earned = 0;
    this.out = this.rest = 0;
    this.race = race;
    if (gig === 'race') {
      this.gate = this.took = 0;
      this.countdown = 3;
      this.left = race!.limit;
      this.goal = race!.gates[0]!;
      this.then = race!.gates[1] ?? null;
      this.city.announce(race!.name, this.best[race!.name] ? `Best ${clock(this.best[race!.name]!)}. Gold ${clock(race!.gold)}` : `Gold under ${clock(race!.gold)}`);
    } else this.next();
    return this.gig !== null;
  }

  /** Over and done with. */
  end(why = ''): void {
    const { gig, city, earned, level } = this;
    if (!gig) return;
    city.dismiss();
    city.pardon();
    this.gig = this.goal = this.then = this.race = null;
    this.onBoard = false;
    this.countdown = 0;
    if (gig === 'race') return city.result(false, 'Race lost', why || 'You gave up', []);
    city.result(level > 1 || earned > 0, level > 1 || earned > 0 ? 'Shift over' : 'Shift failed', earned ? `$${earned.toLocaleString('en-US')}` : why, [{ text: 'Level reached', value: String(level) }, ...(why && earned ? [{ text: why }] : [])]);
  }

  private next(): void {
    this.level++;
    const { city, level, gig } = this;
    if (gig === 'vigilante') {
      if (!city.flee()) return this.end('The streets are quiet');
      this.left = Math.max(70, 125 - level * 6);
      city.announce(`Level ${level}`, 'A stolen car is on the run');
    } else {
      this.todo = Math.min(4, level);
      city.announce(`Level ${level}`, level === 1 ? 'One patient' : `${this.todo} patients`);
      this.left = 20;
      this.patient();
    }
    city.sound('start');
  }

  private patient(): void {
    const at = this.city.at();
    const fits = PLACES.filter((p) => byRoad(at, p) > 60 && byRoad(at, p) < 190 + this.level * 60 && far(p, HOSPITAL) > 40);
    const place = fits[Math.min(fits.length - 1, Math.floor(this.chance() * fits.length))] ?? PLACES[0]!;
    this.goal = place;
    this.onBoard = false;
    this.left += 14 + (byRoad(at, place) + byRoad(place, HOSPITAL)) / (9 + Math.min(4, this.level));
    this.city.stand(place);
  }

  private reward(dollars: number): void {
    this.earned += dollars;
    this.city.pay(dollars);
    this.city.honest();
  }

  tick(dt: number): void {
    const { city } = this;
    this.packages();
    if (!this.gig) return;
    const kind = city.driving();
    if (city.trouble()) return this.end('Trouble with the police');
    // One may step out for a moment.
    this.out = kind ? 0 : this.out + dt;
    if (this.out > (this.gig === 'vigilante' ? 25 : 9)) return this.end('You left the car');
    if (this.countdown > 0) {
      const before = Math.ceil(this.countdown);
      this.countdown -= dt;
      if (Math.ceil(this.countdown) !== before) city.sound(this.countdown <= 0 ? 'start' : 'gate');
      return;
    }
    if (this.rest > 0) {
      if ((this.rest -= dt) <= 0) this.next();
      return;
    }
    this.left -= dt;
    this.took += dt;
    if (this.left <= 0) return this.end('Out of time');
    if (this.gig === 'race') return this.drive();
    if (this.gig === 'vigilante') {
      const target = city.outlaw();
      this.goal = target;
      if (target) return;
      stats.criminals++;
      const pay = 250 + this.level * 150;
      this.reward(pay);
      city.say('Stopped', `$${pay} from the city`, true);
      this.rest = 4;
      return;
    }
    if (!kind || !this.goal) return;
    const near = city.speed() < 1 && far(city.at(), this.goal) < STOP;
    if (!this.onBoard) {
      if (!city.waiting()) return this.end('The patient is gone');
      if (!near) return;
      city.board();
      city.sound('get');
      this.onBoard = true;
      this.goal = { x: HOSPITAL.x, z: HOSPITAL.z - 2.5 };
      return;
    }
    if (!near) return;
    city.alight(HOSPITAL);
    stats.patients++;
    const pay = 120 + this.level * 60 + Math.round(this.left);
    this.reward(pay);
    city.say('Saved', `$${pay}`, true);
    if (--this.todo > 0) this.patient();
    else {
      this.goal = null;
      this.rest = 4;
    }
  }

  private drive(): void {
    const { city } = this;
    const race = this.race!;
    if (far(city.at(), this.goal!) > 9) return;
    city.sound('gate');
    this.gate++;
    const next = race.gates[this.gate];
    if (next) {
      this.goal = next;
      this.then = race.gates[this.gate + 1] ?? null;
      return;
    }
    const time = this.took;
    const medal = time <= race.gold ? 'Gold' : time <= race.silver ? 'Silver' : 'Bronze';
    const was = this.best[race.name];
    const first = was === undefined;
    const pay = Math.round(race.pays * { Gold: 1.5, Silver: 1, Bronze: 0.6 }[medal] * (first ? 1 : 0.5));
    this.best[race.name] = Math.min(was ?? Infinity, time);
    stats.races = Object.keys(this.best).length;
    this.gig = this.goal = this.then = this.race = null;
    city.pay(pay);
    city.result(true, `${medal} medal`, `$${pay.toLocaleString('en-US')}`, [{ text: race.name, value: clock(time) }, { text: first ? 'First time around' : time < was ? 'New best time' : 'Best time', value: first ? '' : clock(Math.min(was, time)) }, { text: `Gold under ${clock(race.gold)}`, done: time <= race.gold }]);
  }

  private packages(): void {
    const at = this.city.at();
    PACKAGES.forEach((p, i) => {
      if (this.found.has(i) || far(p, at) > 2.2 || Math.abs((p.y ?? 0) - at.y) > 3) return;
      this.found.add(i);
      const n = (stats.packages = this.found.size);
      this.city.sound('get');
      this.city.pay(n === PACKAGES.length ? 15000 : 250);
      this.city.say(`Package ${n} of ${PACKAGES.length}`, n === PACKAGES.length ? 'That was all of them. Dana sends $15,000' : n % 5 ? '$250 in it' : `$250 in it. ${PACKAGES.length - n} left`, true);
    });
  }

  /** What the garage pays for a car, or null if it is not on the list or has been delivered. */
  price(kind: CarKind, condition: number): number | null {
    const entry = LIST.find((l) => l.kind === kind);
    return entry && !this.sold.has(kind) ? Math.round((entry.pays * (0.35 + 0.65 * condition)) / 10) * 10 : null;
  }

  sell(kind: CarKind, condition: number): void {
    const pay = this.price(kind, condition);
    if (pay === null) return;
    this.sold.add(kind);
    stats.cars = this.sold.size;
    this.city.pay(pay);
    if (this.sold.size < LIST.length) return this.city.say('Off the list', `${NAMES[kind]}, $${pay.toLocaleString('en-US')}. ${LIST.length - this.sold.size} to go`, true);
    this.city.pay(10000);
    this.city.say('The list is done', 'All six are on a ship. $10,000 on top', true);
  }

  pack(): { found: number[]; sold: CarKind[]; best: Record<string, number> } {
    return { found: [...this.found], sold: [...this.sold], best: this.best };
  }

  unpack(kept: Partial<ReturnType<Gigs['pack']>> | undefined): void {
    for (const i of kept?.found ?? []) if (PACKAGES[i]) this.found.add(i);
    for (const k of kept?.sold ?? []) if (LIST.some((l) => l.kind === k)) this.sold.add(k);
    for (const r of RACES) {
      const t = Number(kept?.best?.[r.name]);
      if (Number.isFinite(t) && t > 0) this.best[r.name] = t;
    }
  }
}

export const clock = (s: number): string => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
