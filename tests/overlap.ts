import type { Vector3 } from 'three';

/** Anything with a car's outline on the road. */
export interface Outline { position: Vector3; forward: Vector3; halfWidth: number; halfLength: number; /** 1 on its wheels. */ upright?: number }

/**
 * How far two car outlines reach into each other seen from above, in metres. 0 when they are apart, and for cars
 * that are tipping or rolled: those can lie on top of one another, which from above looks the same.
 */
export function overlap(a: Outline, b: Outline): number {
  if (a.position.y < -10 || b.position.y < -10) return 0; // patrol cars off duty
  if (Math.min(a.upright ?? 1, b.upright ?? 1) < 0.93) return 0;
  const dx = b.position.x - a.position.x;
  const dz = b.position.z - a.position.z;
  if (Math.hypot(dx, dz) > a.halfLength + b.halfLength + 1 || Math.abs(a.position.y - b.position.y) > 1) return 0;
  const axes = [a, b].flatMap(({ forward: f }) => {
    const l = Math.hypot(f.x, f.z) || 1;
    return [[f.x / l, f.z / l], [f.z / l, -f.x / l]] as const;
  });
  const reach = (o: Outline, x: number, z: number) => {
    const l = Math.hypot(o.forward.x, o.forward.z) || 1;
    return o.halfLength * Math.abs((o.forward.x * x + o.forward.z * z) / l) + o.halfWidth * Math.abs((o.forward.z * x - o.forward.x * z) / l);
  };
  return Math.max(0, Math.min(...axes.map(([x, z]) => reach(a, x, z) + reach(b, x, z) - Math.abs(dx * x + dz * z))));
}
