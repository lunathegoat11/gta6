import RAPIER from '@dimforge/rapier3d-compat';
import {
  Color, DirectionalLight, Fog, HemisphereLight, PCFShadowMap, PerspectiveCamera, Quaternion, Scene, Vector3, WebGLRenderer,
} from 'three';
import { CrashFeel } from './core/crashFeel';
import { ChaseCamera, FlyCamera, FollowCamera } from './core/cameras';
import { FpsCounter } from './core/fpsCounter';
import { Input } from './core/input';
import { TICK, createWorld, groups } from './core/physics';
import { CrashEffects } from './effects/crashEffects';
import { Figure } from './player/figure';
import { Player, type Command } from './player/player';
import { SignalLights } from './traffic/signalLights';
import { Traffic } from './traffic/traffic';
import { TrafficModel } from './traffic/trafficModel';
import { addHud } from './ui/hud';
import { Car, ROLLING, type Pedals } from './vehicle/car';
import { CarModel } from './vehicle/carModel';
import { SkidMarks } from './vehicle/skidMarks';
import { createBlock } from './world/block';
import { Props } from './world/props';
import { SOLID } from './world/solids';

const SEED = 1987;
const MAX_PIXEL_RATIO = 1.5; // full Retina (2x) nearly doubles the pixels to fill
const SPAWN = new Vector3(62, 0.2, 25.4);
const FACING_WEST = Math.PI / 2;
const CAR_SPAWN = { x: 61, z: 29.4, heading: Math.PI / 2 }; // at the curb, nose toward the avenue
const DOOR_REACH = 1.9; // how close to the car's side you must be to get in
const EXIT_SPEED = 3; // faster than this, getting out means bailing out
const SHADOW_EVERY = 3; // frames between shadow redraws while something is tumbling

