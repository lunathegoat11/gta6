import { Color, Group, InstancedMesh, Matrix4, MeshBasicMaterial, PlaneGeometry, PointLight, Vector3 } from 'three';
import type { Car, Impact } from '../vehicle/car';
import type { Ride } from '../vehicle/ride';
import { scorch } from '../vehicle/shapes';
import type { Shot } from '../weapons/bullet';
import type { Knock } from '../world/props';
import { Random } from '../world/random';
import { WATERLINE } from '../world/water';
import { Debris } from './debris';
import { Particles } from './particles';

const ORANGE = new Color(1, 0.42, 0.06);
const DUST = new Color(0x9a9284);
const STEAM = new Color(0xdfe4e6);
const SMOKE = new Color(0x55565a);
const SOOT = new Color(0x1c1b1c);
const WATER = new Color(0xcfe4ee);
const GLASS = new Color(0xa9c6d2);
const WHITE = new Color(1, 1, 1);
const SCORCHES = 8; // burnt patches on the road before the oldest is reused
const TRIM = new Color(0x24262a);
const CHROME = new Color(0xb8bdc1);
const PAPER = [new Color(0xe6e0cf), new Color(0xc7a67a), new Color(0x7f9aa8)];
const JET_SECONDS = 25;
const BLOOD = new Color(0x2a0203);
const MIST = new Color(0x3a0305);
const FLESH = new Color(0x4a0d0b);
const BRASS = new Color(0xc79a3c);
const STILL = new Vector3();

