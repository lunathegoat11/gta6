import RAPIER from '@dimforge/rapier3d-compat';
import {
  Color, DirectionalLight, Fog, HemisphereLight, PCFShadowMap, PerspectiveCamera, Quaternion, Scene, Vector3, WebGLRenderer,
} from 'three';
import { ChaseCamera, FlyCamera, FollowCamera } from './core/cameras';
import { FpsCounter } from './core/fpsCounter';
import { Input } from './core/input';
import { TICK, createWorld, groups } from './core/physics';
import { Figure } from './player/figure';
import { Player, type Command } from './player/player';
import { addHud } from './ui/hud';
import { Car, type Pedals } from './vehicle/car';
import { CarModel } from './vehicle/carModel';
import { SkidMarks } from './vehicle/skidMarks';
import { createBlock } from './world/block';
import { SOLID } from './world/solids';

const SEED = 1987;
const MAX_PIXEL_RATIO = 1.5; // full Retina (2x) nearly doubles the pixels to fill
const SPAWN = new Vector3(62, 0.2, 25.4);
const FACING_WEST = Math.PI / 2;
const CAR_SPAWN = { x: 61, z: 29.4, heading: Math.PI / 2 }; // at the curb, nose toward the avenue
const DOOR_REACH = 1.9; // how close to the car's side you must be to get in
const EXIT_SPEED = 3;

