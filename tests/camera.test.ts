import { PerspectiveCamera, Vector2, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { FollowCamera } from '../src/core/cameras';
import type { Input } from '../src/core/input';
import { createWorld } from '../src/core/physics';
import { layOutBlock } from '../src/world/block';
import { Random } from '../src/world/random';
import { SOLID } from '../src/world/solids';

it('keeps the camera out of walls, cars and the ground from any angle', async () => {
  const { solids } = layOutBlock(1987);
  const boxes = solids.filter((s) => s.shape === 'box' && s.layer === SOLID && s.h >= 0.5);
  const world = await createWorld(solids);
  const camera = new PerspectiveCamera();
  const rnd = new Random(11);
  const input = {
    takeLook: (out: Vector2) => out.set(rnd.range(-900, 900), rnd.range(-500, 500)),
    takeScroll: () => rnd.range(-400, 400),
  } as unknown as Input;
  const follow = new FollowCamera(camera, world, 0);

  // Close to shop walls, a corner, the rear yard and the avenue side.
  for (const [x, z] of [[40, 23.92], [65.82, 23.92], [0, 0.4], [65.82, 10], [-20, -23.92]] as const) {
    for (let i = 0; i < 1500; i++) {
      follow.turn(input);
      follow.follow(new Vector3(x, 0.16, z), 1 / 60);
      const p = camera.position;
      expect(p.y).toBeGreaterThan(0.15);
      for (const b of boxes) {
        const inside =
          Math.abs(p.x - b.x) < b.w / 2 && Math.abs(p.y - b.y) < b.h / 2 && Math.abs(p.z - b.z) < b.d / 2;
        expect(inside, `camera inside a wall at ${p.toArray().map((n) => n.toFixed(2))}`).toBe(false);
      }
    }
  }
}, 20000);
