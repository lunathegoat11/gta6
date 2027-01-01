import { inGarage } from '../world/places';
import { TICK } from '../core/physics';
import { START, Talk, type Memory, type Story } from './dialogue';
import { DROP, ERRAND, GARAGE, JOBS, MEET, SCRIPT, VINCENT, type Job, type Step, type Voice } from './story';

export { DROP, MEET } from './story';
export const DROP_REACH = 7;
const STOPPED = 5; // metres per second
const TOO_HOT = 3; // stars at which a delivery is off
const AGAIN = 25;
const SHOWN = 6; // seconds the result stays on screen

/** What a mission can see of the world and do to it. */
export interface Scene extends Omit<Story, 'memory' | 'alert'> {
  /** Somebody calls the police. */
  alert(stars: number): void;
  readonly x: number;
  readonly z: number;
  readonly inCar: boolean;
  readonly car: { x: number; z: number; speed: number; health: number; burning: boolean; kind: string };
  readonly stars: number;
  /** The player's own, 0 to 1. */
  readonly health: number;
  /** Knocked out for good, or under arrest. */
  readonly down: boolean;
  readonly busted: boolean;
  /** Close enough to someone to talk, and they are in a state to. */
  near(who: Voice): boolean;
  /** Vincent and his men take their places, or leave. */
  cast(on: boolean): void;
  /** They reach for their guns. */
  attack(): void;
  /** How many of them are still standing. */
  readonly enemies: number;
  /** The player gets out and the car is gone. */
  handOver(): void;
}

export interface Result { ok: boolean; title: string; text: string; name: string; rows?: { text: string; done?: boolean; value?: string }[] }

/** Dana's jobs, one after the other. What was said and done in one shows up in the next. */
export class Mission {
  memory: Memory = { ...START };
  phase: 'idle' | 'talk' | 'work' = 'idle';
  talk: Talk | null = null;
  /** Shown for a few seconds after a job. */
  result: Result | null = null;
  /** Goes up whenever something worth saving has happened. */
  changes = 0;
  /** Who could be talked to right now. */
  offer: Voice | null = null;
  /** Goes up every time a job begins. */
  started = 0;
  private job: Job | null = null;
  private step = -1;
  private left = 0;
  private held = 0;
  private quality = 1;
  private shown = 0;
  /** How this job is going, for the list at the end. */
  private took = 0;
  private noticed = 0;
  private unhurt = true;
  private worstCar = 1;
  /** Seconds left in which a failed job can be taken up again at once. */
  again = 0;
  /** The story as it was before this job, for when it has to be done again. */
  private before: Memory = { ...START };

  constructor(private scene: Scene) {}

  private get story(): Story {
    const { scene, memory } = this;
    return {
      memory,
      get cash() { return scene.cash; },
      set cash(v) { scene.cash = Math.max(0, v); },
      get armed() { return scene.armed; },
    };
  }

  get current(): Job {
    return JOBS[this.memory.job] ?? ERRAND;
  }

  private get doing(): Step | null {
    return this.phase === 'idle' ? null : (this.job?.steps[this.step] ?? null);
  }

  /** The line at the top of the screen. */
  get objective(): string {
    if (this.phase === 'talk') return '';
    const s = this.doing;
    if (!s) return 'Talk to *y:Dana* next to the club';
    if (s.kind === 'heat') {
      const stars = s.stars(this.story);
      return this.scene.stars < stars ? `Get *r:${stars} stars*` : s.text;
    }
    if (s.kind === 'kill') return `${s.text}: ${this.scene.enemies} left`;
    return 'text' in s ? s.text : '';
  }

  /** Seconds left, if somebody is counting. */
  get timer(): number | null {
    const s = this.doing;
    if (this.phase !== 'work' || !s) return null;
    if (s.kind === 'drive') return this.left;
    return s.kind === 'heat' && this.scene.stars >= s.stars(this.story) ? s.seconds - this.held : null;
  }

  /** Walks away from the job. */
  quit(): void {
    if (this.phase !== 'idle') this.fail('You walked away');
  }

  /** Where to go, for the radar. */
  get mark(): { x: number; z: number } | null {
    const s = this.doing;
    if (!s) return MEET;
    if (s.kind === 'drive') return DROP;
    if (s.kind === 'bring') return this.scene.inCar && this.scene.car.kind === s.car ? GARAGE : null;
    if (s.kind === 'talk') return { dana: MEET, clerk: null, vincent: VINCENT }[s.with];
    return null;
  }

  /** The kind of car that is wanted right now. */
  get wants(): string | null {
    const s = this.doing;
    return s?.kind === 'bring' && !(this.scene.inCar && this.scene.car.kind === s.car) ? s.car : null;
  }

  /** Vincent and his men are to be dealt with. */
  get fighting(): boolean {
    return this.doing?.kind === 'kill';
  }

  /** The player is to go to the clerk. */
  get atClerk(): boolean {
    const s = this.doing;
    return s?.kind === 'talk' && s.with === 'clerk';
  }

  /** Takes up a failed job again. The player has to be with Dana. */
  retry(): void {
    this.result = null;
    this.offer = 'dana';
    this.speak();
  }

  /** E was pressed. True if somebody starts to talk. */
  speak(): boolean {
    if (this.phase === 'talk' || !this.offer) return false;
    if (this.phase === 'idle') {
      this.job = this.current;
      this.before = { ...this.memory };
      this.step = -1;
      this.again = this.took = this.noticed = 0;
      this.unhurt = true;
      this.worstCar = 1;
      this.open(this.job.intro);
    } else this.open((this.doing as Extract<Step, { kind: 'talk' }>).node);
    this.result = null;
    return true;
  }

