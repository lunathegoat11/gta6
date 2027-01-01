import {
  BoxGeometry, Euler, Group, MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, Vector3,
} from 'three';
import { wheelShape } from './bodywork';
import { RIDE, WHEEL_RADIUS, type Car, type Impact } from './car';
import type { CarBody, Garage } from './carBody';
import { softRectangle } from './shapes';

/** Draws the car the player drives, whichever that is: wheels, lean, brake lights and dents. */
export class CarModel {
  readonly root = new Group();
  readonly shadow: Mesh;
  private hubs: Group[] = [];
  private tires: Mesh[] = [];
  private lamps: Mesh[];
  private tail = new MeshBasicMaterial({ color: 0x6b1712 });
  private spin = [0, 0, 0, 0];
  private roll = 0;
  private pitch = 0;
  private up = new Vector3();
  private flat = new Quaternion();
  private lean = new Quaternion();
  private tilt = new Euler();

  constructor(private garage: Garage) {
    const tire = wheelShape(WHEEL_RADIUS);
    const rubber = new MeshStandardMaterial({ vertexColors: true });
    for (let i = 0; i < 4; i++) {
      const hub = new Group();
      const mesh = new Mesh(tire, rubber);
      hub.add(mesh);
      this.root.add(hub);
      this.hubs.push(hub);
      this.tires.push(mesh);
    }
    this.lamps = [0, 1].map(() => new Mesh(new BoxGeometry(0.26, 0.06, 0.07), this.tail));
    this.shadow = new Mesh(
      new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ map: softRectangle(), transparent: true, depthWrite: false }),
    );
  }

  /** Bends the bodywork where it was hit. */
  crumple(impact: Impact, car: Car): void {
    this.flat.copy(car.rotation).invert();
    const point = this.up.copy(impact.point).sub(car.position).applyQuaternion(this.flat);
    point.y += RIDE;
    this.garage.bodyOf(car.ride).crumple(
      point, new Vector3().copy(impact.direction).applyQuaternion(this.flat), impact.strength, impact.spread, impact.before,
    );
  }

  /** at and turn are smoothed between physics ticks; ground is the height below the car. */
  update(car: Car, at: Vector3, turn: Quaternion, ground: number, dt: number): void {
    this.root.position.copy(at);
    this.root.quaternion.copy(turn);

    // The springs lean the body a little; this exaggerates it so weight shifts are easy to read.
    const settled = car.wheelsDown > 2 ? 1 : 0;
    this.roll = MathUtils.damp(this.roll, MathUtils.clamp(car.sideForce * 0.0062, -0.1, 0.1) * settled, 8, dt);
    this.pitch = MathUtils.damp(this.pitch, MathUtils.clamp(-car.pushForce * 0.0052, -0.06, 0.06) * settled, 8, dt);
    this.lean.setFromEuler(this.tilt.set(this.pitch, 0, this.roll)).premultiply(turn);
    const body = this.garage.bodyOf(car.ride);
    body.root.quaternion.copy(this.lean);
    body.root.position.copy(this.up.set(0, -RIDE, 0).applyQuaternion(this.lean)).add(at);
    body.update();
    body.near = true;
    this.placeLamps(body);

    car.wheels.forEach((w, i) => {
      const length = car.vehicle.wheelSuspensionLength(i) ?? 0.2;
      const hub = this.hubs[i]!;
      hub.position.set(w.x, MathUtils.damp(hub.position.y, -0.17 - length, 30, dt), w.z);
      const bent = body.askew(i);
      const side = i % 2 ? -1 : 1;
      hub.position.z -= (w.front ? 1 : -1) * bent * 0.13;
      hub.rotation.set(0, (w.front ? car.steering : 0) - side * bent * 0.34, side * bent * 0.2, 'YXZ');
      // The rear wheels stop when locked and race when spun up.
      const surface = w.front ? car.speed : car.rearSpin;
      this.spin[i] = (this.spin[i]! + (surface / WHEEL_RADIUS) * dt) % (Math.PI * 2);
      this.tires[i]!.rotation.x = this.spin[i]!;
    });
    this.tail.color.setHex(car.ride.burnt ? 0x120c0a : car.braking ? 0xff3322 : 0x6b1712);

    this.up.set(0, 1, 0);
    this.flat.setFromAxisAngle(this.up, car.heading);
    this.shadow.quaternion.copy(this.flat);
    this.shadow.position.set(at.x, ground + 0.03, at.z);
    this.shadow.scale.set(car.halfWidth * 3, 1, car.halfLength * 2.46);
    (this.shadow.material as MeshBasicMaterial).opacity = 0.75 / (1 + Math.max(0, at.y - ground - RIDE) * 1.5);
  }

  private placeLamps(body: CarBody): void {
    const [x, y, z] = body.work.tail;
    this.lamps.forEach((lamp, i) => {
      if (lamp.parent !== body.root) body.root.add(lamp);
      lamp.position.set(i ? -x : x, y, z);
      lamp.visible = !body.broken[i];
    });
  }
}
