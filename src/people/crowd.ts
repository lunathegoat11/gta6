import type RAPIER from '@dimforge/rapier3d-compat';
import { Vector3, type Camera } from 'three';
import { TICK } from '../core/physics';
import type { Square } from '../nav/navmesh';
import type { Walkers } from '../nav/walkers';
import { WALK_SPEED } from '../player/player';
import type { Random } from '../world/random';
import { Person, type Street } from './person';
import { Residents, type Resident } from './residents';
import { along, astray, builtUp, inward, nearestRing, spotAlong, type Ring } from './rings';

const COMES = 92; // metres from the player at which a person starts to exist
const GOES = 112; // and at which they stop
const NEWCOMER = 150; // seconds before someone else moves in after a death
const EVERY = 0.2; // seconds between looks at who should be there

export interface Errand {
  /** Which way around the block, 1 or -1. */
  way: number;
  /** Their line on the sidewalk, as a distance from the middle of the block to its long sides. */
  lane: number;
  pace: number;
  pause: number;
  /** Where they are going now, along that line. */
  goal: number | null;
  /** The block they walk around; the nearest one if not set. */
  ring?: Ring | null;
  stay?: Resident['stay'];
}

/**
 * Pedestrians. The whole city is lived in, but only those around the player have a body; the others wait where they
 * were last seen. Each keeps their looks, their place and their way, so a street is as one left it.
 */
export class Crowd {
  readonly all: Person[];
  readonly errands: Errand[];
  readonly residents = new Residents();
  private who: (Resident | null)[];
  private facing = new Vector3();
  private spot = new Vector3();
  private clock = 0;
  private sinceLook = 0;

  constructor(world: RAPIER.World, walkers: Walkers, size: number, private rnd: Random, focus: Vector3, private knows: (at: Square) => boolean, private kinds: number) {
    this.all = Array.from({ length: size }, () => new Person(world, walkers));
    this.errands = this.all.map(() => ({ way: 1, lane: 25, pace: 0.7, pause: 0, goal: null }));
    this.who = this.all.map(() => null);
    this.reset(focus);
  }

  /** Everyone is well again and where they belong around the focus point, usually the player. */
  reset(focus: Vector3): void {
    this.all.forEach((_, i) => this.release(i));
    for (const r of this.residents.all) r.back = 0;
    this.fill(focus, () => true);
  }

  tick(street: Street): void {
    this.clock += TICK;
    this.all.forEach((p, i) => {
      if (p.active) p.live(street, () => this.stroll(p, this.errands[i]!));
    });
  }

  /** Around the block, from one place to the next, with a stop at a window now and then. */
  stroll(p: Person, e: Errand): void {
    const { feet } = p.body;
    if (e.stay) {
      const far = Math.hypot(e.stay.x - feet.x, e.stay.z - feet.z);
      if (far > 15) e.stay = null;
      else if (far > 0.5) return p.walkTo(e.stay.x, e.stay.z, WALK_SPEED * 0.7);
      else {
        p.nav.halt();
        p.body.turnTo(e.stay.heading);
        if (e.stay.talks && this.rnd.chance(0.004)) p.body.speaking = this.rnd.range(1, 3.5);
        return;
      }
    }
    if (!e.ring || astray(e.ring, feet.x, feet.z)) {
      const ring = nearestRing(feet.x, feet.z);
      if (ring !== e.ring && e.ring !== undefined) e.lane = ring.d - this.rnd.range(...ring.lanes);
      e.ring = ring;
      e.goal = null;
    }
    const { ring } = e;
    const inset = ring.d - e.lane;
    if (e.pause > 0) {
      e.pause -= TICK;
      e.goal = null;
      p.nav.halt();
      p.body.turnTo(inward(ring, feet.x, feet.z, inset)); // a look at the shop window
      return;
    }
    if (ring.kind === 'block' && this.rnd.chance(0.0006)) e.pause = this.rnd.range(3, 7);
    if (e.goal === null || p.nav.left === null || p.nav.left < 1.4) e.goal = along(ring, feet.x, feet.z, inset) + e.way * this.rnd.range(16, 34);
    // Held up for good, or at the end of the city: back the way they came.
    const turnBack = () => {
      e.way = -e.way;
      e.lane = ring.d - this.rnd.range(...ring.lanes);
      e.goal = null;
      p.nav.halt();
    };
    if (p.nav.stuck > 1.8) return turnBack();
    const { x, z } = spotAlong(ring, e.goal, inset, this.spot);
    if (!builtUp(x, z)) return turnBack();
    p.walkTo(x, z, e.pace * WALK_SPEED);
    if (p.nav.agent && p.nav.left === null) turnBack(); // no way on from here, or none that is known yet
  }

