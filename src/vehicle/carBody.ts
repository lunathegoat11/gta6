import { DoubleSide, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Quaternion, Vector3, type BufferGeometry, type Texture, type Material,
} from 'three';
import { bodyworkFor, driverShape, type Bodywork } from './bodywork';
import { Dents } from './dents';
import { dry } from '../world/look';
import { crackedGlass } from './shapes';
import { SIZES } from './ride';
import type { Fallen } from '../effects/looseParts';
import type { Occupant, Ride } from './ride';
import { PLAYER_LOOK, officerLook, strangerLook, type Look } from '../people/looks';
import { seated } from '../player/seated';

const SEATED = 0.93; // people in cars are a little smaller, as the cars' cabins are
const CRACKS = 5.5; // a knock that cracks the windows, in metres per second
const SHATTERS = 0.35; // health at which the windows go
/** Materials shared by every car, so fifty cars need a dozen of them and not two hundred. */
class Finish {
  readonly glass: MeshStandardMaterial;
  readonly cracked: MeshStandardMaterial;
  readonly trim: MeshStandardMaterial;
  readonly charred = new MeshStandardMaterial({ color: 0x1b1917 });
  readonly sooty = new MeshStandardMaterial({ vertexColors: true, color: 0x2a2725 });
  readonly cloth = new MeshStandardMaterial({ vertexColors: true });
  private paints = new Map<number, MeshPhysicalMaterial>();
  private bent = new Map<Material, Material>();
  private people = new Map<Look, BufferGeometry>();

