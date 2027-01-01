import { Crowd, type CrowdAgent, type NavMeshQuery } from 'recast-navigation';
import { Vector3 } from 'three';
import { TICK } from '../core/physics';
import { RADIUS, type Player } from '../player/player';
import { LIMITS } from '../world/places';
import { roadCosts, type CityMesh } from './navmesh';

const MOST = 128;
const STROLLING = 0; // filters of the crowd: stay on the sidewalk, or run wherever it helps
const FLEEING = 1;
const WAYS = 10; // directions looked at for a way to run
const SAFE = 26; // metres people want between themselves and trouble

/**
 * Detour's crowd for everyone on foot. It only says which way to go and how fast, around corners, through doors and
 * past each other. Rapier moves the bodies, and each tick the crowd is told where they really ended up.
 */
export class Walkers {
  readonly crowd: Crowd;
  readonly query: NavMeshQuery;
  private walkers = new Set<Walker>();

  constructor({ navMesh, query }: CityMesh) {
    this.query = query;
    this.crowd = new Crowd(navMesh, { maxAgents: MOST, maxAgentRadius: 0.6 });
    roadCosts(this.crowd.getFilter(STROLLING), 14);
    roadCosts(this.crowd.getFilter(FLEEING), 1.3);
  }

  /** Someone for the crowd to guide, or with still set, only to walk around: the player and the police. */
  add(body: Player, still = false): Walker {
    const w = new Walker(this, body, still);
    this.walkers.add(w);
    return w;
  }

  /** Before anyone decides anything this tick. */
  step(): void {
    for (const w of this.walkers) w.follow();
    this.crowd.update(TICK);
  }

  /** The nearest spot on foot to a place, or null if there is none close by. */
  ground(at: { x: number; y: number; z: number }, reach = 2): Vector3 | null {
    const r = this.query.findNearestPoly({ x: at.x, y: at.y, z: at.z }, { halfExtents: { x: reach, y: 1.4, z: reach } });
    return r.success && r.nearestRef ? new Vector3(r.nearestPoint.x, r.nearestPoint.y, r.nearestPoint.z) : null;
  }

  /**
   * Where to run from a danger: far from it, and by a way that doesn't lead past it. Straight ahead is not enough, since
   * that may be a wall, or a corner to be caught in.
   */
  refuge(from: Vector3, danger: Vector3): Vector3 | null {
    const away = Math.atan2(from.x - danger.x, from.z - danger.z);
    const start = from.distanceTo(danger);
    const filter = this.crowd.getFilter(FLEEING);
    let best: Vector3 | null = null;
    let most = -Infinity;
    for (let i = 0; i < WAYS; i++) {
      const angle = away + (i / WAYS) * Math.PI * 2;
      const x = Math.max(LIMITS.west + 2, Math.min(LIMITS.east - 2, from.x + Math.sin(angle) * SAFE));
      const z = Math.max(LIMITS.north + 2, Math.min(LIMITS.south - 2, from.z + Math.cos(angle) * SAFE));
      const goal = this.ground({ x, y: from.y, z }, 7);
      if (!goal) continue;
      const { success, path } = this.query.computePath(from, goal, { filter });
      if (!success || path.length < 2) continue;
      let closest = Infinity;
      let length = 0;
      for (let k = 1; k < path.length; k++) {
        const [p, q] = [path[k - 1]!, path[k]!];
        length += Math.hypot(q.x - p.x, q.z - p.z);
        closest = Math.min(closest, distance(danger, p, q));
      }
      const end = path[path.length - 1]!;
      const gained = Math.hypot(end.x - danger.x, end.z - danger.z);
      // Closer to the danger than now counts heavily, detours a little.
      const score = Math.min(gained, SAFE * 1.4) - Math.max(0, start - 0.6 - closest) * 5 - length * 0.12;
      if (score > most) [best, most] = [goal, score];
    }
    return best;
  }

  drop(w: Walker): void {
    if (w.agent) this.crowd.removeAgent(w.agent);
    w.agent = null;
  }

  destroy(): void {
    this.crowd.destroy();
  }
}

