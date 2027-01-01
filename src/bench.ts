import { FrontSide, MeshLambertMaterial, MeshStandardMaterial, NoToneMapping, Vector3, type Camera, type Material, type Mesh, type Object3D, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three';
import { host } from './core/device';
import type { Simulation } from './simulation';

/*
 * Finds out where the time goes on a real phone. Only in builds made with `vite build --mode bench`:
 * see ios/bench.sh. Everything is reported to the app, which prints it on the Mac.
 */
interface Game { sim: Simulation; scene: Scene; renderer: WebGLRenderer; camera: PerspectiveCamera; climate: { hour: number; group: Object3D }; settings: { weather: string } }

const say = (what: string, value: unknown) => {
  const line = `BENCH ${what} ${typeof value === 'string' ? value : JSON.stringify(value)}`;
  console.log(line);
  host?.postMessage(line);
};
const round = (v: number) => +v.toFixed(1);
const frame = () => new Promise<number>((done) => requestAnimationFrame(done));
const share = (all: number[], at: number) => round([...all].sort((a, b) => a - b)[Math.min(all.length - 1, Math.floor(all.length * at))] ?? 0);

export async function bench(game: Game): Promise<void> {
  const { renderer, scene, sim } = game;
  const gl = renderer.getContext();
  const draw = renderer.render.bind(renderer);
  const pixel = new Uint8Array(4);
  const size = renderer.setPixelRatio.bind(renderer);
  renderer.setPixelRatio = () => {}; // the game would change it by itself
  let wait = false;
  let submit = 0;
  let whole = 0;
  renderer.render = (s: Object3D, c: Camera) => {
    const t = performance.now();
    draw(s, c);
    const told = performance.now();
    if (s !== scene) return;
    submit = told - t;
    // Reading a pixel back waits until the graphics chip is done with everything.
    if (wait) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    whole = performance.now() - t;
  };
  const sharp = (ratio: number) => {
    size(ratio);
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  const run = async (name: string, frames = 75) => {
    for (let i = 0; i < 30; i++) await frame();
    const [apart, drawn, told]: [number[], number[], number[]] = [[], [], []];
    let last = await frame();
    for (let i = 0; i < frames; i++) {
      const now = await frame();
      apart.push(now - last);
      last = now;
      drawn.push(whole);
      told.push(submit);
    }
    const { calls, triangles } = renderer.info.render;
    say(name, { work: round(Number(document.querySelector('.fps')?.textContent?.match(/CPU ([\d.]+)/)?.[1] ?? 0)), frame: round(apart.reduce((a, b) => a + b) / frames), p95: share(apart, 0.95), worst: share(apart, 1), submit: share(told, 0.5), withGpu: wait ? share(drawn, 0.5) : undefined, calls, tri: round(triangles / 1e6) });
  };
  const place = (x: number, z: number) => sim.player.placeAt(new Vector3(x, 0.3, z));

  say('screen', { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio, agent: navigator.userAgent.slice(0, 90) });
  game.settings.weather = 'clear';
  game.climate.hour = 13;
  let blank = 0;
  let last = await frame();
  for (let i = 0; i < 60; i++) { const n = await frame(); blank += n - last; last = n; }
  say('pace', round(blank / 60));
  for (let i = 0; i < 120; i++) await frame();

  sharp(2);
  for (const on of [false, true]) {
    wait = on;
    await run(`${on ? 'wait' : 'free'} x2`);
  }

  const without = async (name: string, off: () => () => void) => {
    const back = off();
    await run(name);
    back();
  };
  /** Every surface made by the same recipe, changed in the same way. */
  const surfaces = (change: (m: MeshStandardMaterial) => void) => () => {
    const all = new Map<MeshStandardMaterial, MeshStandardMaterial>();
    const keys = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'envMap', 'envMapIntensity', 'side', 'alphaTest', 'transparent', 'onBeforeCompile'] as const;
    scene.traverse((o) => { for (const m of [(o as Mesh).material].flat()) if ((m as MeshStandardMaterial)?.isMeshStandardMaterial && !all.has(m as MeshStandardMaterial)) all.set(m as MeshStandardMaterial, Object.fromEntries(keys.map((k) => [k, (m as MeshStandardMaterial)[k]])) as never); });
    for (const m of all.keys()) { change(m); m.needsUpdate = true; }
    return () => { for (const [m, was] of all) { Object.assign(m, was); m.needsUpdate = true; } };
  };
  const both = (...all: (() => () => void)[]) => () => { const back = all.map((f) => f()); return () => back.forEach((f) => f()); };
  const sky = surfaces((m) => { m.envMap = null; });
  const noSky = both(sky, () => { const was = scene.environment; scene.environment = null; return () => { scene.environment = was; }; });
  const noNormals = surfaces((m) => { m.normalMap = null; });
  const noExtras = surfaces((m) => { m.roughnessMap = m.metalnessMap = m.aoMap = null; });
  const noShadows = () => {
    const had: Object3D[] = [];
    scene.traverse((o) => { if (o.receiveShadow) { o.receiveShadow = false; had.push(o); } });
    return () => { for (const o of had) o.receiveShadow = true; };
  };
  const noLamps = () => {
    const had: Object3D[] = [];
    scene.traverse((o) => { if ((o as { isSpotLight?: boolean }).isSpotLight || (o as { isPointLight?: boolean }).isPointLight) { if (o.visible) had.push(o); o.visible = false; } });
    return () => { for (const o of had) o.visible = true; };
  };
  const instead = (m: Material) => () => { scene.overrideMaterial = m; return () => { scene.overrideMaterial = null; }; };
  const noTone = () => { const was = renderer.toneMapping; renderer.toneMapping = NoToneMapping; return () => { renderer.toneMapping = was; }; };
  const oneSided = surfaces((m) => { m.side = FrontSide; });
  const solid = surfaces((m) => { m.alphaTest = 0; m.transparent = false; });
  wait = false;
  const screen = (ratio: number) => () => { sharp(ratio); return () => sharp(2); };
  const nothing = () => () => {};
  // Twice, because the graphics chip changes its own speed as it goes.
  for (let turn = 0; turn < 2; turn++) {
    for (const [name, off] of [
      ['all', nothing], ['screen 1.5', screen(1.5)], ['screen 1', screen(1)], ['no sky light', noSky], ['no normal maps', noNormals], ['no rough or ao maps', noExtras],
      ['no shadow lookups', noShadows], ['no lamps', noLamps], ['no tone mapping', noTone], ['one sided', oneSided], ['nothing see-through', solid],
      ['no lamps, normal or ao maps', both(noLamps, noNormals, noExtras)], ['all plain standard', instead(new MeshStandardMaterial({ color: 0x888888 }))],
      ['all plain lambert', instead(new MeshLambertMaterial({ color: 0x888888 }))],
    ] as [string, () => () => void][]) await without(name, off);
  }
  say('done', '');
  if (!location.search.includes('long')) return;

  // What the phone really shows while going through the city.
  wait = false;
  for (const ratio of [2]) {
    sharp(ratio);
    for (const [name, x, z] of [['home', 20, 25], ['north', -20, -92], ['west', -100, 24], ['river', 264, 10]] as const) {
      place(x, z);
      for (let i = 0; i < 90; i++) await frame();
      await run(`${name} x${ratio}`, 90);
    }
  }
  // Runs down the street, the way one moves through the city, and names the slow frames.
  sharp(2);
  const late: string[] = [];
  const times: number[] = [];
  last = await frame();
  const programs = () => renderer.info.programs?.length ?? 0;
  let had = programs();
  let textures = renderer.info.memory.textures;
  for (let i = 0; i < 600; i++) {
    place(200 - i * 0.28, 33);
    const now = await frame();
    times.push(now - last);
    if (now - last > 30) late.push(`${i}:${Math.round(now - last)}ms submit ${round(submit)}${programs() > had ? ' newShader' : ''}${renderer.info.memory.textures > textures ? ' newTexture' : ''}`);
    had = programs();
    textures = renderer.info.memory.textures;
    last = now;
  }
  say('moving', { frame: round(times.reduce((a, b) => a + b) / times.length), p95: share(times, 0.95), p99: share(times, 0.99), worst: share(times, 1), over30: late.length });
  say('late', late.slice(0, 40).join(' | '));
  game.climate.hour = 22;
  for (let i = 0; i < 120; i++) await frame();
  await run('night x2');
  say('done', '');
}
