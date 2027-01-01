import { Vector3 } from 'three';
import { createWorld } from '../src/core/physics';
import { buildCityMesh } from '../src/nav/navmesh';
import { Simulation } from '../src/simulation';
import { layOutBlock } from '../src/world/block';

const plan = layOutBlock(1987);
/** The same for every test in a file. */
let mesh: ReturnType<typeof buildCityMesh> | null = null;
export const MOVING = 24;

/** The street as the game runs it, without drawing anything. */
export async function trafficScene({
  car: [x, z, heading] = [61, 29.4, Math.PI / 2], feet = [62, 0.2, 25.4], driving = false, size = MOVING,
} = {}) {
  const world = await createWorld(plan.solids);
  const spawn = new Vector3(...feet);
  const sim = new Simulation(world, plan, { spawn, car: { x: x!, z: z!, heading: heading! } }, { nav: await (mesh ??= buildCityMesh(plan)), size });
  const { props, car, player, traffic, people } = sim;
  sim.driving = driving;
  const seen = { crashes: 0, struck: 0, blasts: 0 };
  const command = { x: 0, z: 0, run: false };
  const pedals = { throttle: 0, steer: 0, handbrake: false };
  const run = (seconds: number, each?: (tick: number) => void) => {
    for (let i = 0; i < seconds * 60; i++) {
      each?.(i);
      sim.tick(command, pedals);
      props.draw(1);
      if (sim.struckBy) seen.struck++;
      seen.crashes += traffic.crashes.length;
      seen.blasts += sim.blasts.length;
    }
  };
  /** Cars with somewhere to be, as opposed to those parked at the curb. */
  const drivers = traffic.cars.slice(0, size);
  return { sim, world, props, car, player, traffic, people, drivers, seen, command, pedals, run };
}
