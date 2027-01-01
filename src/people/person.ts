import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import { TICK, groups } from '../core/physics';
import type { Walker, Walkers } from '../nav/walkers';
import { Player, RUN_SPEED, WALK_SPEED, type Command, type Stance } from '../player/player';

import { SOLID, THIN, PLAYER, TRAFFIC, VEHICLE } from '../world/solids';

/**
 * walk: going about their day. look: stopped to stare at something. flee: running from it.
 * yield: hands up, a gun is on them. fight: going after whoever hit them. fall: off their feet, until they have got up again.
 */
export type State = 'walk' | 'look' | 'flee' | 'fight' | 'fall' | 'yield';

/** Something people nearby notice. */
export interface Alarm {
  kind: 'gunshot' | 'blast' | 'crash' | 'brawl';
  at: Vector3;
}

/** How far away each of them scares people off, and how far away it still turns heads. */
const ALARMS: Record<Alarm['kind'], { scares: number; draws: number }> = {
  gunshot: { scares: 38, draws: 60 },
  blast: { scares: 32, draws: 70 },
  crash: { scares: 7, draws: 24 },
  brawl: { scares: 0, draws: 13 },
};

/** A car as someone on foot sees it. */
export interface Hazard { position: Vector3; velocity: Vector3; halfWidth: number; halfLength: number }

/** What people know about the street around them. */
export interface Street {
  world: RAPIER.World;
  cars: readonly Hazard[];
  player: Player;
  /** False while the player sits in a car. */
  onFoot: boolean;
}

const THINK_EVERY = 8; // ticks between looking for the best way to run
const DIRECTIONS = 12;
const FEELER = 4.5; // metres looked ahead for obstacles
const SPEEDING = 13; // metres per second from which a car is more than traffic
const DANGER = 1.5; // seconds before a car arrives that people start to move
const ARM = 1.0; // metres a fighter wants to be from the other
const PATIENCE = 3; // bumps before someone has had enough
const FAR_AWAY = new Vector3(0, 0.2, 0);
const SEES = groups(PLAYER, SOLID | THIN | VEHICLE | TRAFFIC);

/** Someone on the street. The body moves and falls exactly like the player's; this decides what it does. */
export class Person {
  active = false;
  /** Picks clothes, looks and temper; drivers keep the number they had in the car. */
  face = 0;
  readonly body: Player;
  readonly command: Command = { x: 0, z: 0, run: false };
  state: State = 'walk';
  /** Seconds in this state. */
  time = 0;
  /** Seconds since they appeared. */
  age = 0;
  /** How close trouble has to come before they mind, compared with anyone else. */
  wary = 1;
  /** Doesn't run from anything. */
  brave = false;
  /** Has handed over what they had. */
  robbed = false;
  /** What they do when nothing is going on, if not standing or walking. */
  pastime: Stance = 'easy';
  /** What they stare at or run from. */
  readonly fear = new Vector3();
  /** Who they are fighting. */
  foe: Player | null = null;
  /** Seconds until they are over it. */
  private left = 0;
  private bumps = 0;
  private sinceBump = 10;
  private sincePunch = 0;
  /** What to do once back on their feet. */
  private after: State = 'flee';
  private dodge = 0;
  private ticks = 0;
  private way = new Vector3();
  private safe = new Vector3();

  /** Their place in the crowd, which knows the way. */
  readonly nav: Walker;
  /** Trouble has moved: look for another way to run. */
  private alarmed = true;
  private sinceLook = 0;

  constructor(private world: RAPIER.World, walkers: Walkers) {
    this.body = new Player(world, FAR_AWAY);
    this.body.hide();
    this.nav = walkers.add(this.body);
  }

  /** From 0, runs from a harsh word, to 1, hits back at anyone. */
  get nerve(): number {
    return ((this.face * 37) % 100) / 100;
  }

  appear(face: number, feet: Vector3): void {
    this.active = true;
    this.face = face;
    this.age = this.bumps = this.dodge = 0;
    this.sinceBump = 10;
    this.foe = null;
    this.robbed = false;
    this.body.yielding = 0;
    this.body.health = 1;
    this.body.wounds.length = 0;
    this.body.placeAt(feet);
    this.nav.enter();
    this.become('walk', 0);
  }

  vanish(): void {
    this.active = false;
    this.nav.leave();
    this.foe = null;
    this.body.placeAt(FAR_AWAY);
    this.body.hide();
  }

  private become(state: State, left: number): void {
    if (this.state !== state) {
      this.time = 0;
      this.nav.halt();
    }
    this.state = state;
    this.left = left;
    if (state !== 'fight') this.foe = null;
    this.body.stance = state === 'fight' ? 'guard' : state === 'look' ? 'look' : state === 'walk' ? this.pastime : 'easy';
  }

