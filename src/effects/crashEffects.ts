import { Color, Group, Vector3 } from 'three';
import type { Car, Impact } from '../vehicle/car';
import type { Knock } from '../world/props';
import { Random } from '../world/random';
import { Debris } from './debris';
import { Particles } from './particles';

const ORANGE = new Color(1, 0.42, 0.06);
const DUST = new Color(0x9a9284);
const STEAM = new Color(0xdfe4e6);
const SMOKE = new Color(0x55565a);
const SOOT = new Color(0x1c1b1c);
const WATER = new Color(0xcfe4ee);
const GLASS = new Color(0xa9c6d2);
const RED_PAINT = new Color(0xb23a2e);
const TRIM = new Color(0x24262a);
const CHROME = new Color(0xb8bdc1);
const PAPER = [new Color(0xe6e0cf), new Color(0xc7a67a), new Color(0x7f9aa8)];
const JET_SECONDS = 25;

/** Everything a crash throws up: sparks, dust, bits of car, engine smoke, and water from hydrants. */
export class CrashEffects {
  readonly group = new Group();
  private puffs = new Particles('puff', 420);
  private sparks = new Particles('spark', 420);
  private debris = new Debris(110);
  private rnd = new Random(4242);
  private jets: { at: Vector3; left: number }[] = [];
  private smokeDue = 0;
  private jetDue = 0;
  private scrapeDue = 0;
  private v = new Vector3();
  private at = new Vector3();
  private spin = new Vector3();

  constructor() {
    this.group.add(this.puffs.mesh, this.sparks.mesh, this.debris.mesh);
  }

  /** The car hit something. ground is the road height there. */
  hit(impact: Omit<Impact, 'spread'>, car: { velocity: Vector3 }, ground: number): void {
    const { point, direction, strength } = impact;
    const power = Math.min(1, strength / 22);
    const count = Math.round(4 + power * 46);
    for (let i = 0; i < count; i++) this.spark(point, direction, car.velocity, 3 + strength * 0.45, ground);
    if (strength < 3) return;

    for (let i = 0; i < 2 + power * 9; i++) {
      this.puff(point, direction, 1 + power * 4, {
        ground, life: 0.7 + power * 0.9, size: 0.3, grow: 1 + power * 1.8, color: DUST, alpha: 0.32 + power * 0.2, lift: 0.4,
      });
    }
    // Glass and trim from about 20 mph up.
    for (let i = 0; i < (power - 0.25) * 42; i++) {
      const color = this.rnd.pick([GLASS, GLASS, RED_PAINT, TRIM, CHROME]);
      this.bit(point, direction, car.velocity, 2 + strength * 0.3, color, color === GLASS ? 0.06 : 0.13, ground, 9);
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

  /** Once per drawn frame. nose is the middle of the hood in the world. */
  update(car: Car, nose: Vector3, ground: number, dt: number): void {
    this.scrapeDue += car.scrapeSpeed > 4 ? Math.min(160, car.scrapeSpeed * 7) * dt : 0;
    for (; this.scrapeDue >= 1; this.scrapeDue--) {
      this.v.copy(car.velocity).multiplyScalar(-0.15).setY(1);
      this.spark(car.scrapeAt, this.v, car.velocity, 2.5, ground);
    }
    this.engineSmoke(car, nose, ground, dt);
    this.waterJets(dt);
    this.puffs.update(dt);
    this.sparks.update(dt);
    this.debris.update(dt);
  }

  /** Steam once the car is hurt, then grey smoke, then black. */
  private engineSmoke(car: Car, nose: Vector3, ground: number, dt: number): void {
    const hurt = 1 - car.health;
    if (hurt < 0.4) return;
    this.smokeDue += (4 + (hurt - 0.4) * 22) * dt;
    for (; this.smokeDue >= 1; this.smokeDue--) {
      const color = hurt < 0.6 ? STEAM : hurt < 0.85 ? SMOKE : SOOT;
      this.v.set(this.rnd.range(-0.3, 0.3), this.rnd.range(1, 1.8), this.rnd.range(-0.3, 0.3)).addScaledVector(car.velocity, 0.45);
      this.at.copy(nose);
      this.at.x += this.rnd.range(-0.35, 0.35);
      this.at.z += this.rnd.range(-0.35, 0.35);
      this.puffs.emit(this.at, {
        velocity: this.v, ground, life: 1.3 + hurt, drag: 1.4, lift: 0.7, size: 0.25, grow: 1.1 + hurt * 1.2,
        color, alpha: 0.2 + hurt * 0.38,
      });
    }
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