  /** Lets people go who are far behind, and brings in those who live where the player is going. Never in plain view. */
  tidy(camera: Camera, focus: Vector3, dt = EVERY): void {
    if ((this.sinceLook += dt) < EVERY) return;
    this.sinceLook = 0;
    camera.getWorldDirection(this.facing);
    const unseen = (at: Vector3) => {
      const x = at.x - camera.position.x;
      const z = at.z - camera.position.z;
      const far = Math.hypot(x, z);
      return far > 75 || (far > 18 && x * this.facing.x + z * this.facing.z < -0.1 * far);
    };
    this.all.forEach((p, i) => {
      if (!p.active) return;
      const { feet, posture } = p.body;
      const far = Math.hypot(feet.x - focus.x, feet.z - focus.z);
      if (unseen(feet) && (far > GOES || (posture === 'out' && far > 30))) this.release(i);
    });
    this.fill(focus, unseen);
  }

  /** Someone's body is needed elsewhere. The city remembers them. */
  private release(i: number): void {
    const p = this.all[i]!;
    const r = this.who[i];
    if (r) {
      const e = this.errands[i]!;
      if (p.active && p.body.posture === 'out') {
        // They won't be back. In time somebody else lives here.
        r.back = this.clock + NEWCOMER;
        r.face = null;
      } else if (p.active) this.residents.moved(r, p.body.feet);
      if (e.ring) [r.ring, r.lane, r.way] = [e.ring, e.lane, e.way];
      r.played = -1;
      this.who[i] = null;
    }
    if (p.active) p.vanish();
  }

  private fill(focus: Vector3, allowed: (at: Vector3) => boolean): void {
    const waiting: { r: Resident; far: number }[] = [];
    for (const r of this.residents.near(focus.x, focus.z, this.knows)) {
      if (r.played >= 0 || r.back > this.clock) continue;
      const far = Math.hypot(r.at.x - focus.x, r.at.z - focus.z);
      if (far < COMES && far > 3 && allowed(r.at)) waiting.push({ r, far });
    }
    waiting.sort((a, b) => a.far - b.far);
    for (const { r, far } of waiting) {
      let i = this.all.findIndex((p) => !p.active);
      if (i < 0) {
        // Everyone is busy: whoever is furthest away, if that is much further than this.
        let most = far + 22;
        this.all.forEach((p, k) => {
          const away = Math.hypot(p.body.feet.x - focus.x, p.body.feet.z - focus.z);
          if (away > most && allowed(p.body.feet)) [i, most] = [k, away];
        });
        if (i < 0) return;
        this.release(i);
      }
      if (this.all.some((o) => o.active && o.body.feet.distanceTo(r.at) < 0.9)) continue;
      this.embody(i, r);
    }
  }

  private embody(i: number, r: Resident): void {
    const p = this.all[i]!;
    r.face ??= this.newFace();
    r.played = i;
    this.who[i] = r;
    this.errands[i] = { way: r.way, lane: r.lane, pace: r.pace, pause: 0, goal: null, ring: r.ring, stay: r.stay };
    p.appear(r.face, r.at);
    if (r.stay) {
      p.body.heading = r.stay.heading;
      return;
    }
    const inset = r.ring.d - r.lane;
    spotAlong(r.ring, along(r.ring, r.at.x, r.at.z, inset) + r.way * 3, inset, this.facing);
    p.body.heading = Math.atan2(this.facing.x - r.at.x, this.facing.z - r.at.z);
  }

  /** Nobody should see three of the same person at once: takes the looks worn by the fewest people around. */
  private newFace(): number {
    const worn = Array.from({ length: this.kinds }, () => this.rnd.range(0, 0.9));
    for (const p of this.all) if (p.active) worn[p.face % this.kinds]!++;
    const look = worn.indexOf(Math.min(...worn));
    return look + this.kinds * this.rnd.int(0, 50);
  }
}
