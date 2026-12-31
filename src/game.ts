import {
  Color, DirectionalLight, Fog, HemisphereLight, PCFShadowMap, PerspectiveCamera, Scene, WebGLRenderer,
} from 'three';
import { FlyCamera } from './core/flyCamera';
import { FpsCounter } from './core/fpsCounter';
import { createBlock } from './world/block';

const SEED = 1987;
const MAX_PIXEL_RATIO = 1.5; // full Retina (2x) nearly doubles the pixels to fill

export function startGame(root: HTMLElement): void {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  // Nothing in this step moves, so shadows are drawn once instead of every frame.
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
  scene.add(sun, createBlock(SEED));

  const camera = new PerspectiveCamera(62, 1, 0.2, 500);
  camera.position.set(100, 15, 58);
  camera.lookAt(35, 13, 4);

  root.replaceChildren(renderer.domElement);
  const fly = new FlyCamera(camera, renderer.domElement);
  const counter = new FpsCounter(root, renderer);
  addHelp(root);

  const resize = () => {
    camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', resize);
  resize();

  let last = performance.now();
  document.addEventListener('visibilitychange', () => {
    last = performance.now();
    counter.reset();
  });
  renderer.setAnimationLoop((now: number) => {
    const started = performance.now();
    const frameMs = Math.max(0, now - last);
    last = now;
    fly.update(Math.min(frameMs / 1000, 0.1));
    renderer.render(scene, camera);
    if (frameMs > 0) counter.update(now, frameMs, performance.now() - started);
  });
}

function addHelp(root: HTMLElement): void {
  const help = document.createElement('div');
  help.className = 'hud help';
  help.innerHTML =
    '<kbd>Click</kbd> then move the mouse to look, or drag &nbsp; <kbd>W A S D</kbd> fly &nbsp; ' +
    '<kbd>E</kbd> up &nbsp; <kbd>Q</kbd> down &nbsp; <kbd>Shift</kbd> faster &nbsp; ' +
    '<kbd>Scroll</kbd> change speed &nbsp; <kbd>Esc</kbd> free the mouse &nbsp; <kbd>H</kbd> hide this';
  root.append(help);
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyH' && !e.repeat && !e.metaKey && !e.ctrlKey) help.hidden = !help.hidden;
  });
}