export async function startGame(root: HTMLElement): Promise<void> {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  // Shadows are redrawn only while knocked-over things are moving.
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
  const props = new Props(world, block.props, block.looseMeshes);
  const player = new Player(world, SPAWN);
  const figure = new Figure(FACING_WEST + Math.PI);
  const car = new Car(world, CAR_SPAWN.x, CAR_SPAWN.z, CAR_SPAWN.heading);
  const traffic = new Traffic(world, player, car, props);
  const trafficModel = new TrafficModel(traffic.cars);
  const signalLights = new SignalLights(block.lampMesh, props.all, traffic.signals);
  const carModel = new CarModel();
  const skidMarks = new SkidMarks();
  const effects = new CrashEffects();
  const feel = new CrashFeel();
  scene.add(figure.root, figure.shadow, carModel.root, carModel.shadow, skidMarks.mesh, effects.group, trafficModel.group);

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
  const drawnTurn = new Quaternion();
  const carAt = new Vector3();
  const carTurn = new Quaternion();
  const offset = new Vector3();
  const downRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  const nose = new Vector3();
  let unspent = 0;
  let sinceShadows = 0;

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
    const spot = car.findExit(player.shape, player.centreHeight);
    if (!spot) return hud.flash('No room to get out here');
    driving = false;
    if (car.velocity.length() > EXIT_SPEED) {
      // Thrown clear to the side; the car rolls on without a driver.
      car.driver = ROLLING;
      const jump = offset.copy(spot).sub(car.position).setY(0).normalize().multiplyScalar(2.6);
      jump.addScaledVector(car.velocity, 0.92).setY(Math.max(1.6, car.velocity.y));
      player.bailOut(spot, jump);
      feel.hit(3 + car.velocity.length() * 0.25);
    } else {
      car.driver = null;
      player.placeAt(spot);
    }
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
    const nearCar = !driving && player.posture === 'up' && distanceToCar() < DOOR_REACH && Math.abs(player.feet.y - car.position.y) < 1.6;
    if (!flying && input.takePress('KeyE')) {
      if (driving) getOut();
      else if (nearCar) getIn();
    }
    if (!flying && driving && input.takePress('KeyR')) {
      if (car.velocity.length() < EXIT_SPEED) {
        car.setUpright();
        carModel.repair();
      } else hud.flash('Stop first to repair the car');
    }
    if (!flying && input.takePress('KeyT')) {
      // On foot, the car comes back to the curb too, unless the player is standing there.
      if (!driving && Math.hypot(player.feet.x - CAR_SPAWN.x, player.feet.z - CAR_SPAWN.z) > 3) {
        car.driver = null;
        car.placeAt(CAR_SPAWN.x, 1, CAR_SPAWN.z, CAR_SPAWN.heading);
        carModel.repair();
      }
      traffic.reset();
      props.reset(driving ? [car.position] : [car.position, player.feet]);
      effects.stopWater();
    }
    const stuck = driving && car.upsideDown && car.velocity.length() < EXIT_SPEED;
    hud.setPrompt(flying ? '' : nearCar ? 'E  Get in' : stuck ? 'R  Flip the car back' : '');
    if (!flying && !driving) follow.turn(input);
    readControls();

    // Physics always advances in equal ticks, whatever the frame rate.
    unspent += dt * feel.timeScale(dt);
    while (unspent >= TICK) {
      if (!driving) player.tick(command);
      player.recover();
      if (car.driver === ROLLING && car.velocity.length() < 1) car.driver = null;
      car.tick();
      props.tick(car);
      traffic.tick(driving);
      const runner = driving || player.posture === 'down' || player.posture === 'out' ? null : traffic.hitting(player);
      if (runner) {
        player.struck(runner.velocity);
        feel.hit(4 + runner.velocity.length() * 0.5);
      }
      world.step();
      car.read();
      props.read();
      traffic.read();
      if (player.posture === 'down' && player.tumble.velocity.length() > 3 && player.tumble.velocity.y < 1) {
        effects.slide(player.feet, player.tumble.velocity);
      }
      skidMarks.record(car);
      for (const knock of props.knocks) {
        effects.knock(knock, car);
        if (driving) feel.hit(knock.feel);
      }
      for (const impact of car.impacts) {
        effects.hit(impact, car, groundBelow(impact.point, 0.1));
        carModel.crumple(impact, car);
        if (driving) feel.hit(impact.strength);
      }
      for (const crash of traffic.crashes) {
        // The player's own crashes already have effects.
        if (crash.point.distanceTo(car.position) < 5 && car.impacts.length > 0) continue;
        effects.hit(crash, crash, groundBelow(crash.point, 0.1));
      }
      unspent -= TICK;
    }
    const blend = unspent / TICK;
    carAt.lerpVectors(car.previousPosition, car.position, blend);
    carTurn.slerpQuaternions(car.previousRotation, car.rotation, blend);
    props.draw(blend);
    trafficModel.update(blend, dt);
    signalLights.update();
    traffic.tidy(camera, dt);
    const road = groundBelow(carAt, 0.2);
    carModel.update(car, carAt, carTurn, road, dt);
    effects.update(car, nose.set(0, 0.3, 1.5).applyQuaternion(carTurn).add(carAt), road, dt);
    if (props.shadowsStale && ++sinceShadows >= SHADOW_EVERY) {
      renderer.shadowMap.needsUpdate = true;
      props.shadowsStale = false;
      sinceShadows = 0;
    }
    drawn.lerpVectors(player.previous, player.feet, blend);
    if (!driving && player.posture === 'up') figure.update(player, drawn, groundBelow(drawn, 0.5), dt);
    else if (!driving) {
      drawnTurn.slerpQuaternions(player.previousRotation, player.rotation, blend);
      figure.updateDown(player, drawn, drawnTurn, groundBelow(drawn, 0.5), dt);
    }
    figure.shadow.visible = !driving;
    hud.setSpeed(driving ? car.speed : null);
    hud.setHealth(car.health, player.health);
    hud.setOut(player.posture === 'out' && !driving);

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
    if (!flying) {
      feel.apply(camera, dt);
      fov += feel.kick;
    }
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    input.endFrame();
  };

  if (import.meta.env.DEV) Object.assign(window, { game: { traffic, car, player, props, camera, scene, renderer, getIn, getOut } });

  // Built now, or the first crash would stutter while the graphics card compiles its effects.
  await renderer.compileAsync(scene, camera);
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
