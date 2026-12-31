import { Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Vector3, type BufferGeometry, type Texture } from 'three';
import { bodyworkFor, driverShape, type Bodywork } from './bodywork';
import { Dents } from './dents';
import type { Occupant, Ride } from './ride';
import { PLAYER_LOOK, officerLook, strangerLook, type Look } from '../people/looks';

const SHATTERS = 0.35; // health at which the windows go
/** Materials shared by every car, so fifty cars need a dozen of them and not two hundred. */
class Finish {
  readonly glass: MeshStandardMaterial;
  readonly trim: MeshStandardMaterial;
  readonly charred = new MeshStandardMaterial({ color: 0x1b1917 });
  readonly sooty = new MeshStandardMaterial({ vertexColors: true, color: 0x2a2725 });
  readonly cloth = new MeshStandardMaterial({ vertexColors: true });
  private paints = new Map<number, MeshPhysicalMaterial>();
  private people = new Map<Look, BufferGeometry>();

  constructor(private env: Texture | null) {
    this.glass = new MeshStandardMaterial({
      color: 0x05080a, roughness: 0.04, metalness: 0.1, envMap: env, envMapIntensity: 1.1, transparent: true, opacity: 0.72, depthWrite: false,
    });
    this.trim = new MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.15, envMap: env, envMapIntensity: 0.8 });
  }

  paint(color: number): MeshPhysicalMaterial {
    let m = this.paints.get(color);
    if (!m) {
      // Colored lacquer with flakes in it under a clear, glossy coat.
      m = new MeshPhysicalMaterial({
        color, vertexColors: true, roughness: 0.42, metalness: 0.45, clearcoat: 1, clearcoatRoughness: 0.06, envMap: this.env, envMapIntensity: 1,
      });
      this.paints.set(color, m);
    }
    return m;
  }

  person(who: Occupant, face: number): BufferGeometry {
    const look: Look = who === 'player' ? PLAYER_LOOK : who === 'officer' ? officerLook(face) : strangerLook(face);
    let g = this.people.get(look);
    if (!g) this.people.set(look, (g = driverShape(look.coat, look.skin, look.hair)));
    return g;
  }
}

/** The drawn bodywork of one car: paint, glass, trim, damage and driver. */
export class CarBody {
  readonly root = new Group();
  readonly work: Bodywork;
  /** Lamps that no longer work: left rear, right rear, left front, right front. */
  readonly broken = [false, false, false, false];
  private paint: Mesh;
  private glass: Mesh | null = null;
  private trim: Mesh;
  private person: Mesh | null = null;
  private dents: Dents | null = null;
  private renewals: number;
  private seen = '';

  constructor(readonly ride: Ride, private finish: Finish) {
    this.work = bodyworkFor(ride.kind);
    this.renewals = ride.renewals;
    this.paint = new Mesh(this.work.paint, finish.paint(ride.color));
    this.trim = new Mesh(this.work.trim, finish.trim);
    this.paint.receiveShadow = this.trim.receiveShadow = true;
    this.root.add(this.paint, this.trim);
    if (this.work.glass) {
      this.glass = new Mesh(this.work.glass, finish.glass);
      this.glass.renderOrder = 1;
      this.root.add(this.glass);
    }
    if (this.work.seat) {
      this.person = new Mesh(finish.person('stranger', ride.face), finish.cloth);
      this.person.visible = false;
      this.person.position.set(...this.work.seat);
      this.root.add(this.person);
    }
  }

  /** Frees the shapes this car had to itself. The shared ones stay. */
  dispose(): void {
    this.root.removeFromParent();
    if (this.dents) for (const m of [this.paint, this.trim, this.glass]) m?.geometry.dispose();
  }

  /** Pushes the bodywork in. point and direction are in the car's frame, with the origin on the road. */
  crumple(point: Vector3, direction: Vector3, strength: number, spread: number): void {
    if (!this.dents) {
      // From the first dent on, this car needs shapes of its own.
      const parts = [this.paint, this.trim, ...(this.glass ? [this.glass] : [])];
      for (const m of parts) m.geometry = m.geometry.clone();
      this.dents = new Dents(parts.map((m) => m.geometry));
    }
    this.dents.hit(point, direction, strength, spread);
    if (strength < 4) return;
    const { tail, nose } = this.work;
    [[tail, 1], [tail, -1], [nose, 1], [nose, -1]].forEach(([at, side], i) => {
      const [x, y, z] = at as [number, number, number];
      if (Math.hypot(point.x - x * (side as number), point.y - y, point.z - z) < 0.55 + spread * 0.6) this.broken[i] = true;
    });
  }

  /** Drivers are too small to make out from far away. */
  set near(on: boolean) {
    if (this.person) this.person.visible = on && this.ride.occupant !== null;
  }

  /** Brings the looks in line with what has happened to the car. */
  update(): void {
    const { ride } = this;
    this.dents?.smooth();
    if (this.renewals !== ride.renewals) {
      this.renewals = ride.renewals;
      this.broken.fill(false);
      if (this.dents) {
        for (const m of [this.paint, this.trim, this.glass]) m?.geometry.dispose();
        this.paint.geometry = this.work.paint;
        this.trim.geometry = this.work.trim;
        if (this.glass) this.glass.geometry = this.work.glass!;
        this.dents = null;
      }
    }
    const now = `${ride.burnt} ${ride.health < SHATTERS} ${ride.occupant} ${ride.face}`;
    if (now === this.seen) return;
    this.seen = now;
    this.paint.material = ride.burnt ? this.finish.charred : this.finish.paint(ride.color);
    this.trim.material = ride.burnt ? this.finish.sooty : this.finish.trim;
    if (this.glass) this.glass.visible = ride.health >= SHATTERS;
    if (this.person && ride.occupant) this.person.geometry = this.finish.person(ride.occupant, ride.face);
  }
}

/** Finds the drawn bodywork that belongs to a ride, whoever is moving it at the moment. */
export class Garage {
  readonly group = new Group();
  private finish: Finish;
  private bodies = new Map<Ride, CarBody>();
  private used = new Set<Ride>();

  constructor(env: Texture | null) {
    this.finish = new Finish(env);
  }

  bodyOf(ride: Ride): CarBody {
    let body = this.bodies.get(ride);
    if (!body) this.bodies.set(ride, (body = new CarBody(ride, this.finish)));
    if (body.root.parent !== this.group) this.group.add(body.root);
    this.used.add(ride);
    return body;
  }

  /**
   * Once per drawn frame, after every car has asked for its body: takes away those nobody asked for. A car
   * that became another ride would otherwise leave its old shell in the street for others to drive through.
   */
  sweep(): void {
    for (const [ride, body] of this.bodies) {
      if (this.used.has(ride)) continue;
      body.dispose();
      this.bodies.delete(ride);
    }
    this.used.clear();
  }

  get size(): number {
    return this.bodies.size;
  }
}