export async function startGame(root: HTMLElement): Promise<void> {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  // The city doesn't move, so its shadows are drawn once instead of every frame.
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const sky = new Color(0xb4cde0);
  const scene = new Scene();
  scene.background = sky;
  scene.fog = new Fog(sky, 110, 380);
  scene.add(new HemisphereLight(0xcfe2f5, 0x77706a, 1.9));

  const sun = new DirectionalLight(0xffe7c4, 3);
  sun.position.set(75, 120, 90);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.normalBias = 0.12;
  Object.assign(sun.shadow.camera, { left: -115, right: 115, top: 95, bottom: -95, near: 10, far: 330 });
  const block = createBlock(SEED);
  scene.add(sun, block.group);

  const world = await createWorld(block.solids);
  const player = new Player(world, SPAWN);
  const figure = new Figure(FACING_WEST + Math.PI);
  const car = new Car(world, CAR_SPAWN.x, CAR_SPAWN.z, CAR_SPAWN.heading);
  const carModel = new CarModel();
  const skidMarks = new SkidMarks();
  scene.add(figure.root, figure.shadow, carModel.root, carModel.shadow, skidMarks.mesh);

  const camera = new PerspectiveCamera(62, 1, 0.15, 500);
  root.replaceChildren(renderer.domElement);
  const input = new Input(renderer.domElement);
  const follow = new FollowCamera(camera, world, FACING_WEST);
  const chase = new ChaseCamera(camera, world);
  const fly = new FlyCamera(camera);
  const counter = new FpsCounter(root, renderer);
  const hud = addHud(root);
  let flying = false;
  let driving = false;

  const resize = () => {
    camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', resize);
  resize();

  const command: Command = { x: 0, z: 0, run: false };
  const pedals: Pedals = { throttle: 0, steer: 0, handbrake: false };
  const drawn = new Vector3();
  const carAt = new Vector3();
  const carTurn = new Quaternion();
  const offset = new Vector3();
  const downRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  let unspent = 0;

  const groundBelow = (at: Vector3, lift: number): number => {
    downRay.origin = { x: at.x, y: at.y + lift, z: at.z };
    const hit = world.castRay(downRay, 20, true, undefined, groups(0xffff, SOLID));
    return hit ? at.y + lift - hit.timeOfImpact : at.y;
  };

  /** Distance from the player's feet to the car's body, ignoring height. */
  const distanceToCar = (): number => {
    offset.copy(player.feet).sub(car.position).applyQuaternion(carTurn.copy(car.rotation).invert());
    return Math.hypot(Math.max(0, Math.abs(offset.x) - 0.9), Math.max(0, Math.abs(offset.z) - 2.15));
  };

  const getIn = () => {
    driving = true;
    player.hide();
    car.driver = pedals;
    chase.start(car);
    hud.setMode('drive');
  };

  const getOut = () => {
    if (Math.abs(car.speed) > EXIT_SPEED) return hud.flash('Slow down to get out');
    const spot = car.findExit(player.shape, player.centreHeight);
    if (!spot) return hud.flash('No room to get out here');
    driving = false;
    car.driver = null;
    player.placeAt(spot);
    follow.reset(car.heading + Math.PI);
    hud.setMode('walk');
  };

  const readControls = () => {
    const { right, forward } = input;
    const active = !flying;
    pedals.throttle = active ? forward : 0;
    pedals.steer = active ? -right : 0;
    pedals.handbrake = active && input.down('Space');

    const scale = active && !driving ? 1 / Math.max(1, Math.hypot(right, forward)) : 0;
    const sin = Math.sin(follow.yaw);
    const cos = Math.cos(follow.yaw);
    command.x = (right * cos - forward * sin) * scale;
    command.z = (-right * sin - forward * cos) * scale;
    command.run = input.fast;
    if (active && !driving && input.takePress('Space')) player.jump();
  };

  const update = (dt: number) => {
    if (input.takePress('KeyH')) hud.toggleHelp();
    if (input.takePress('KeyF')) {
      flying = !flying;
      hud.setMode(flying ? 'fly' : driving ? 'drive' : 'walk');
      if (flying) fly.start();
    }
    const nearCar = !driving && distanceToCar() < DOOR_REACH && Math.abs(player.feet.y - car.position.y) < 1.6;
    if (!flying && input.takePress('KeyE')) {
      if (driving) getOut();
      else if (nearCar) getIn();
    }
    if (!flying && driving && input.takePress('KeyR')) {
      if (Math.abs(car.speed) < EXIT_SPEED) car.setUpright();
      else hud.flash('Stop first to reset the car');
    }
    hud.setPrompt(nearCar && !driving && !flying ? 'E  Get in' : '');
    if (!flying && !driving) follow.turn(input);
    readControls();

    // Physics always advances in equal ticks, whatever the frame rate.
    unspent += dt;
    while (unspent >= TICK) {
      if (!driving) player.tick(command);
      car.tick();
      world.step();
      car.read();
      skidMarks.record(car);
      unspent -= TICK;
    }
    const blend = unspent / TICK;
    carAt.lerpVectors(car.previousPosition, car.position, blend);
    carTurn.slerpQuaternions(car.previousRotation, car.rotation, blend);
    carModel.update(car, carAt, carTurn, groundBelow(carAt, 0.2), dt);
    drawn.lerpVectors(player.previous, player.feet, blend);
    if (!driving) figure.update(player, drawn, groundBelow(drawn, 0.5), dt);
    figure.shadow.visible = !driving;
    hud.setSpeed(driving ? car.speed : null);

    let fov = 62;
    if (flying) {
      fly.update(input, dt);
      figure.root.visible = !driving;
    } else if (driving) {
      chase.follow(car, carAt, input, dt);
      figure.root.visible = false;
      fov = chase.fov;
    } else {
      // Pressed against a wall the camera ends up inside the head, so hide the body.
      figure.root.visible = follow.follow(drawn, dt) > 0.7;
    }
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    input.endFrame();
  };

  let last = performance.now();
  document.addEventListener('visibilitychange', () => {
    last = performance.now();
    counter.reset();
  });
  renderer.setAnimationLoop((now: number) => {
    const started = performance.now();
    const frameMs = Math.max(0, now - last);
    last = now;
    update(Math.min(frameMs / 1000, 0.1));
    renderer.render(scene, camera);
    if (frameMs > 0) counter.update(now, frameMs, performance.now() - started);
  });
}