  flee(from: Vector3, seconds: number): void {
    if (this.brave) return;
    this.alarmed = true;
    if (this.state === 'fall') {
      this.after = 'flee';
      this.fear.copy(from);
      return;
    }
    this.fear.copy(from);
    if (this.state !== 'flee' && seconds > 4) this.body.screaming = 0.8 + (1 - this.nerve) * 2.4;
    this.become('flee', seconds);
  }

  private stare(at: Vector3, seconds: number): void {
    this.fear.copy(at);
    this.become('look', seconds);
  }

  /** Turns to someone for a while. */
  listen(at: Vector3, seconds: number): void {
    if (this.active && this.body.posture === 'up' && (this.state === 'walk' || this.state === 'look')) this.stare(at, seconds);
  }

  private fight(foe: Player): void {
    this.become('fight', 14);
    this.foe = foe;
    this.sincePunch = 0.4;
  }

  /** Someone points a gun at them from close by. */
  threatened(by: Player): void {
    if (this.brave || this.body.posture !== 'up' || this.state === 'fight') return;
    this.fear.copy(by.feet);
    if (this.state !== 'yield') this.body.speaking = 2.5;
    this.become('yield', 0.5);
  }

  /** Lets it go. */
  calm(): void {
    if (this.state === 'fight') this.become('walk', 0);
  }

  /** Goes after someone who started trouble. */
  defend(against: Player): void {
    if (this.active && this.body.posture === 'up' && this.state !== 'fight') this.fight(against);
  }

  /** Something loud or violent happened. */
  notice({ kind, at }: Alarm): void {
    if (!this.active || this.brave || this.state === 'fall' || this.state === 'fight') return;
    const far = at.distanceTo(this.body.feet);
    const { scares, draws } = ALARMS[kind];
    if (far < scares * this.wary) this.flee(at, 7 + this.nerve * 4);
    else if (far < draws * this.wary && this.state !== 'flee') {
      // The timid don't stay to watch a fight.
      if (kind === 'brawl' && this.nerve < 0.35) this.flee(at, 4);
      else this.stare(at, 2.5 + this.nerve * 3);
    }
  }

  /** Knows a wanted face from the news. True if they show the police where it is. */
  recognise(at: Vector3, stars: number): boolean {
    if (!this.active || this.brave || this.body.posture !== 'up' || this.state === 'fight' || this.state === 'fall') return false;
    if (this.state === 'walk') {
      if (stars >= 3 || this.nerve < 0.3) this.flee(at, 5);
      else this.stare(at, 2.6);
    }
    return true;
  }

  /** Someone walked into them. speed is how fast the two came together. */
  bumped(by: Player, speed: number): void {
    if (this.sinceBump < 0.7 || this.body.posture !== 'up') return;
    this.sinceBump = 0;
    const push = this.way.copy(this.body.feet).sub(by.feet).setY(0).normalize();
    if (speed > 5) {
      // Shoulder first at a full run: down they go.
      this.after = this.nerve > 0.6 ? 'fight' : 'flee';
      this.goDown(push.multiplyScalar(3.4).setY(1.6), 0.04, by);
      return;
    }
    this.body.stagger(push.multiplyScalar(1 + speed * 0.5), 0);
    if (this.state === 'fight' || this.state === 'flee') return;
    this.bumps++;
    this.body.speaking = 1.6; // watch it
    if (this.bumps < PATIENCE) this.stare(by.feet, 1.8);
    else if (this.nerve > 0.5) this.fight(by);
    else this.flee(by.feet, 5);
  }

  /** A fist lands. */
  punched(by: Player, harm: number): void {
    if (this.body.posture !== 'up') return;
    const push = this.way.copy(this.body.feet).sub(by.feet).setY(0).normalize();
    this.after = this.nerve > 0.45 && this.body.health - harm > 0.35 ? 'fight' : 'flee';
    if (this.body.health - harm < 0.5) return this.goDown(push.multiplyScalar(2.6).setY(1.8), harm, by);
    this.body.stagger(push.multiplyScalar(1.8), harm);
    if (this.after === 'fight') this.fight(by);
    else this.flee(by.feet, 9);
  }

