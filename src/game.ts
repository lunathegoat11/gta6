import RAPIER from '@dimforge/rapier3d-compat';
import {
  Color, CylinderGeometry, DirectionalLight, Fog, HemisphereLight, Mesh, MeshBasicMaterial, PCFShadowMap, PerspectiveCamera,
  Quaternion, Scene, Vector3, WebGLRenderer,
} from 'three';
import { CrashFeel } from './core/crashFeel';
import { ChaseCamera, FlyCamera, FollowCamera } from './core/cameras';
import { FpsCounter } from './core/fpsCounter';
import { Input } from './core/input';
import { DROP, MEET, Mission } from './mission/mission';
import { TICK, createWorld, groups } from './core/physics';
import { Blood } from './effects/blood';
import { CrashEffects } from './effects/crashEffects';
import { Figure } from './player/figure';
import { loadRig, RiggedFigure, type RigAssets } from './player/rigged';
import { PLAYER_LOOK, strangerLook } from './people/looks';
import type { Command, Player } from './player/player';
import { Simulation } from './simulation';
import { SignalLights } from './traffic/signalLights';
import { TrafficModel } from './traffic/trafficModel';
import { addHud } from './ui/hud';
import { RIDE, type Pedals } from './vehicle/car';
import { Garage, streetReflection } from './vehicle/carBody';
import { CarModel } from './vehicle/carModel';
import { SkidMarks } from './vehicle/skidMarks';
import { createBlock } from './world/block';
import { SOLID } from './world/solids';

