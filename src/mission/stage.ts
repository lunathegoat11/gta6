import type { Simulation } from '../simulation';
import { RIDE } from '../vehicle/car';
import type { Scene } from './mission';
import { MEET_REACH, type Voice } from './story';

/** The simulation as the missions see it. */
export class Stage implements Scene {
  constructor(private sim: Simulation) {}

  get x(): number { return this.sim.player.feet.x; }
  get z(): number { return this.sim.player.feet.z; }
  get inCar(): boolean { return this.sim.driving; }
  get car(): Scene['car'] {
    const { position: { x, z }, speed, health, ride } = this.sim.car;
    return { x, z, speed: Math.abs(speed), health, burning: ride.burning || ride.burnt, kind: ride.kind };
  }
  get stars(): number { return this.sim.police.stars; }
  get health(): number { return this.sim.player.health; }
  get down(): boolean { return this.sim.player.health <= 0 && !this.sim.driving; }
  get busted(): boolean { return this.sim.police.busted > 0; }
  get cash(): number { return this.sim.arsenal.cash; }
  set cash(v: number) { this.sim.arsenal.cash = v; }
  get armed(): boolean { return this.sim.arsenal.owned.length > 0; }
  get enemies(): number { return this.sim.gang.filter((g) => g.active && g.body.health > 0).length; }

  near(who: Voice): boolean {
    const { sim } = this;
    if (who === 'dana') return sim.danaReady && sim.player.feet.distanceTo(sim.dana.body.feet) < MEET_REACH;
    if (who === 'clerk') return sim.shopInReach()?.plan.kind === 'market';
    const [boss] = sim.gang;
    return boss!.active && boss!.body.posture === 'up' && sim.player.feet.distanceTo(boss!.body.feet) < MEET_REACH;
  }

  cast(on: boolean): void { this.sim.castGang(on); }
  attack(): void { this.sim.gangAttacks = true; }
  alert(stars: number): void {
    for (let i = 0; i < stars; i++) this.sim.police.report('other', this.sim.player.feet);
  }

  handOver(): void {
    const { sim } = this;
    if (!sim.driving) return;
    sim.car.setPose(sim.car.position.clone().setY(RIDE), sim.car.rotation.clone(), sim.car.velocity.clone().set(0, 0, 0));
    if (sim.leave() !== 'out') return;
    sim.car.ride.locked = true;
  }
}