/** Everything a crash throws up: sparks, dust, bits of car, engine smoke, and water from hydrants. */
export class CrashEffects {
  readonly group = new Group();
  private puffs = new Particles('puff', 760);
  private flames = new Particles('flame', 520);
  private marks = new InstancedMesh(
    new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ map: scorch(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }),
    SCORCHES,
  );
  private nextMark = 0;
  /** One light does for all fires; it goes to the nearest. Always there, so no material has to be rebuilt. */
  private glow = new PointLight(0xff8a35, 0, 34, 1.6);
  private flash = 0;
  private flicker = 0;
  private fireAt = new Vector3();
  private fireNear = Infinity;
  /** Fractions of a particle left over from the last frame. */
  private due = new WeakMap<Ride, { smoke: number; fire: number }>();
  private paint = new Color();
  private sparks = new Particles('spark', 520);
  private debris = new Debris(300);
  private rnd = new Random(4242);
  private jets: { at: Vector3; left: number }[] = [];
  private jetDue = 0;
  private scrapeDue = 0;
  private v = new Vector3();
  private at = new Vector3();
  private spin = new Vector3();

  constructor() {
    const none = new Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < SCORCHES; i++) this.marks.setMatrixAt(i, none);
    this.marks.frustumCulled = false;
    this.marks.renderOrder = -1;
    this.group.add(this.marks, this.glow, this.flames.mesh, this.puffs.mesh, this.sparks.mesh, this.debris.mesh);
  }

  /** The car hit something. ground is the road height there. */
  hit(impact: Omit<Impact, 'spread'>, velocity: Vector3, color: number, ground: number): void {
    this.paint.set(color);
    const { point, direction, strength } = impact;
    const power = Math.min(1, strength / 22);
    const count = Math.round(4 + power * 46);
    for (let i = 0; i < count; i++) this.spark(point, direction, velocity, 3 + strength * 0.45, ground);
    if (strength < 3) return;

    for (let i = 0; i < 2 + power * 9; i++) {
      this.puff(point, direction, 1 + power * 4, {
        ground, life: 0.7 + power * 0.9, size: 0.3, grow: 1 + power * 1.8, color: DUST, alpha: 0.32 + power * 0.2, lift: 0.4,
      });
    }
    // Glass and trim from about 20 mph up.
    for (let i = 0; i < (power - 0.25) * 42; i++) {
      const color = this.rnd.pick([GLASS, GLASS, this.paint, TRIM, CHROME]);
      this.bit(point, direction, velocity, 2 + strength * 0.3, color, color === GLASS ? 0.06 : 0.13, ground, 9);
    }
  }

  /** The car knocked something over. */
  knock(knock: Knock, car: Car): void {
    const { kind, point, base, direction, speed } = knock;
    const ground = base.y;
    if (kind === 'bag') {
      for (let i = 0; i < Math.min(5, speed * 0.4); i++) {
        this.bit(point, direction, car.velocity, 3, this.rnd.pick(PAPER), 0.13, ground, 12);
      }
    } else if (kind === 'can') {
      for (let i = 0; i < Math.min(9, speed * 0.8); i++) {
        this.bit(point, direction, car.velocity, 4, this.rnd.pick(PAPER), 0.15, ground, 14);
      }
      for (let i = 0; i < speed * 0.6; i++) this.spark(point, direction, car.velocity, 4, ground);
    } else {
      this.at.copy(base).y += 0.15;
      for (let i = 0; i < 14 + speed; i++) this.spark(this.at, direction, car.velocity, 6, ground);
      for (let i = 0; i < 6; i++) {
        this.puff(this.at, direction, 2, { ground, life: 1.1, size: 0.3, grow: 1.5, color: DUST, alpha: 0.4, lift: 0.3 });
      }
      if (kind === 'hydrant' && knock.broke) this.jets.push({ at: base.clone(), left: JET_SECONDS });
      if (kind === 'signal' || kind === 'lamp') {
        for (let i = 0; i < 7; i++) this.bit(point, direction, car.velocity, 4, GLASS, 0.08, ground, 9);
      }
    }
  }

  /** Smoke from the barrel, the shell falling out of it, and chips or sparks where the bullet ends. */
  shot({ from, to, normal, hit, pellet }: Shot, ground: number): void {
    const { rnd } = this;
    this.v.copy(to).sub(from).normalize();
    const way = this.v.clone();
    for (let i = pellet ? 2 : 0; i < 2; i++) this.puffs.emit(this.at.copy(from).addScaledVector(way, 0.15 + i * 0.2), {
      velocity: this.v.copy(way).multiplyScalar(0.9 - i * 0.3).setY(0.35), ground, life: 0.5 + i * 0.25, drag: 3, lift: 0.5, size: 0.06, grow: 0.42, color: STEAM, alpha: 0.24,
    });
    this.spin.set(rnd.range(-20, 20), rnd.range(-20, 20), 0);
    if (!pellet) this.debris.throw(from, this.v.set(-way.z * 1.7, 1.9, way.x * 1.7), this.spin, 0.045, 0.016, 0.016, BRASS, ground, 6);
    if (hit === 'player' || hit === 'person') {
      for (let i = 0; i < (pellet ? 3 : 7); i++) this.bit(to, way, STILL, 2.2, BLOOD, 0.013, ground, 2.5);
      this.mist(to, way, pellet ? 2 : 6, ground);
      return;
    }
    if (!normal) return;
    for (let i = 0; i < (hit === 'car' ? 9 : 4); i++) this.spark(to, normal, STILL, 4.5, to.y < 0.3 ? to.y : ground);
    if (hit === 'car') return;
    for (let i = 0; i < 4; i++) this.puff(to, normal, 1.7, { ground, life: 0.5 + i * 0.12, size: 0.07, grow: 0.5, color: DUST, alpha: 0.42, lift: 0.15 });
    for (let i = 0; i < 4; i++) this.bit(to, normal, STILL, 2.4, DUST, 0.04, ground, 4);
  }

  /** A red cloud that hangs for a moment where a bullet went through. */
  private mist(at: Vector3, way: Vector3, count: number, ground: number): void {
    for (let i = 0; i < count; i++) {
      this.scatter(way, 0.55).multiplyScalar(this.rnd.range(0.6, 3.4));
      this.puffs.emit(at, {
        velocity: this.v, ground, life: this.rnd.range(0.25, 0.6), drag: 5, lift: -2.5, size: 0.05, grow: this.rnd.range(0.18, 0.42), color: MIST, alpha: 0.5,
      });
    }
  }

  /** Worse than a wound: a head shot, a shotgun up close, a blast or a car at speed. amount is 0 to 1. */
  gore(at: Vector3, way: Vector3, amount: number, ground: number): void {
    const { rnd } = this;
    this.mist(at, way, 4 + Math.round(amount * 12), ground);
    if (amount < 0.5) return;
    for (let i = 0; i < amount * 26; i++) this.bit(at, way, STILL, 2 + amount * 3.5, rnd.chance(0.8) ? BLOOD : FLESH, rnd.range(0.012, 0.045), ground, 22);
    // Heavy drops that fall in an arc.
    for (let i = 0; i < amount * 22; i++) {
      this.scatter(way, 0.8).multiplyScalar(rnd.range(1.5, 5));
      this.v.y += rnd.range(0.5, 2.5);
      this.puffs.emit(at, { velocity: this.v, ground, life: rnd.range(0.4, 0.8), drag: 0.6, lift: -15, size: 0.035, grow: 0.06, color: MIST, alpha: 0.95 });
    }
  }

  /** A fist lands: a small puff and a few drops. */
  punch(at: Vector3, ground: number): void {
    for (let i = 0; i < 3; i++) this.puff(at, UP, 0.7, { ground, life: 0.28, size: 0.08, grow: 0.3, color: DUST, alpha: 0.35, lift: 0 });
    for (let i = 0; i < 6; i++) this.bit(at, UP, STILL, 1.6, BLOOD, 0.035, ground, 5);
  }

  /** Dust kicked up by someone sliding along the road. */
  slide(at: Vector3, velocity: Vector3): void {
    if (this.rnd.chance(0.55)) return;
    this.v.copy(velocity).multiplyScalar(0.25).setY(0.6);
    this.puffs.emit(at, {
      velocity: this.v, ground: at.y, life: 0.8, drag: 2, lift: 0.2, size: 0.25, grow: 1.1, color: DUST, alpha: 0.3,
    });
  }

  stopWater(): void {
    this.jets.length = 0;
  }

  /** Once per drawn frame, after burn() for every car. */
  update(car: Car, ground: number, dt: number): void {
    this.scrapeDue += car.scrapeSpeed > 4 ? Math.min(160, car.scrapeSpeed * 7) * dt : 0;
    for (; this.scrapeDue >= 1; this.scrapeDue--) {
      this.v.copy(car.velocity).multiplyScalar(-0.15).setY(1);
      this.spark(car.scrapeAt, this.v, car.velocity, 2.5, ground);
    }
    this.waterJets(dt);
    this.flash *= Math.exp(-7 * dt);
    this.flicker += dt;
    const burning = this.fireNear < Infinity;
    if (burning && this.flash < 60) this.glow.position.copy(this.fireAt).y += 1.6;
    this.glow.intensity = this.flash + (burning ? 26 + 9 * Math.sin(this.flicker * 23) * Math.sin(this.flicker * 9.1) : 0);
    this.fireNear = Infinity;
    for (const p of [this.puffs, this.flames, this.sparks]) p.update(dt);
    this.debris.update(dt);
  }

  /**
   * Smoke and fire from one car: steam once it is hurt, then grey smoke, then black, then flames.
   * nose is the middle of the hood, middle the middle of the car, both in the world.
   */
  burn(ride: Ride, nose: Vector3, middle: Vector3, velocity: Vector3, ground: number, eye: Vector3, dt: number): void {
    const hurt = 1 - ride.health;
    if (hurt < 0.4 && !ride.burning) return;
    const far = middle.distanceTo(eye);
    if (far > 160 || (ride.burnt && !ride.burning)) return;
    let due = this.due.get(ride);
    if (!due) this.due.set(ride, (due = { smoke: 0, fire: 0 }));
    const { rnd } = this;
    const big = ride.burnt ? Math.min(1, ride.fuse / 5) : 0;
    due.smoke += (4 + (hurt - 0.4) * 16 + (ride.burning ? 8 : 0)) * dt;
    for (; due.smoke >= 1; due.smoke--) {
      const color = hurt < 0.6 ? STEAM : hurt < 0.8 ? SMOKE : SOOT;
      this.v.set(rnd.range(-0.3, 0.3), rnd.range(1, 1.8) + big * 2, rnd.range(-0.3, 0.3)).addScaledVector(velocity, 0.45);
      this.at.copy(nose).lerp(middle, big * rnd.range(0.2, 1.4));
      this.at.x += rnd.range(-0.35, 0.35);
      this.at.y += big * 1.2;
      this.at.z += rnd.range(-0.35, 0.35);
      this.puffs.emit(this.at, {
        velocity: this.v, ground, life: 1.3 + hurt + big * 1.6, drag: 1.1, lift: 0.7, size: 0.25 + big * 0.6,
        grow: 1.1 + hurt * 1.2 + big * 2, color, alpha: 0.2 + hurt * 0.4,
      });
    }
    if (!ride.burning) return;
    if (far < this.fireNear) {
      this.fireNear = far;
      this.fireAt.copy(ride.burnt ? middle : nose);
    }
    // Small at first, over the whole hood just before the end.
    const rage = ride.burnt ? big : Math.min(1, 1.15 - ride.fuse / 8);
    due.fire += (22 + rage * 42) * dt;
    for (; due.fire >= 1; due.fire--) {
      this.at.copy(nose).lerp(middle, ride.burnt ? rnd.range(-0.1, 2.1) : rnd.range(-0.2, rage * 0.6));
      this.at.x += rnd.range(-0.45, 0.45);
      this.at.y += rnd.range(-0.1, 0.25);
      this.at.z += rnd.range(-0.45, 0.45);
      this.v.set(rnd.range(-0.4, 0.4), rnd.range(0.8, 2.2), rnd.range(-0.4, 0.4)).addScaledVector(velocity, 0.6);
      this.flames.emit(this.at, {
        velocity: this.v, ground, life: rnd.range(0.35, 0.8), drag: 0.8, lift: 2.6, size: 0.4 + rage * 0.6, grow: 0.12, color: WHITE, alpha: 0.9,
      });
      if (rnd.chance(0.12)) this.spark(this.at, UP, velocity, 2, ground);
    }
  }

  /** Something falls into the river: a crown of water, then a column where it closes again. */
  splash(at: Vector3, size: number): void {
    const { rnd } = this;
    const top = at.clone().setY(WATERLINE + 0.1);
    for (let i = 0; i < 34 * size; i++) {
      const column = i % 4 === 0;
      const angle = rnd.range(0, Math.PI * 2);
      const out = column ? rnd.range(0, 0.8) : rnd.range(2, 4.5) * Math.sqrt(size);
      this.v.set(Math.cos(angle) * out, (column ? rnd.range(6, 11) : rnd.range(3, 6)) * Math.sqrt(size), Math.sin(angle) * out);
      this.puffs.emit(top, {
        velocity: this.v, ground: WATERLINE, life: rnd.range(0.7, 1.5), drag: 0.9, lift: -9, size: rnd.range(0.2, 0.5) * size,
        grow: rnd.range(0.8, 2) * size, color: WHITE, alpha: 0.5,
      });
    }
  }

  /** A car blows up. at is on the road below it. */
  explode(at: Vector3, color: number, ground: number): void {
    const { rnd } = this;
    this.paint.set(color);
    const middle = at.clone().setY(at.y + 0.8);
    for (let i = 0; i < 60; i++) {
      // The fireball first, low and wide, then a column over it.
      const column = i > 38;
      this.scatter(UP, column ? 0.35 : 1.3).multiplyScalar(column ? rnd.range(4, 11) : rnd.range(3, 9));
      this.v.y = Math.abs(this.v.y);
      this.flames.emit(middle, {
        velocity: this.v, ground, life: rnd.range(0.45, column ? 1.3 : 0.9), drag: 3.2, lift: 2.5, size: rnd.range(1, 1.8),
        grow: rnd.range(2.6, 4.4), color: WHITE, alpha: 1,
      });
    }
    for (let i = 0; i < 46; i++) {
      this.scatter(UP, 0.9).multiplyScalar(rnd.range(2, 9));
      this.v.y = Math.abs(this.v.y);
      this.puffs.emit(middle, {
        velocity: this.v, ground, life: rnd.range(1.8, 4.2), drag: 1.9, lift: 0.9, size: rnd.range(0.8, 1.6), grow: rnd.range(3, 5.5),
        color: rnd.chance(0.75) ? SOOT : SMOKE, alpha: 0.62,
      });
    }
    // A ring of dust runs out along the road.
    for (let i = 0; i < 26; i++) {
      const angle = (i / 26) * Math.PI * 2;
      this.v.set(Math.cos(angle) * 15, 0.4, Math.sin(angle) * 15);
      this.puffs.emit(at, { velocity: this.v, ground, life: 0.9, drag: 3.6, lift: 0, size: 0.6, grow: 2.2, color: DUST, alpha: 0.4 });
    }
    const still = new Vector3();
    for (let i = 0; i < 110; i++) this.spark(middle, UP, still, rnd.range(5, 17), ground);
    for (let i = 0; i < 46; i++) {
      this.bit(middle, UP, still, rnd.range(5, 13), rnd.pick([this.paint, TRIM, TRIM, SOOT, CHROME, GLASS]), rnd.range(0.12, 0.42), ground, 13);
    }
    this.flash = 520;
    this.glow.position.copy(middle).y += 1.5;
    const size = rnd.range(9.5, 12);
    this.marks.setMatrixAt(this.nextMark, new Matrix4().makeScale(size, 1, size).setPosition(at.x, ground + 0.022, at.z));
    this.marks.instanceMatrix.needsUpdate = true;
    this.nextMark = (this.nextMark + 1) % SCORCHES;
  }

  private waterJets(dt: number): void {
    if (this.jets.length === 0) return;
    this.jetDue += 55 * dt;
    for (; this.jetDue >= 1; this.jetDue--) {
      for (const jet of this.jets) {
        const force = Math.min(1, jet.left / 4); // dies down at the end
        this.v.set(this.rnd.range(-0.9, 0.9), this.rnd.range(9, 11.5) * force, this.rnd.range(-0.9, 0.9));
        this.puffs.emit(jet.at, {
          velocity: this.v, ground: jet.at.y, life: 1.25 * Math.max(0.5, force), drag: 0.25, lift: -15, size: 0.18, grow: 0.95,
          color: WATER, alpha: 0.5,
        });
      }
    }
    for (const jet of this.jets) jet.left -= dt;
    this.jets = this.jets.filter((j) => j.left > 0);
  }

  private spark(at: Vector3, direction: Vector3, carries: Vector3, speed: number, ground: number): void {
    this.scatter(direction, 0.9).multiplyScalar(speed * this.rnd.range(0.4, 1.3)).addScaledVector(carries, 0.35);
    this.v.y += this.rnd.range(0.5, 3);
    this.sparks.emit(at, {
      velocity: this.v, ground, life: this.rnd.range(0.25, 0.8), drag: 1.2, lift: -14, size: 0.035, grow: 0, color: ORANGE, alpha: 1,
    });
  }

  private puff(at: Vector3, direction: Vector3, speed: number, look: {
    ground: number; life: number; size: number; grow: number; color: Color; alpha: number; lift: number;
  }): void {
    this.scatter(direction, 1).multiplyScalar(speed * this.rnd.range(0.4, 1.2));
    this.v.y = Math.abs(this.v.y) * 0.6 + 0.3;
    this.puffs.emit(at, { ...look, velocity: this.v, drag: 2.4 });
  }

  private bit(
    at: Vector3, direction: Vector3, carries: Vector3, speed: number, color: Color, size: number, ground: number, life: number,
  ): void {
    const { rnd } = this;
    this.scatter(direction, 0.9).multiplyScalar(speed * rnd.range(0.4, 1.2)).addScaledVector(carries, 0.4);
    this.v.y += rnd.range(1, 4.5);
    this.spin.set(rnd.range(-14, 14), rnd.range(-14, 14), rnd.range(-14, 14));
    this.debris.throw(
      at, this.v, this.spin, size * rnd.range(0.6, 1.5), 0.02, size * rnd.range(0.5, 1.2), color, ground, life + rnd.range(-2, 2),
    );
  }

  /** A random direction, mostly along the given one. The result is in this.v. */
  private scatter(direction: Vector3, spread: number): Vector3 {
    const { rnd } = this;
    this.v.set(rnd.range(-1, 1), rnd.range(-0.4, 1), rnd.range(-1, 1)).multiplyScalar(spread);
    return this.v.add(direction).normalize();
  }
}

const UP = new Vector3(0, 1, 0);
