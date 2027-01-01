import {
  BoxGeometry, Color, DynamicDrawUsage, Group, InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial,
  PlaneGeometry, Quaternion, Vector3, type BufferGeometry, type Material,
} from 'three';
import { QUALITY, TOUCH } from '../core/device';
import { wheelShape } from '../vehicle/bodywork';
import type { CarBody, Garage } from '../vehicle/carBody';
import { SIZES } from '../vehicle/ride';
import { softRectangle } from '../vehicle/shapes';
import type { TrafficCrash } from './traffic';
import { AXLE, WHEEL, type TrafficCar } from './trafficCar';

const OFF = new Color(0x120c0a);
const BRAKE = [new Color(0x5a1410), new Color(0xff3322)] as const;
const FLASH = [new Color(0x4a2f0c), new Color(0xffa020)] as const;
const LAMPS = 6; // two brake lights and four indicators per car
const SEE_DRIVER = 38; // metres
const SEE_WHEELS = Math.min(260, QUALITY.reach * 0.7);

/** Draws all cars but the player's. Bodies are one each, so they can dent; wheels, lamps and shadows are shared. */
export class TrafficModel {
  readonly group = new Group();
  private wheels: InstancedMesh;
  private lamps: InstancedMesh;
  private shadows: InstancedMesh;
  private spin: number[];
  private steer: number[];
  private lit: number[];
  private time = 0;
  private rolling = 0;
  private at = new Vector3();
  private turn = new Quaternion();
  private whole = new Matrix4();
  private part = new Matrix4();
  private wheelTurn = new Quaternion();
  private roll = new Quaternion();
  private camber = new Quaternion();
  private place = new Vector3();
  private scale = new Vector3();
  private one = new Vector3(1, 1, 1);

  constructor(private cars: readonly TrafficCar[], private garage: Garage) {
    const make = (geometry: BufferGeometry, material: Material, count: number): InstancedMesh => {
      const mesh = new InstancedMesh(geometry, material, count);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false; // spread over the whole city, so some are nearly always in view
      this.group.add(mesh);
      return mesh;
    };
    this.wheels = make(wheelShape(WHEEL, TOUCH ? 9 : 14), new MeshStandardMaterial({ vertexColors: true }), cars.length * 4);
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

  /** Bends the bodywork of a car that was hit. */
  crumple({ car, point, direction, strength, spread }: TrafficCrash): void {
    this.turn.copy(car.rotation).invert();
    this.garage.bodyOf(car.ride).crumple(
      point.clone().sub(car.position).applyQuaternion(this.turn), direction.clone().applyQuaternion(this.turn), strength, spread,
    );
  }

  /** Once per drawn frame. blend is how far this frame is between two physics ticks. */
  update(blend: number, eye: Vector3, dt: number): void {
    this.time += dt;
    this.rolling = 0;
    this.cars.forEach((car, i) => {
      this.at.lerpVectors(car.previousPosition, car.position, blend);
      this.turn.slerpQuaternions(car.previousRotation, car.rotation, blend);
      const body = this.garage.bodyOf(car.ride);
      body.root.position.copy(this.at);
      body.root.quaternion.copy(this.turn);
      body.update();
      const far = this.at.distanceToSquared(eye);
      body.near = far < SEE_DRIVER ** 2;
      this.whole.compose(this.at, this.turn, this.one);
      if (far < SEE_WHEELS ** 2) this.drawWheels(car, body, i, dt);
      this.drawLamps(car, body, i);

      // The patch stays flat on the road, and shrinks away when the car is thrown up or onto its side.
      const { length, width } = SIZES[car.ride.kind];
      const flat = Math.max(0, Math.abs(car.upright)) * Math.max(0, 1 - Math.max(0, this.at.y - 0.3) * 0.5);
      this.wheelTurn.setFromAxisAngle(UP, Math.atan2(car.forward.x, car.forward.z));
      this.place.set(this.at.x, 0.025, this.at.z);
      this.whole.compose(this.place, this.wheelTurn, this.scale.set(width * 1.5, 1, length * (0.3 + 0.93 * flat)));
      this.shadows.setMatrixAt(i, this.whole);
    });
    this.wheels.count = this.rolling;
    for (const mesh of [this.wheels, this.lamps, this.shadows]) mesh.instanceMatrix.needsUpdate = true;
  }

  private drawWheels(car: TrafficCar, body: CarBody, i: number, dt: number): void {
    const speed = car.velocity.dot(car.forward);
    this.spin[i] = (this.spin[i]! + (speed / WHEEL) * dt) % (Math.PI * 2);
    this.steer[i]! += (Math.atan(car.bend * AXLE * 2) - this.steer[i]!) * Math.min(1, dt * 10);
    const { axle } = SIZES[car.ride.kind];
    this.roll.setFromAxisAngle(SIDE, this.spin[i]!);
    for (let w = 0; w < 4; w++) {
      const front = w < 2;
      const bent = body.askew(w);
      const side = w % 2 ? -1 : 1;
      this.wheelTurn.setFromAxisAngle(UP, (front ? this.steer[i]! : 0) - side * bent * 0.34);
      if (bent) this.wheelTurn.multiply(this.camber.setFromAxisAngle(AHEAD, side * bent * 0.2));
      this.wheelTurn.multiply(this.roll);
      this.place.set(side * (car.halfWidth - 0.12), WHEEL, (front ? 1 : -1) * (axle - bent * 0.13));
      this.part.compose(this.place, this.wheelTurn, this.one).premultiply(this.whole);
      this.wheels.setMatrixAt(this.rolling++, this.part);
    }
  }

  private drawLamps(car: TrafficCar, body: CarBody, i: number): void {
    const { tail, nose } = body.work;
    const put = (n: number, x: number, y: number, z: number, w: number, tall: number, broken: boolean) => {
      const size = broken ? 0 : 1;
      this.part.makeScale(w * size, tall * size, 0.07 * size).setPosition(x, y, z).premultiply(this.whole);
      this.lamps.setMatrixAt(i * LAMPS + n, this.part);
    };
    [1, -1].forEach((s, n) => {
      put(n, s * tail[0], tail[1] + 0.02, tail[2], 0.24, 0.05, body.broken[n]!);
      put(2 + n, s * tail[0], tail[1] - 0.035, tail[2], 0.18, 0.03, body.broken[n]!);
      put(4 + n, s * nose[0], nose[1] - 0.045, nose[2], 0.18, 0.022, body.broken[2 + n]!);
    });
    const dead = car.ride.burnt;
    const hazards = !dead && (car.state === 'loose' || car.state === 'wrecked');
    const on = (this.time + i * 0.13) % 0.8 < 0.42;
    const left = on && (hazards || car.blinker > 0);
    const right = on && (hazards || car.blinker < 0);
    const braking = car.braking && !dead;
    const now = (braking ? 1 : 0) + (left ? 2 : 0) + (right ? 4 : 0) + (dead ? 8 : 0);
    if (now === this.lit[i]) return;
    this.lit[i] = now;
    const set = (n: number, color: Color) => this.lamps.setColorAt(i * LAMPS + n, dead ? OFF : color);
    set(0, BRAKE[braking ? 1 : 0]);
    set(1, BRAKE[braking ? 1 : 0]);
    for (const n of [2, 4]) set(n, FLASH[left ? 1 : 0]);
    for (const n of [3, 5]) set(n, FLASH[right ? 1 : 0]);
    this.lamps.instanceColor!.needsUpdate = true;
  }
}

const UP = new Vector3(0, 1, 0);
const SIDE = new Vector3(1, 0, 0);
const AHEAD = new Vector3(0, 0, 1);