  /** Hit by a bullet flying along way. */
  shot(way: Vector3, harm: number, by: Player): void {
    if (this.body.posture === 'out') return;
    if (this.body.health <= harm) {
      this.body.knockDown(this.way.set(way.x * 2.4, 1.3, way.z * 2.4), 1);
      this.become('fall', 0);
    } else {
      if (this.body.posture === 'up') this.body.stagger(this.way.set(way.x, 0, way.z).multiplyScalar(1.4), harm);
      else this.body.hurt(harm);
      this.flee(by.feet, 12);
    }
    this.after = 'flee';
    this.fear.copy(by.feet);
  }

  /** Hit by a car or thrown by a blast. Call after the body has been knocked over. */
  toppled(from: Vector3): void {
    this.after = 'flee';
    this.fear.copy(from);
    this.become('fall', 0);
  }

  private goDown(push: Vector3, harm: number, by: Player): void {
    this.fear.copy(by.feet);
    this.body.knockDown(push, harm);
    this.become('fall', 0);
    this.foe = by; // remembered for when they are up again
  }

  /** Goes to a place on foot, around whatever and whoever is in the way. speed is in metres per second. */
  walkTo(x: number, z: number, speed: number, hurry = false): void {
    const { feet } = this.body;
    this.nav.to(x, feet.y, z, speed, hurry);
    this.follow(x - feet.x, z - feet.z);
  }

  /** Moves the way the crowd says. Where it has no answer, for example on top of something, whatever way is clear will do. */
  private follow(x: number, z: number): void {
    const { command, nav, body: { feet } } = this;
    const lost = nav.agent === null || nav.stuck > 0.7;
    if (lost && nav.stuck > 2) nav.stuck = 0; // and then another try
    const v = nav.velocity;
    command.run = nav.speed > WALK_SPEED;
    const most = command.run ? RUN_SPEED : WALK_SPEED;
    if (!lost) {
      command.x = v.x / most;
      command.z = v.z / most;
      return;
    }
    if (this.ticks % THINK_EVERY === 0) clearest(this.world, feet, x, z, this.way);
    command.x = this.way.x;
    command.z = this.way.z;
  }

  /** One physics tick: decide, then move. stroll fills in the command for someone with nothing on their mind. */
  live(street: Street, stroll: (p: Person) => void): void {
    const { body, command } = this;
    this.ticks++;
    this.time += TICK;
    this.age += TICK;
    this.sinceBump += TICK;
    if (this.sinceBump > 12) this.bumps = 0;
    if (body.posture !== 'up') this.nav.halt();
    if (body.posture === 'out') {
      // Out cold until the street is tidied up.
      body.previous.copy(body.feet);
      body.previousRotation.copy(body.rotation);
      return;
    }
    if (body.posture !== 'up') {
      if (this.state !== 'fall') this.toppled(this.fear);
      body.tick(command);
      return;
    }
    if (this.state === 'fall') {
      const foe = this.foe;
      if (this.after === 'fight' && foe) this.fight(foe);
      else this.become(this.brave ? 'walk' : 'flee', 8);
    }
    body.yielding += ((this.state === 'yield' ? 1 : 0) - body.yielding) * 0.14;
    command.x = command.z = 0;
    command.run = false;
    if (this.state === 'yield') {
      this.left -= TICK;
      body.turnTo(Math.atan2(this.fear.x - body.feet.x, this.fear.z - body.feet.z));
      if (this.left <= 0) this.flee(this.fear, 10);
      body.tick(command);
      return;
    }
    if (this.state !== 'fight' && this.watchTraffic(street.cars)) {
      body.tick(command);
      return;
    }
    this.left -= TICK;
    if (this.state === 'walk') stroll(this);
    else if (this.state === 'look') {
      body.turnTo(Math.atan2(this.fear.x - body.feet.x, this.fear.z - body.feet.z));
      if (this.left <= 0) this.become('walk', 0);
    } else if (this.state === 'flee') this.run();
    else if (this.state === 'fight') this.brawl(street);
    body.tick(command);
  }

  /** Steps or runs out of the way of a car that is about to hit them. */
  private watchTraffic(cars: readonly Hazard[]): boolean {
    const { feet } = this.body;
    this.dodge -= TICK;
    for (const car of cars) {
      const { x: vx, z: vz } = car.velocity;
      const speed = Math.hypot(vx, vz);
      if (speed < 3) continue;
      const x = feet.x - car.position.x;
      const z = feet.z - car.position.z;
      const ahead = (x * vx + z * vz) / speed;
      const speeding = speed > SPEEDING;
      if (ahead < 0 || ahead > car.halfLength + speed * (speeding ? DANGER * 1.5 : DANGER)) continue;
      const aside = (x * vz - z * vx) / speed; // how far they stand to the left of its path
      if (Math.abs(aside) > car.halfWidth + (speeding ? 1.9 : 1.1)) continue;
      const side = aside >= 0 ? 1 : -1;
      this.way.set((side * vz) / speed, 0, (-side * vx) / speed);
      this.dodge = 0.45;
      this.fear.copy(car.position);
      this.alarmed = true;
      if (this.state !== 'flee') this.become('flee', speeding ? 5 : 2.2);
      break;
    }
    if (this.dodge <= 0) return false;
    this.nav.push(this.way.x, this.way.z, RUN_SPEED);
    // The first step is their own: there is no time to ask.
    const v = this.nav.velocity;
    const led = v.x * this.way.x + v.z * this.way.z > RUN_SPEED * 0.3;
    this.command.x = led ? v.x / RUN_SPEED : this.way.x;
    this.command.z = led ? v.z / RUN_SPEED : this.way.z;
    this.command.run = true;
    return true;
  }