/** How close a straight piece of path comes to a point, seen from above. */
function distance(to: Vector3, a: { x: number; z: number }, b: { x: number; z: number }): number {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const t = Math.max(0, Math.min(1, ((to.x - a.x) * dx + (to.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(a.x + dx * t - to.x, a.z + dz * t - to.z);
}

/** One person in the crowd. */
export class Walker {
  agent: CrowdAgent | null = null;
  /** Which way to go now, metres per second. */
  readonly velocity = new Vector3();
  /** Seconds for which they have wanted to go somewhere and got nowhere. */
  stuck = 0;
  private goal: Vector3 | null = null;
  private pushed = false;
  /** What they were asked to go at. */
  speed = 0;

  constructor(private all: Walkers, private body: Player, private still: boolean) {}

  /** They are here now. */
  enter(): void {
    this.leave();
    this.agent = this.all.crowd.addAgent(this.body.feet, {
      radius: RADIUS + 0.04, height: 1.75, maxSpeed: 1, maxAcceleration: 26, collisionQueryRange: 4, pathOptimizationRange: 9,
      separationWeight: 1.6, obstacleAvoidanceType: 3, updateFlags: this.still ? 0 : 1 | 2 | 4 | 8 | 16, queryFilterType: STROLLING,
    });
  }

  leave(): void {
    this.all.drop(this);
    this.goal = null;
    this.pushed = false;
    this.stuck = this.speed = 0;
    this.velocity.set(0, 0, 0);
  }

  /** Tells the crowd where the body is and how it really moves, and reads what it wants next. */
  follow(): void {
    const { agent, body: { feet, actual } } = this;
    if (!agent) return;
    const { raw } = agent;
    const off = Math.hypot(raw.get_npos(0) - feet.x, raw.get_npos(2) - feet.z);
    if (off > 1.2) {
      // Thrown, or put somewhere else: start afresh from there.
      agent.teleport(feet);
      this.goal = null;
      this.pushed = false;
      return;
    }
    raw.set_npos(0, feet.x);
    raw.set_npos(2, feet.z);
    if (this.still) {
      raw.set_vel(0, actual.x);
      raw.set_vel(2, actual.y);
      return;
    }
    this.velocity.set(raw.get_vel(0), 0, raw.get_vel(2));
    const wants = this.goal !== null || this.pushed;
    this.stuck = wants && actual.length() < 0.22 * Math.min(2, this.speed) ? this.stuck + TICK : 0;
  }

  private pace(speed: number, filter: number): void {
    const { agent } = this;
    if (!agent) return;
    if (this.speed !== speed) agent.maxSpeed = this.speed = speed;
    if (agent.queryFilterType !== filter) agent.queryFilterType = filter;
  }

  /** Walks to a place. Call as often as one likes; a path is only looked for when the place changes. */
  to(x: number, y: number, z: number, speed: number, hurry = false): void {
    const { agent } = this;
    if (!agent) return;
    this.pace(speed, hurry ? FLEEING : STROLLING);
    if (this.goal && Math.hypot(this.goal.x - x, this.goal.z - z) < 0.3) return;
    const spot = this.all.ground({ x, y, z });
    if (!spot || !agent.requestMoveTarget(spot)) return;
    (this.goal ??= new Vector3()).set(x, y, z);
    this.pushed = false;
  }

  /** Goes one way regardless of any goal, but still not into walls or people. */
  push(x: number, z: number, speed: number): void {
    const { agent } = this;
    if (!agent) return;
    this.pace(speed, FLEEING);
    this.goal = null;
    this.pushed = agent.requestMoveVelocity({ x: x * speed, y: 0, z: z * speed });
  }

  halt(): void {
    if (!this.goal && !this.pushed) return;
    this.agent?.resetMoveTarget();
    this.goal = null;
    this.pushed = false;
    this.stuck = 0;
  }

  /** Metres still to go in a straight line, or nothing if they aren't going anywhere. */
  get left(): number | null {
    return this.goal ? Math.hypot(this.goal.x - this.body.feet.x, this.goal.z - this.body.feet.z) : null;
  }

  refuge(danger: Vector3): Vector3 | null {
    return this.agent ? this.all.refuge(this.body.feet, danger) : null;
  }

}