const SEED = 1987;
const MAX_PIXEL_RATIO = 1.5; // full Retina (2x) nearly doubles the pixels to fill
const SPAWN = new Vector3(62, 0.2, 25.4);
const FACING_WEST = Math.PI / 2;
/** Metres from the camera within which other people are drawn as full rigs. Farther off they are the cheap figure. */
const RIG_RANGE = 10;
const CAR_SPAWN = { x: 61, z: 29.4, heading: Math.PI / 2 }; // at the curb, nose toward the avenue
const STOPPED = 3; // metres per second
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
  const sim = new Simulation(world, block, { spawn: SPAWN, car: CAR_SPAWN }, { meshes: block.looseMeshes });
  const { props, player, car, traffic, people } = sim;
  const garage = new Garage(streetReflection(renderer));
  let figure: Figure | RiggedFigure = new Figure(FACING_WEST + Math.PI, PLAYER_LOOK);
  /** One drawn figure for each look, made when first needed and handed to whoever wears it. */
  // Near people get the rigged body; far ones the cheap drawn figure. Each person keeps one of each per look.
  const looksOf = [...people.all, ...sim.crowd.all].map(() => new Map<object, Figure | RiggedFigure>());
  const drawnOf = [...people.all, ...sim.crowd.all].map(() => new Map<object, Figure | RiggedFigure>());
  const trafficModel = new TrafficModel(traffic.cars, garage);
  const signalLights = new SignalLights(block.lampMesh, props.all, traffic.signals);
  const carModel = new CarModel(garage);
  const skidMarks = new SkidMarks();
  const effects = new CrashEffects();
  const feel = new CrashFeel();
  // The player's body is a rigged Mixamo character once its files load; until then the drawn figure stays.
  let rig: RigAssets | null = null;
  loadRig().then((loaded) => {
    rig = loaded;
    const body = new RiggedFigure(loaded, FACING_WEST + Math.PI, PLAYER_LOOK);
    scene.remove(figure.root, figure.shadow);
    figure = body;
    scene.add(body.root, body.shadow);
  }).catch(() => { /* keep the drawn figure */ });
  const blood = new Blood();
  scene.add(figure.root, figure.shadow, garage.group, carModel.root, carModel.shadow, skidMarks.mesh, effects.group, trafficModel.group, blood.mesh);

  // The mission: a contact on the sidewalk and a drop-off, both marked with a glowing ring.
  const mission = new Mission();
  const marker = (at: { x: number; z: number }, color: number): Mesh => {
    const ring = new Mesh(
      new CylinderGeometry(1.4, 1.4, 4, 16, 1, true),
      new MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false }),
    );
    ring.position.set(at.x, 2, at.z);
    return ring;
  };
  const meetRing = marker(MEET, 0xf4c430);
  const dropRing = marker(DROP, 0x4fc3f7);
  scene.add(meetRing, dropRing);
  let shownPhase = '';

  const camera = new PerspectiveCamera(62, 1, 0.15, 500);
  root.replaceChildren(renderer.domElement);
  const input = new Input(renderer.domElement);
  const follow = new FollowCamera(camera, world, FACING_WEST);
  const chase = new ChaseCamera(camera, world);
  const fly = new FlyCamera(camera);
  const counter = new FpsCounter(root, renderer);
  const hud = addHud(root);
  let flying = false;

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
  const downRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  const nose = new Vector3();
  const middle = new Vector3();
  let unspent = 0;
  let sinceShadows = 0;

  const groundBelow = (at: Vector3, lift: number): number => {
    downRay.origin = { x: at.x, y: at.y + lift, z: at.z };
    const hit = world.castRay(downRay, 20, true, undefined, groups(0xffff, SOLID));
    return hit ? at.y + lift - hit.timeOfImpact : at.y;
  };

  /** Changes of seat can come from the player or from an explosion, so views follow what the simulation says. */
  let wasDriving = false;
  const followSeat = () => {
    if (sim.driving === wasDriving) return;
    wasDriving = sim.driving;
    if (sim.driving) chase.start(car);
    else follow.reset(car.heading + Math.PI);
    if (!flying) hud.setMode(sim.driving ? 'drive' : 'walk');
  };

  const getOut = () => {
    const how = sim.leave();
    if (how === 'blocked') hud.flash('No room to get out here');
    if (how === 'bailed') feel.hit(3 + car.velocity.length() * 0.25);
  };

  const readControls = () => {
    const { right, forward } = input;
    const active = !flying;
    pedals.throttle = active ? forward : 0;
    pedals.steer = active ? -right : 0;
    pedals.handbrake = active && input.down('Space');

    const scale = active && !sim.driving ? 1 / Math.max(1, Math.hypot(right, forward)) : 0;
    const sin = Math.sin(follow.yaw);
    const cos = Math.cos(follow.yaw);
    command.x = (right * cos - forward * sin) * scale;
    command.z = (-right * sin - forward * cos) * scale;
    command.run = input.fast;
    if (active && !sim.driving && input.takePress('Space')) player.jump();
  };

  const drawPerson = (f: Figure | RiggedFigure, who: Player, blend: number, dt: number) => {
    drawn.lerpVectors(who.previous, who.feet, blend);
    if (who.posture === 'up') return f.update(who, drawn, groundBelow(drawn, 0.5), dt);
    drawnTurn.slerpQuaternions(who.previousRotation, who.rotation, blend);
    f.updateDown(who, drawn, drawnTurn, groundBelow(drawn, 0.5), dt);
  };

  const update = (dt: number) => {
    if (input.takePress('KeyH')) hud.toggleHelp();
    if (input.takePress('KeyF')) {
      flying = !flying;
      hud.setMode(flying ? 'fly' : sim.driving ? 'drive' : 'walk');
      if (flying) fly.start();
    }
    const near = sim.carInReach();
    if (!flying && input.takePress('KeyE')) {
      if (!sim.driving && mission.talk()) { /* the text box opens on the phase change below */ }
      else if (sim.driving) getOut();
      else sim.enter(pedals);
    }
    if (mission.phase === 'talk') {
      if (input.takePress('Digit1')) mission.pick(0);
      else if (input.takePress('Digit2')) mission.pick(1);
    }
    if ((mission.phase === 'won' || mission.phase === 'failed') && input.takePress('Enter')) mission.again();
    if (mission.phase !== shownPhase) {
      shownPhase = mission.phase;
      hud.setDialogue(mission.dialogue);
    }
    meetRing.visible = mission.phase === 'meet';
    dropRing.visible = mission.phase === 'drive';
    hud.setObjective(mission.objective);
    if (!flying && sim.driving && input.takePress('KeyR')) {
      if (car.ride.burning || car.ride.burnt) hud.flash('Too late to repair this one');
      else if (car.velocity.length() < STOPPED) car.setUpright();
      else hud.flash('Stop first to repair the car');
    }
    if (!flying && input.takePress('KeyT')) {
      sim.reset();
      effects.stopWater();
    }
    const { driving } = sim;
    const stuck = driving && car.upsideDown && car.velocity.length() < STOPPED && !car.ride.burnt;
    const door = near && (near.ride.occupant ? 'E  Steal this car' : 'E  Get in');
    const talk = mission.phase === 'meet' && mission.wait && !driving ? 'E  Talk to Dana' : '';
    hud.setPrompt(flying ? '' : talk || door || (stuck ? 'R  Flip the car back' : ''));
    hud.setWarning(driving && car.ride.burning ? `On fire! Get out: ${Math.ceil(car.ride.fuse)}` : '');
    if (!flying && !driving) follow.turn(input);
    readControls();

    // Physics always advances in equal ticks, whatever the frame rate.
    unspent += dt * feel.timeScale(dt);
    while (unspent >= TICK) {
      sim.tick(command, pedals);
      mission.tick({
        playerX: player.feet.x, playerZ: player.feet.z, inCar: sim.driving, carX: car.position.x, carZ: car.position.z,
        carSpeed: car.speed, carBurning: car.ride.burning, stars: sim.police.stars,
      });
      if (sim.struckBy) feel.hit(4 + sim.struckBy.length() * 0.5);
      for (const spill of sim.spills) blood.splat(spill.at, spill.size);
      for (const { at, ride } of sim.blasts) {
        effects.explode(at, ride.color, groundBelow(at, 0.5));
        feel.hit(20 * Math.max(0, 1 - at.distanceTo(camera.position) / 70));
      }
      if (player.posture === 'down' && player.tumble.velocity.length() > 3 && player.tumble.velocity.y < 1) {
        effects.slide(player.feet, player.tumble.velocity);
      }
      skidMarks.record(car);
      for (const knock of props.knocks) {
        effects.knock(knock, car);
        if (sim.driving) feel.hit(knock.feel);
      }
      for (const impact of car.impacts) {
        effects.hit(impact, car.velocity, car.ride.color, groundBelow(impact.point, 0.1));
        carModel.crumple(impact, car);
        if (sim.driving) feel.hit(impact.strength);
      }
      for (const crash of traffic.crashes) {
        trafficModel.crumple(crash);
        // The player's own crashes already have effects.
        if (crash.point.distanceTo(car.position) < 5 && car.impacts.length > 0) continue;
        effects.hit(crash, crash.velocity, crash.car.ride.color, groundBelow(crash.point, 0.1));
      }
      unspent -= TICK;
    }
    followSeat();
    const blend = unspent / TICK;
    carAt.lerpVectors(car.previousPosition, car.position, blend);
    carTurn.slerpQuaternions(car.previousRotation, car.rotation, blend);
    props.draw(blend);
    trafficModel.update(blend, camera.position, dt);
    signalLights.update();
    traffic.tidy(camera, dt);
    people.tidy(camera);
    const road = groundBelow(carAt, 0.2);
    carModel.update(car, carAt, carTurn, road, dt);
    garage.sweep();
    middle.set(0, -0.1, 0).applyQuaternion(carTurn).add(carAt);
    effects.burn(car.ride, nose.set(0, 0.25, car.halfLength - 0.7).applyQuaternion(carTurn).add(carAt), middle, car.velocity, road, camera.position, dt);
    for (const c of traffic.cars) {
      if (c.health > 0.6 && !c.ride.burning) continue;
      middle.set(0, 0.6, 0).applyQuaternion(c.rotation).add(c.position);
      nose.set(0, RIDE + 0.25, c.halfLength - 0.7).applyQuaternion(c.rotation).add(c.position);
      effects.burn(c.ride, nose, middle, c.velocity, 0, camera.position, dt);
    }
    effects.update(car, road, dt);
    if (props.shadowsStale && ++sinceShadows >= SHADOW_EVERY) {
      renderer.shadowMap.needsUpdate = true;
      props.shadowsStale = false;
      sinceShadows = 0;
    }
    if (!sim.driving) drawPerson(figure, player, blend, dt);
    figure.shadow.visible = !sim.driving;
    [...people.all, ...sim.crowd.all].forEach((p, i) => {
      const rigs = looksOf[i]!;
      const drawn = drawnOf[i]!;
      for (const f of [...rigs.values(), ...drawn.values()]) f.root.visible = f.shadow.visible = false;
      if (!p.active) return;
      const look = strangerLook(p.face);
      const near = rig !== null && p.body.feet.distanceTo(camera.position) < RIG_RANGE;
      const store = near ? rigs : drawn;
      let f = store.get(look);
      if (!f) {
        store.set(look, (f = near && rig ? new RiggedFigure(rig, 0, look) : new Figure(0, look)));
        scene.add(f.root, f.shadow);
      }
      f.root.visible = f.shadow.visible = true;
      drawPerson(f, p.body, blend, dt);
    });
    hud.setSpeed(sim.driving ? car.speed : null);
    hud.setHealth(car.health, player.health);
    hud.setOut(player.posture === 'out' && !sim.driving);
    hud.setWanted(sim.police.stars);

    let fov = 62;
    if (flying) {
      fly.update(input, dt);
      figure.root.visible = !sim.driving;
    } else if (sim.driving) {
      chase.follow(car, carAt, input, dt);
      figure.root.visible = false;
      fov = chase.fov;
    } else {
      // Pressed against a wall the camera ends up inside the head, so hide the body.
      figure.root.visible = follow.follow(drawn.lerpVectors(player.previous, player.feet, blend), dt) > 0.7;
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

  if (import.meta.env.DEV) Object.assign(window, { game: { sim, traffic, car, player, props, people, camera, scene, renderer, pedals, mission, blood, garage } });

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
