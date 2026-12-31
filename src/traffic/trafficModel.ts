import {
  BoxGeometry, Color, DynamicDrawUsage, Group, InstancedMesh, Matrix4, MeshBasicMaterial, MeshLambertMaterial,
  PlaneGeometry, Quaternion, Vector3, type BufferGeometry, type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { slab, softRectangle, wheelShape } from '../vehicle/shapes';
import { AXLE, SIZES, WHEEL, type CarKind, type TrafficCar } from './trafficCar';

const PAINT = [0x33527a, 0x8d3a30, 0xc9ccce, 0x35383d, 0x5b7163, 0xd8d2c2, 0x6a4a5e];
const TAXI = 0xf0b323;
const WHITE = 0xffffff; // takes the color of each car
const GLASS = 0x1b242c;
const TRIM = 0x24262a;
const BRAKE = [new Color(0x5a1410), new Color(0xff3322)] as const;
const FLASH = [new Color(0x4a2f0c), new Color(0xffa020)] as const;
const LAMPS = 6; // two brake lights and four indicators per car

function sedan(taxi: boolean): BufferGeometry {
  return mergeGeometries([
    slab(WHITE, 1.8, 0.42, 4.5, 0.5, 0),
    slab(WHITE, 1.78, 0.24, 1.3, 0.83, 1.55, { front: 0.14, sides: 0.06 }),
    slab(WHITE, 1.78, 0.26, 0.95, 0.84, -1.75, { back: 0.08, sides: 0.05 }),
    slab(WHITE, 1.8, 0.26, 2.2, 0.84, -0.18),
    slab(GLASS, 1.64, 0.46, 2.5, 1.2, -0.3, { front: 0.6, back: 0.5, sides: 0.14 }),
    slab(WHITE, 1.38, 0.06, 1.42, 1.45, -0.35, { front: 0.05, back: 0.05 }),
    slab(TRIM, 1.84, 0.18, 0.14, 0.4, 2.24),
    slab(TRIM, 1.84, 0.18, 0.14, 0.4, -2.24),
    slab(TRIM, 0.95, 0.14, 0.04, 0.63, 2.25),
    ...[-1, 1].map((s) => slab(0xfff4d0, 0.34, 0.15, 0.05, 0.64, 2.24, {}, s * 0.68)),
    ...(taxi ? [slab(0xf6f1df, 0.8, 0.2, 0.3, 1.57, -0.35, { front: 0.05, back: 0.05 })] : []),
  ]);
}

function van(): BufferGeometry {
  return mergeGeometries([
    slab(WHITE, 2, 0.6, 5.4, 0.62, 0),
    slab(WHITE, 2, 1.4, 3.5, 1.62, -0.95, { sides: 0.04 }),
    slab(GLASS, 1.86, 0.72, 1.35, 1.28, 1.47, { front: 0.55, sides: 0.08 }),
    slab(WHITE, 1.84, 0.62, 0.9, 1.96, 1.1, { front: 0.4, sides: 0.05 }),
    slab(TRIM, 2.03, 0.2, 0.14, 0.42, 2.68),
    slab(TRIM, 2.03, 0.2, 0.14, 0.42, -2.68),
    slab(TRIM, 1.1, 0.18, 0.04, 0.72, 2.7),
    slab(TRIM, 0.03, 1.5, 0.05, 1.45, -2.7),
    ...[-1, 1].map((s) => slab(0xfff4d0, 0.34, 0.2, 0.05, 0.74, 2.69, {}, s * 0.76)),
  ]);
}

/** Draws every traffic car with one call per kind of part. */
export class TrafficModel {
  readonly group = new Group();
  private bodies = new Map<CarKind, InstancedMesh>();
  private slots: number[];
  private wheels: InstancedMesh;
  private lamps: InstancedMesh;
  private shadows: InstancedMesh;
  private spin: number[];
  private steer: number[];
  private lit: number[];
  private time = 0;
  private at = new Vector3();
  private turn = new Quaternion();
  private whole = new Matrix4();
  private part = new Matrix4();
  private wheelTurn = new Quaternion();
  private roll = new Quaternion();
  private place = new Vector3();
  private one = new Vector3(1, 1, 1);

  constructor(private cars: readonly TrafficCar[]) {
    const make = (geometry: BufferGeometry, material: Material, count: number): InstancedMesh => {
      const mesh = new InstancedMesh(geometry, material, count);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false; // spread over the whole city, so some are nearly always in view
      this.group.add(mesh);
      return mesh;
    };
    const paintwork = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const shapes = { sedan: sedan(false), cab: sedan(true), van: van() };
    const counts = { sedan: 0, cab: 0, van: 0 };
    this.slots = cars.map((c) => counts[c.kind]++);
    for (const kind of ['sedan', 'cab', 'van'] as const) {
      if (counts[kind] === 0) continue;
      const mesh = make(shapes[kind], paintwork, counts[kind]);
      mesh.receiveShadow = true;
      this.bodies.set(kind, mesh);
    }
    const color = new Color();
    cars.forEach((c, i) => {
      const hex = c.kind === 'cab' ? TAXI : c.kind === 'van' && i % 4 !== 1 ? 0xd9d8d2 : PAINT[(i * 5) % PAINT.length]!;
      this.bodies.get(c.kind)!.setColorAt(this.slots[i]!, color.set(hex));
    });
    this.wheels = make(wheelShape(WHEEL, 12), new MeshLambertMaterial({ vertexColors: true }), cars.length * 4);
    this.lamps = make(new BoxGeometry(), new MeshBasicMaterial(), cars.length * LAMPS);
    for (let i = 0; i < cars.length * LAMPS; i++) this.lamps.setColorAt(i, BRAKE[0]);
    this.shadows = make(
      new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ map: softRectangle(), transparent: true, depthWrite: false, opacity: 0.75 }), cars.length,
    );
    this.spin = cars.map(() => 0);
    this.steer = cars.map(() => 0);
    this.lit = cars.map(() => -1);
  }

  /** Once per drawn frame. blend is how far this frame is between two physics ticks. */
  update(blend: number, dt: number): void {
    this.time += dt;
    this.cars.forEach((car, i) => {
      this.at.lerpVectors(car.previousPosition, car.position, blend);
      this.turn.slerpQuaternions(car.previousRotation, car.rotation, blend);
      this.whole.compose(this.at, this.turn, this.one);
      this.bodies.get(car.kind)!.setMatrixAt(this.slots[i]!, this.whole);
      this.drawWheels(car, i, dt);
      this.drawLamps(car, i);

      // The patch stays flat on the road, and shrinks away when the car is thrown up or onto its side.
      const { length, width } = SIZES[car.kind];
      const flat = Math.max(0, Math.abs(car.upright)) * Math.max(0, 1 - Math.max(0, this.at.y - 0.3) * 0.5);
      this.wheelTurn.setFromAxisAngle(UP, Math.atan2(car.forward.x, car.forward.z));
      this.place.set(this.at.x, 0.025, this.at.z);
      this.whole.compose(this.place, this.wheelTurn, this.scale.set(width * 1.5, 1, length * (0.3 + 0.93 * flat)));
      this.shadows.setMatrixAt(i, this.whole);
    });
    for (const mesh of [...this.bodies.values(), this.wheels, this.lamps, this.shadows]) mesh.instanceMatrix.needsUpdate = true;
  }
  private scale = new Vector3();

  private drawWheels(car: TrafficCar, i: number, dt: number): void {
    const speed = car.velocity.dot(car.forward);
    this.spin[i] = (this.spin[i]! + (speed / WHEEL) * dt) % (Math.PI * 2);
    this.steer[i]! += (Math.atan(car.bend * AXLE * 2) - this.steer[i]!) * Math.min(1, dt * 10);
    const { width, length } = SIZES[car.kind];
    const axle = length > 5 ? 1.65 : AXLE;
    this.roll.setFromAxisAngle(SIDE, this.spin[i]!);
    for (let w = 0; w < 4; w++) {
      const front = w < 2;
      this.wheelTurn.setFromAxisAngle(UP, front ? this.steer[i]! : 0).multiply(this.roll);
      this.place.set((w % 2 ? -1 : 1) * (width / 2 - 0.1), WHEEL, front ? axle : -axle);
      this.part.compose(this.place, this.wheelTurn, this.one).premultiply(this.whole);
      this.wheels.setMatrixAt(i * 4 + w, this.part);
    }
  }

  private drawLamps(car: TrafficCar, i: number): void {
    const { width, length } = SIZES[car.kind];
    const y = car.kind === 'van' ? 0.95 : 0.78;
    const put = (n: number, x: number, h: number, z: number, w: number, tall: number) => {
      this.part.makeScale(w, tall, 0.06).setPosition(x, h, z).premultiply(this.whole);
      this.lamps.setMatrixAt(i * LAMPS + n, this.part);
    };
    const x = width / 2 - 0.3;
    [1, -1].forEach((s, n) => {
      put(n, s * x, y, -length / 2 - 0.02, 0.36, 0.14);
      put(2 + n, s * (x + 0.12), y - 0.17, -length / 2 - 0.02, 0.22, 0.1);
      put(4 + n, s * (x + 0.12), 0.5, length / 2 + 0.03, 0.22, 0.1);
    });
    const hazards = car.state === 'loose' || car.state === 'wrecked';
    const on = (this.time + i * 0.13) % 0.8 < 0.42;
    const left = on && (hazards || car.blinker > 0);
    const right = on && (hazards || car.blinker < 0);
    const now = (car.braking ? 1 : 0) + (left ? 2 : 0) + (right ? 4 : 0);
    if (now === this.lit[i]) return;
    this.lit[i] = now;
    const set = (n: number, color: Color) => this.lamps.setColorAt(i * LAMPS + n, color);
    set(0, BRAKE[car.braking ? 1 : 0]);
    set(1, BRAKE[car.braking ? 1 : 0]);
    for (const n of [2, 4]) set(n, FLASH[left ? 1 : 0]);
    for (const n of [3, 5]) set(n, FLASH[right ? 1 : 0]);
    this.lamps.instanceColor!.needsUpdate = true;
  }
}

const UP = new Vector3(0, 1, 0);
const SIDE = new Vector3(1, 0, 0);