  constructor(private env: Texture | null) {
    this.glass = new MeshStandardMaterial({
      color: 0x05080a, roughness: 0.04, metalness: 0.1, envMap: env, envMapIntensity: 1.1, transparent: true, opacity: 0.56, depthWrite: false,
    });
    this.cracked = new MeshStandardMaterial({
      map: typeof document === 'undefined' ? null : crackedGlass(), roughness: 0.25, metalness: 0, envMap: env, envMapIntensity: 0.7, transparent: true, depthWrite: false,
    });
    this.trim = dry(new MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.15, envMap: env, envMapIntensity: 0.8 }));
    for (const m of [this.glass, this.cracked, this.cloth, this.charred, this.sooty]) dry(m);
  }

  paint(color: number): MeshPhysicalMaterial {
    let m = this.paints.get(color);
    if (!m) {
      // Colored lacquer with flakes in it under a clear, glossy coat.
      m = new MeshPhysicalMaterial({
        color, vertexColors: true, roughness: 0.42, metalness: 0.45, clearcoat: 1, clearcoatRoughness: 0.06, envMap: this.env, envMapIntensity: 1,
      });
      this.paints.set(color, dry(m));
    }
    return m;
  }

  /** The same for metal that can be seen from behind, now that it is folded or torn off. */
  torn<T extends Material>(of: T): T {
    let m = this.bent.get(of);
    if (!m) {
      m = of.clone();
      m.side = DoubleSide;
      this.bent.set(of, m);
    }
    return m as T;
  }

  /** What the player wears. */
  own: Look = PLAYER_LOOK;

  person(who: Occupant, face: number): { geometry: BufferGeometry; material: Material } {
    const look: Look = who === 'player' ? this.own : who === 'officer' ? officerLook(face) : strangerLook(face);
    const real = seated(look);
    if (real) return real;
    let g = this.people.get(look);
    if (!g) this.people.set(look, (g = driverShape(look.coat, look.skin, look.hair)));
    return { geometry: g, material: this.cloth };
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
  private rider: Mesh | null = null;
  private dents: Dents | null = null;
  /** The windows have cracks in them. */
  private cracked = false;
  private blown = false;
  /** Pieces that came off and haven't been thrown yet. */
  readonly fallen: Fallen[] = [];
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
      const { geometry, material } = finish.person('stranger', ride.face);
      this.person = new Mesh(geometry, material);
      this.person.visible = false;
      this.person.position.set(...this.work.seat);
      this.sitDown();
      this.root.add(this.person);
    }
  }

  /** Realistic people sit with their hips at the origin: under the roof with a hand's width to spare, and never above the seat. */
  private sitDown(): void {
    if (!this.person || !this.work.seat || !this.person.geometry.hasAttribute('aRest')) return;
    const [x, y, z] = this.work.seat;
    const top = this.person.geometry.boundingBox!.max.y * SEATED;
    this.person.scale.setScalar(SEATED);
    this.person.position.set(x, Math.min(y - 0.14, SIZES[this.ride.kind].height - 0.09 - top), z + 0.21);
  }

  /** In the back, on the side of the curb. Made when the first one gets in. */
  private seatRider(): void {
    const { rider: face } = this.ride;
    if (this.rider) this.rider.visible = face !== null;
    if (face === null || !this.person || !this.work.seat) return;
    const { geometry, material } = this.finish.person('stranger', face);
    if (!this.rider) this.root.add((this.rider = new Mesh(geometry, material)));
    Object.assign(this.rider, { geometry, material, visible: true });
    const [x, y, z] = this.work.seat;
    const real = geometry.hasAttribute('aRest');
    this.rider.scale.setScalar(real ? SEATED : 1);
    this.rider.position.set(-x, real ? Math.min(y - 0.14, SIZES[this.ride.kind].height - 0.09 - geometry.boundingBox!.max.y * SEATED) : y, z + (real ? 0.21 : 0) - 0.85);
  }

  /** Frees the shapes this car had to itself. The shared ones stay. */
  dispose(): void {
    this.root.removeFromParent();
    if (this.dents) for (const m of [this.paint, this.trim, this.glass]) m?.geometry.dispose();
  }

  /** Pushes the bodywork in. point and direction are in the car's frame, with the origin on the road. */
  crumple(point: Vector3, direction: Vector3, strength: number, spread: number, before = 0): void {
    if (!this.dents) {
      // From the first dent on, this car needs shapes of its own.
      const parts = [this.paint, this.trim, ...(this.glass ? [this.glass] : [])];
      for (const m of parts) m.geometry = m.geometry.clone();
      this.dents = new Dents(this.work, { paint: this.paint.geometry, trim: this.trim.geometry, glass: this.glass?.geometry ?? null }, this.ride.color);
      this.seen = '';
    }
    this.dents.hit(point, direction, strength, spread, before);
    if (before + strength > CRACKS && !this.cracked) {
      this.cracked = true;
      this.seen = '';
    }
    this.shed(this.out.copy(direction).multiplyScalar(-Math.min(5, 1 + strength * 0.25)));
    if (strength < 4) return;
    const { tail, nose } = this.work;
    [[tail, 1], [tail, -1], [nose, 1], [nose, -1]].forEach(([at, side], i) => {
      const [x, y, z] = at as [number, number, number];
      if (Math.hypot(point.x - x * (side as number), point.y - y, point.z - z) < 0.55 + spread * 0.6) this.broken[i] = true;
    });
  }

  private out = new Vector3();
  private turn = new Quaternion();
  /** Panels that came loose leave the car, going the way they were thrown in its frame. */
  private shed(way: Vector3): void {
    const { dents, root } = this;
    if (!dents?.loose.length) return;
    root.getWorldQuaternion(this.turn);
    root.updateMatrixWorld();
    for (const { geometry, kind, at } of dents.loose.splice(0)) {
      const material = this.finish.torn((kind === 'paint' ? this.paint.material : this.trim.material) as Material);
      const last = this.fallen[this.fallen.length - 1];
      const place = at.applyMatrix4(root.matrixWorld);
      if (kind === 'trim' && last && last.at.distanceTo(place) < 0.01) last.parts.push({ geometry, material });
      else this.fallen.push({ parts: [{ geometry, material }], at: place, turn: this.turn.clone(), velocity: way.clone().applyQuaternion(this.turn).setY(1.6 + Math.random() * 1.6) });
    }
  }

  /** How far a wheel was knocked out of line: front left, front right, rear left, rear right. 0 is straight. */
  askew(wheel: number): number {
    return Math.min(1, Math.max(0, (this.dents?.corners[wheel] ?? 0) - 0.12) / 0.35);
  }

  /** Drivers are too small to make out from far away. */
  set near(on: boolean) {
    if (this.person) this.person.visible = on && this.ride.occupant !== null;
  }

  /** Brings the looks in line with what has happened to the car. */
  update(): void {
    const { ride } = this;
    if (ride.burnt && !this.blown) {
      this.blown = true;
      if (!this.dents) this.crumple(this.out.set(0, 0.6, 0).clone(), new Vector3(0, 1, 0), 0.5, 0.2);
      this.dents!.burst();
      this.shed(new Vector3(0, 4, 1));
      for (const f of this.fallen) f.velocity.y += 5;
    }
    this.dents?.smooth();
    if (this.renewals !== ride.renewals) {
      this.renewals = ride.renewals;
      this.broken.fill(false);
      this.cracked = this.blown = false;
      this.fallen.length = 0;
      this.seen = '';
      if (this.dents) {
        for (const m of [this.paint, this.trim, this.glass]) m?.geometry.dispose();
        this.paint.geometry = this.work.paint;
        this.trim.geometry = this.work.trim;
        if (this.glass) this.glass.geometry = this.work.glass!;
        this.dents = null;
      }
    }
    const now = `${ride.occupant === 'player' ? JSON.stringify(this.finish.own.dyed) : ''}${ride.burnt} ${ride.health < SHATTERS} ${ride.occupant} ${ride.face} ${ride.rider}`;
    if (now === this.seen) return;
    this.seen = now;
    const bare = (m: Material) => (this.dents ? this.finish.torn(m) : m);
    this.paint.material = bare(ride.burnt ? this.finish.charred : this.finish.paint(ride.color));
    this.trim.material = bare(ride.burnt ? this.finish.sooty : this.finish.trim);
    if (this.glass) {
      this.glass.visible = ride.health >= SHATTERS;
      this.glass.material = this.cracked ? this.finish.cracked : this.finish.glass;
    }
    if (this.person && ride.occupant) {
      Object.assign(this.person, this.finish.person(ride.occupant, ride.face));
      this.sitDown();
    }
    this.seatRider();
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

  /** The player changed clothes. */
  dress(look: Look): void {
    this.finish.own = look;
  }

  bodyOf(ride: Ride): CarBody {
    let body = this.bodies.get(ride);
    if (!body) this.bodies.set(ride, (body = new CarBody(ride, this.finish)));
    if (body.root.parent !== this.group) this.group.add(body.root);
    this.used.add(ride);
    return body;
  }

  /** Pieces that came off any car since the last call. */
  fallen(throwIt: (piece: Fallen) => void): void {
    for (const body of this.bodies.values()) for (const f of body.fallen.splice(0)) throwIt(f);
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