  /** Runs to somewhere safe, by a way that doesn't lead past what frightened them. */
  private run(): void {
    const { nav, body: { feet } } = this;
    this.sinceLook += TICK;
    const left = nav.left;
    if (this.alarmed || (this.sinceLook > 1.4 && (left === null || left < 2.5 || nav.stuck > 0.5))) {
      this.alarmed = false;
      this.sinceLook = 0;
      const goal = nav.refuge(this.fear);
      if (goal) this.safe.copy(goal);
      else this.safe.copy(feet).multiplyScalar(2).sub(this.fear); // anywhere but here
    }
    this.walkTo(this.safe.x, this.safe.z, RUN_SPEED, true);
    if (this.left <= 0) this.stare(this.fear, 1.5); // a look back before walking on
  }

  private brawl(street: Street): void {
    const { body, command, foe } = this;
    if (!foe || this.left <= 0) return this.become('walk', 0);
    if (body.health < 0.4 || (foe === street.player && !street.onFoot)) return this.flee(foe.feet, 8);
    const x = foe.feet.x - body.feet.x;
    const z = foe.feet.z - body.feet.z;
    const far = Math.hypot(x, z);
    if (far > 16) return this.become('walk', 0);
    body.turnTo(Math.atan2(x, z));
    if (foe.posture !== 'up') {
      // Nobody here kicks someone who is down.
      if (far < 2) [command.x, command.z] = [-x / far, -z / far];
      if (foe.posture === 'out') this.flee(foe.feet, 5);
      return;
    }
    if (far > ARM) {
      const push = far > 3 ? 1 : 0.75;
      command.x = (x / far) * push;
      command.z = (z / far) * push;
      command.run = far > 3;
    }
    this.sincePunch += TICK;
    if (far < ARM + 0.3 && this.sincePunch > 1.5 - this.nerve * 0.6 && body.punch()) this.sincePunch = 0;
  }
}

/** Turns way toward (x, z) as far as walls, poles and cars allow. */
export function clearest(world: RAPIER.World, feet: Vector3, x: number, z: number, way: Vector3): Vector3 {
  const far = Math.hypot(x, z) || 1;
  const [bx, bz] = [way.x, way.z];
  let best = -Infinity;
  for (let i = 0; i < DIRECTIONS; i++) {
    const angle = Math.atan2(x, z) + (i / DIRECTIONS) * Math.PI * 2;
    const dx = Math.sin(angle);
    const dz = Math.cos(angle);
    const hit = world.castRay(
      new RAPIER.Ray({ x: feet.x, y: feet.y + 0.5, z: feet.z }, { x: dx, y: 0, z: dz }), FEELER, true, undefined, SEES,
    );
    const room = hit ? hit.timeOfImpact / FEELER : 1;
    // Holding a course is worth something, or they would dither between two equal ways.
    const score = (dx * x + dz * z) / far + (dx * bx + dz * bz) * 0.5 - (1 - room) * 2.4;
    if (score <= best) continue;
    best = score;
    way.set(dx, 0, dz);
  }
  return way;
}

const REACH = 1.45;

/** Whoever stands in front of someone, close enough to hit. */
export function inReach(from: Player, targets: Iterable<Player>): Player | null {
  let best: Player | null = null;
  let nearest = REACH;
  for (const t of targets) {
    if (t === from || t.posture !== 'up' || Math.abs(t.feet.y - from.feet.y) > 0.9) continue;
    const x = t.feet.x - from.feet.x;
    const z = t.feet.z - from.feet.z;
    const far = Math.hypot(x, z);
    if (far >= nearest || (far > 0.3 && (x * Math.sin(from.heading) + z * Math.cos(from.heading)) / far < 0.55)) continue;
    nearest = far;
    best = t;
  }
  return best;
}