  /** The next line, or an answer by its number. */
  pick(index = 0): void {
    if (!this.talk || this.talk.go(index)) return;
    this.talk = null;
    if (this.step < 0) this.started++;
    this.phase = 'work';
    this.advance();
  }

  private open(node: string): void {
    this.talk = new Talk(SCRIPT, node, this.story);
    this.phase = 'talk';
    this.offer = null;
  }

  private advance(): void {
    this.step++;
    const s = this.job!.steps[this.step];
    if (!s) return this.succeed();
    this.held = 0;
    if (s.kind === 'drive') this.left = s.seconds;
    if (s.kind === 'hear') this.open(s.node);
    if (s.kind === 'talk' && s.with === 'vincent') this.scene.cast(true);
    if (s.kind === 'kill') {
      if (this.memory.vincent === 1) this.scene.attack();
      else this.advance(); // he took the bus
    }
  }

  private succeed(): void {
    const job = this.job!;
    const pay = Math.max(0, job.pay(this.story, this.quality));
    job.done?.(this.story);
    if (job === JOBS[1] && !this.memory.keptCar) this.scene.handOver();
    this.scene.cash += pay;
    if (this.memory.job < JOBS.length) this.memory.job++;
    const minutes = `${Math.floor(this.took / 60)}:${String(Math.floor(this.took % 60)).padStart(2, '0')}`;
    this.finish({
      ok: true, title: 'Mission passed', name: job.name, text: pay ? `$${pay.toLocaleString('en-US')}` : 'No money in it',
      rows: [
        { text: 'Time', value: minutes },
        ...(job.steps.some((s) => s.kind === 'heat') ? [] : [{ text: 'Never noticed by the police', done: this.noticed === 0 }]),
        { text: 'Not hurt', done: this.unhurt },
        ...(job.steps.some((s) => s.kind === 'bring' || s.kind === 'drive') ? [{ text: 'Car without a scratch', done: this.worstCar > 0.97 }] : []),
      ],
    });
    if (job === JOBS[4] && this.memory.ending === 3) this.scene.alert(4);
  }

  private fail(why: string): void {
    this.memory = { ...this.before };
    this.scene.cast(false);
    const { name } = this.job!;
    this.finish({ ok: false, title: 'Mission failed', name, text: why });
    this.again = AGAIN;
  }

  private finish(result: Result): void {
    this.phase = 'idle';
    this.job = this.talk = null;
    this.step = -1;
    this.quality = 1;
    this.result = result;
    this.shown = SHOWN;
    this.changes++;
  }

  /** Every physics tick. */
  tick(): void {
    const { scene } = this;
    if (this.result && (this.shown -= TICK) <= 0) this.result = null;
    this.offer = null;
    if (this.phase === 'idle') this.again = Math.max(0, this.again - TICK);
    if (this.phase === 'work') {
      this.took += TICK;
      this.noticed = Math.max(this.noticed, scene.stars);
      if (scene.health < 0.995) this.unhurt = false;
      if (scene.inCar) this.worstCar = Math.min(this.worstCar, scene.car.health);
    }
    if (this.phase === 'idle') {
      if (scene.stars === 0 && !scene.inCar && scene.near('dana')) this.offer = 'dana';
      return;
    }
    if (this.phase === 'talk') {
      // Whoever is shot in the middle of a sentence doesn't finish it.
      if (scene.down || scene.busted) this.fail(scene.busted ? 'You were arrested' : 'You died');
      return;
    }
    const s = this.doing;
    if (!s) return;
    if (scene.down) return this.fail('You died');
    if (scene.busted) return this.fail('You were arrested');
    const at = (to: { x: number; z: number }) => scene.inCar && scene.car.speed < STOPPED && (to === GARAGE ? inGarage(scene.car.x, scene.car.z) && scene.car.speed < 1.5 : Math.hypot(scene.car.x - to.x, scene.car.z - to.z) < DROP_REACH);
    if (s.kind === 'drive') {
      this.left -= TICK;
      if (scene.inCar && scene.car.burning) return this.fail('The car caught fire');
      if (scene.stars >= TOO_HOT) return this.fail('The police were all over you');
      if (this.left <= 0) return this.fail('You ran out of time');
      if (at(s.to)) this.advance();
    } else if (s.kind === 'bring') {
      if (!scene.inCar || scene.car.kind !== s.car || !at(s.to)) return;
      if (scene.stars > 0) return; // not with the police watching
      if (scene.car.health < s.health) return this.fail('That car is scrap');
      this.quality = scene.car.health;
      this.advance();
    } else if (s.kind === 'talk') {
      if (scene.stars === 0 && !scene.inCar && scene.near(s.with)) this.offer = s.with;
    } else if (s.kind === 'heat') {
      if (scene.stars >= s.stars(this.story)) this.held += TICK;
      if (this.held >= s.seconds) this.advance();
    } else if (s.kind === 'lose') {
      if (scene.stars === 0) this.advance();
    } else if (s.kind === 'kill' && scene.enemies === 0) this.advance();
  }

  /** What may be saved in the middle of a job: the story as it was before it. */
  get settled(): Memory {
    return this.before;
  }

  restore(memory: Partial<Memory>): void {
    this.memory = { ...START, ...memory };
    this.before = { ...this.memory };
  }
}
