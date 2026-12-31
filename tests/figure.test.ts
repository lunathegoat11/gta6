import { Vector3 } from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import type { World } from '@dimforge/rapier3d-compat';
import { TICK, createWorld } from '../src/core/physics';
import { PLAYER_LOOK } from '../src/people/looks';
import { Figure } from '../src/player/figure';
import { outfit } from '../src/player/outfit';
import { PUNCH, Player, RUN_SPEED, WALK_SPEED } from '../src/player/player';
import { BONES, type BoneName } from '../src/player/skeleton';

let world: World;
let player: Player;
let figure: Figure;
const command = { x: 0, z: 0, run: false };

const at = (name: BoneName) => figure.bones[BONES.indexOf(name)]!.getWorldPosition(new Vector3());
const run = (seconds: number, each?: () => void) => {
  for (let i = 0; i < seconds * 60; i++) {
    player.tick(command);
    world.step();
    figure.update(player, player.feet, 0, TICK);
    figure.root.updateMatrixWorld(true);
    each?.();
  }
};

beforeEach(async () => {
  world = await createWorld([]);
  player = new Player(world, new Vector3(0, 0.05, 0));
  figure = new Figure(PLAYER_LOOK);
  Object.assign(command, { x: 0, z: 0, run: false });
  run(0.5);
});

/** How fast the foot that is on the ground moves over it, as a share of walking speed. */
function sliding(): number {
  const last = { LeftToeBase: at('LeftToeBase'), RightToeBase: at('RightToeBase') };
  let slid = 0;
  let steps = 0;
  run(4, () => {
    const now = { LeftToeBase: at('LeftToeBase'), RightToeBase: at('RightToeBase') };
    const low = now.LeftToeBase.y < now.RightToeBase.y ? 'LeftToeBase' : 'RightToeBase';
    if (now[low].y < 0.05) {
      slid += Math.hypot(now[low].x - last[low].x, now[low].z - last[low].z) / TICK;
      steps++;
    }
    Object.assign(last, now);
  });
  expect(steps).toBeGreaterThan(60);
  return slid / steps / player.actual.length();
}

describe('how people move', () => {
  it.each([['walking', WALK_SPEED, false, 1], ['strolling', 1.5, false, 1.5 / WALK_SPEED], ['running', RUN_SPEED, true, 1]])(
    'keeps the planted foot in place while %s', (_, speed, fast, push) => {
      Object.assign(command, { z: push, run: fast });
      run(1.5);
      expect(player.actual.length()).toBeCloseTo(speed, 1);
      expect(sliding()).toBeLessThan(0.2);
    },
  );

  it('never jumps from one pose to another', () => {
    let last = at('Head').sub(player.feet);
    let worst = 0;
    const each = () => {
      const now = at('Head').sub(player.feet);
      worst = Math.max(worst, now.distanceTo(last));
      last = now;
    };
    command.z = 1;
    run(2.5, each);
    command.run = true;
    run(2.5, each);
    command.z = -1;
    run(1, each);
    player.jump();
    run(1.5, each);
    Object.assign(command, { z: 0, run: false });
    run(1, each);
    player.punch();
    run(1.5, each);
    expect(worst).toBeLessThan(0.1); // the head in one sixtieth of a second, spinning around at a full run included
  });

  it('turns around smoothly, but without dawdling', () => {
    command.z = 1;
    run(1);
    command.z = -1;
    let last = player.heading;
    let fastest = 0;
    let took = 0;
    run(1, () => {
      fastest = Math.max(fastest, Math.abs(player.heading - last) / TICK);
      last = player.heading;
      if (Math.cos(player.heading - Math.PI) < 0.97) took += TICK;
    });
    expect(fastest).toBeLessThan(9.1);
    expect(took).toBeGreaterThan(0.2);
    expect(took).toBeLessThan(0.6);
  });

  it('reaches out with a fist just when the punch lands', () => {
    player.punch();
    let furthest = 0;
    let when = 0;
    let landed = 0;
    let time = 0;
    run(1, () => {
      time += TICK;
      if (player.landing) landed = time;
      const reach = Math.max(at('RightHand').z, at('LeftHand').z) - player.feet.z;
      if (reach > furthest) [furthest, when] = [reach, time];
    });
    expect(furthest).toBeGreaterThan(0.6);
    expect(landed).toBeCloseTo(PUNCH.lands, 1);
    expect(Math.abs(when - landed)).toBeLessThan(0.08);
  });

  it('lifts both feet in a jump and stands again after it', () => {
    let lowest = 0;
    player.jump();
    run(0.36, () => { lowest = Math.max(lowest, Math.min(at('LeftToeBase').y, at('RightToeBase').y)); });
    expect(lowest).toBeGreaterThan(0.9);
    run(1.2);
    expect(at('LeftToeBase').y).toBeLessThan(0.04);
    expect(at('Head').y).toBeGreaterThan(1.5);
  });

  it('costs few triangles', () => {
    const g = outfit(PLAYER_LOOK);
    expect((g.index?.count ?? g.getAttribute('position').count) / 3).toBeLessThan(7000);
  });
});
