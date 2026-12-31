import RAPIER from '@dimforge/rapier3d-compat';
import {
  Color, DirectionalLight, Fog, HemisphereLight, PCFShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer,
} from 'three';
import { FlyCamera, FollowCamera } from './core/cameras';
import { FpsCounter } from './core/fpsCounter';
import { Input } from './core/input';
import { TICK, createWorld, groups } from './core/physics';
import { Figure } from './player/figure';
import { Player, type Command } from './player/player';
import { createBlock } from './world/block';
import { SOLID } from './world/solids';

const SEED = 1987;
const MAX_PIXEL_RATIO = 1.5; // full Retina (2x) nearly doubles the pixels to fill
const SPAWN = new Vector3(62, 0.2, 25.4);
const FACING_WEST = Math.PI / 2;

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
  scene.add(figure.root, figure.shadow);

  const camera = new PerspectiveCamera(62, 1, 0.15, 500);
  root.replaceChildren(renderer.domElement);
  const input = new Input(renderer.domElement);
  const follow = new FollowCamera(camera, world, FACING_WEST);
  const fly = new FlyCamera(camera);
  const counter = new FpsCounter(root, renderer);
  const help = addHelp(root);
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
  const drawn = new Vector3();
  const downRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  let unspent = 0;

  const readCommand = () => {
    const { right, forward } = input;
    const scale = flying ? 0 : 1 / Math.max(1, Math.hypot(right, forward));
    const sin = Math.sin(follow.yaw);
    const cos = Math.cos(follow.yaw);
    command.x = (right * cos - forward * sin) * scale;
    command.z = (-right * sin - forward * cos) * scale;
    command.run = input.fast;
    if (!flying && input.takePress('Space')) player.jump();
  };

  const update = (dt: number) => {
    if (input.takePress('KeyH')) help.toggle();
    if (input.takePress('KeyF')) {
      flying = !flying;
      help.setFlying(flying);
      if (flying) fly.start();
    }
    if (!flying) follow.turn(input);
    readCommand();

    // Physics always advances in equal ticks, whatever the frame rate.
    unspent += dt;
    while (unspent >= TICK) {
      player.tick(command);
      world.step();
      unspent -= TICK;
    }
    drawn.lerpVectors(player.previous, player.feet, unspent / TICK);

    downRay.origin = { x: drawn.x, y: drawn.y + 0.5, z: drawn.z };
    const below = world.castRay(downRay, 20, true, undefined, groups(0xffff, SOLID));
    figure.update(player, drawn, below ? drawn.y + 0.5 - below.timeOfImpact : drawn.y, dt);

    if (flying) {
      fly.update(input, dt);
      figure.root.visible = true;
    } else {
      // Pressed against a wall the camera ends up inside the head, so hide the body.
      figure.root.visible = follow.follow(drawn, dt) > 0.7;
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

function addHelp(root: HTMLElement) {
  const el = document.createElement('div');
  el.className = 'hud help';
  root.append(el);
  const list = (items: [string, string][]) =>
    items.map(([key, what]) => `<span><kbd>${key}</kbd> ${what}</span>`).join('');
  const setFlying = (flying: boolean) => {
    el.innerHTML = list(
      flying
        ? [['Mouse', 'look'], ['W A S D', 'fly'], ['E', 'up'], ['Q', 'down'], ['Shift', 'faster'],
           ['Scroll', 'speed'], ['F', 'back to walking'], ['H', 'hide']]
        : [['Click', 'to look with the mouse, or drag'], ['W A S D', 'walk'], ['Shift', 'run'], ['Space', 'jump'],
           ['Scroll', 'zoom'], ['F', 'fly camera'], ['Esc', 'free the mouse'], ['H', 'hide']],
    );
  };
  setFlying(false);
  return { setFlying, toggle: () => (el.hidden = !el.hidden) };
}
