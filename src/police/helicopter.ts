import type RAPIER from '@dimforge/rapier3d-compat';
import { Euler, MathUtils, Quaternion, Vector3 } from 'three';
import { TICK } from '../core/physics';
import { Ride } from '../vehicle/ride';
import { clearLine } from './officer';

const HEIGHT = 50; // over the roofs
const RADIUS = 27; // of the circle they fly around whoever they are after
const COMES_FROM = 230;
const LIES = 26; // seconds a wreck stays

/** One police helicopter: it flies in, circles over the player, tells everyone where they are, and shoots. */
export class Helicopter {
  state: 'away' | 'flying' | 'falling' | 'wreck' = 'away';
  readonly position = new Vector3(0, -90, 0);
  readonly previous = new Vector3();
  readonly turn = new Quaternion();
  readonly previousTurn = new Quaternion();
  readonly velocity = new Vector3();
  health = 1;
  /** Has the player in sight. */
  sees = false;
  /** The gunner pulls the trigger this tick. */
  fires = false;
  /** Hit the ground this tick. */
  crashed = false;
  /** Smoke and fire follow this. */
  readonly ride = new Ride('police', 0x10131c);
  private angle = 0;
  private heading = 0;
  private spin = 0;
  private lean = new Euler(0, 0, 0, 'YXZ');
  private trigger = 0;
  private lies = 0;
  private want = new Vector3();
  private push = new Vector3();

  constructor(private number: number) {}

  get active(): boolean {
    return this.state !== 'away';
  }

  /** Comes in over the roofs from a direction. */
  launch(toward: Vector3, from: number): void {
    this.state = 'flying';
    this.health = 1;
    this.ride.renew();
    this.angle = from;
    this.position.set(toward.x + Math.sin(from) * COMES_FROM, HEIGHT + 45 + this.number * 9, toward.z + Math.cos(from) * COMES_FROM);
    this.previous.copy(this.position);
    this.velocity.set(0, 0, 0);
    this.heading = from + Math.PI;
    this.spin = this.trigger = this.lies = 0;
  }

  stow(): void {
    this.state = 'away';
    this.position.set(0, -90, 0);
    this.previous.copy(this.position);
    this.sees = this.fires = false;
  }

  hurt(amount: number): void {
    if (this.state !== 'flying') return;
    this.health = Math.max(0, this.health - amount);
    this.ride.health = this.health;
    if (this.health > 0) return;
    this.state = 'falling';
    this.ride.burning = true;
    this.ride.fuse = 99;
    this.sees = this.fires = false;
  }

  /** How far along a bullet's way it is hit, or null. way is a unit vector. */
  hitBy(from: Vector3, way: Vector3, range: number): number | null {
    if (this.state !== 'flying') return null;
    const to = this.push.copy(this.position).sub(from);
    const along = to.dot(way);
    if (along < 0 || along > range) return null;
    return to.addScaledVector(way, -along).length() < 1.75 ? along - 1 : null;
  }

  /** One physics tick. wanted is whether they still have business here; haste is seconds between bursts, or 0 to hold fire. */
  tick(world: RAPIER.World, at: Vector3, wanted: boolean, haste: number): void {
    this.fires = this.crashed = false;
    if (this.state === 'away') return;
    this.previous.copy(this.position);
    this.previousTurn.copy(this.turn);
    if (this.state === 'wreck') {
      this.lies += TICK;
      if (this.lies > LIES) this.stow();
      return;
    }
    if (this.state === 'falling') return this.fall();

    // Around the player, each helicopter on its own side.
    this.angle += 0.2 * TICK * (this.number % 2 ? -1 : 1);
    const out = wanted ? RADIUS : COMES_FROM * 1.2;
    const { want, push } = this;
    want.set(at.x + Math.sin(this.angle) * out, HEIGHT + this.number * 9, at.z + Math.cos(this.angle) * out);
    push.copy(want).sub(this.position);
    const far = push.length();
    if (!wanted && far < 40) return this.stow();
    push.multiplyScalar(Math.min(38, far * 0.7) / Math.max(far, 0.01)).sub(this.velocity).clampLength(0, 11);
    this.velocity.addScaledVector(push, TICK * 1.6);
    this.position.addScaledVector(this.velocity, TICK);

    // The nose follows the player once close; the gunner sits in the door.
    const near = Math.hypot(at.x - this.position.x, at.z - this.position.z) < 70;
    const face = near ? Math.atan2(at.x - this.position.x, at.z - this.position.z) : Math.atan2(this.velocity.x, this.velocity.z);
    const off = Math.atan2(Math.sin(face - this.heading), Math.cos(face - this.heading));
    this.heading += MathUtils.clamp(off, -0.9 * TICK, 0.9 * TICK);
    const [sin, cos] = [Math.sin(this.heading), Math.cos(this.heading)];
    const ahead = this.velocity.x * sin + this.velocity.z * cos;
    const aside = this.velocity.x * cos - this.velocity.z * sin;
    this.lean.x = MathUtils.damp(this.lean.x, MathUtils.clamp(ahead * 0.014, -0.2, 0.36), 2.5, TICK);
    this.lean.z = MathUtils.damp(this.lean.z, MathUtils.clamp(-aside * 0.018, -0.3, 0.3), 2.5, TICK);
    this.lean.y = this.heading;
    this.turn.setFromEuler(this.lean);

    this.sees = wanted && near && clearLine(world, this.position, at);
    if (!this.sees || haste <= 0) {
      this.trigger = Math.min(this.trigger, 0);
      return;
    }
    // Bursts of five, then a pause to aim again.
    const before = this.trigger;
    this.trigger += TICK;
    if (this.trigger > haste + 0.5) this.trigger = 0;
    this.fires = this.trigger > haste && Math.floor(before / 0.1) !== Math.floor(this.trigger / 0.1);
  }

  /** The tail rotor is gone: round and round, and down. */
  private fall(): void {
    this.spin = Math.min(7, this.spin + 3.2 * TICK);
    this.velocity.x *= 1 - 0.35 * TICK;
    this.velocity.z *= 1 - 0.35 * TICK;
    this.velocity.y = Math.max(-24, this.velocity.y - 7 * TICK);
    this.position.addScaledVector(this.velocity, TICK);
    this.heading += this.spin * TICK;
    this.lean.set(MathUtils.damp(this.lean.x, 0.5, 0.8, TICK), this.heading, MathUtils.damp(this.lean.z, 0.45, 0.6, TICK), 'YXZ');
    this.turn.setFromEuler(this.lean);
    // Over a block it comes down on the roofs, which are not far below.
    const floor = Math.abs(this.position.x) < 66 && Math.abs(this.position.z) < 24 && Math.abs(this.position.z) > 3.5 ? 19 : 1;
    if (this.position.y > floor) return;
    this.position.y = floor;
    this.lean.set(0.12, this.heading, 0.5);
    this.turn.setFromEuler(this.lean);
    this.state = 'wreck';
    this.crashed = true;
    this.ride.explode();
  }
}
