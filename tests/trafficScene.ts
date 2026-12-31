import { Vector3 } from 'three';
import { createWorld } from '../src/core/physics';
import { Player } from '../src/player/player';
import { Traffic } from '../src/traffic/traffic';
import { Car } from '../src/vehicle/car';
import { layOutBlock } from '../src/world/block';
import { Props } from '../src/world/props';

const plan = layOutBlock(1987);

/** The street as the game runs it, without drawing anything. */
export async function trafficScene({ car: [x, z, heading] = [61, 29.4, Math.PI / 2], feet = [62, 0.2, 25.4], driving = false } = {}) {
  const world = await createWorld(plan.solids);
  const props = new Props(world, plan.props);
  const car = new Car(world, x!, z!, heading!);
  const player = new Player(world, new Vector3(...feet));
  const traffic = new Traffic(world, player, car, props);
  const seen = { crashes: 0, struck: 0 };
  const command = { x: 0, z: 0, run: false };
  const run = (seconds: number, each?: (tick: number) => void) => {
    for (let i = 0; i < seconds * 60; i++) {
      each?.(i);
      if (!driving) player.tick(command);
      car.tick();
      props.tick(car);
      traffic.tick(driving);
      const runner = driving || player.posture === 'down' || player.posture === 'out' ? null : traffic.hitting(player);
      if (runner) {
        seen.struck++;
        player.struck(runner.velocity);
      }
      world.step();
      car.read();
      props.read();
      traffic.read();
      props.draw(1);
      seen.crashes += traffic.crashes.length;
    }
  };
  return { world, props, car, player, traffic, seen, command, run };
}
