import { Vector3, type Camera, type InstancedMesh, type Mesh, type Object3D, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three';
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
  const run = async (name: string, frames = 60) => {
    for (let i = 0; i < 20; i++) await frame();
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

  for (const ratio of [1.35, 2, 2.5]) {
    sharp(ratio);
    wait = false;
    await run(`free x${ratio}`);
    wait = true;
    await run(`wait x${ratio}`);
  }
  sharp(2);

  const without = async (name: string, off: () => () => void) => {
    const back = off();
    await run(`without ${name}`);
    back();
  };
  const hide = (test: (o: Object3D) => boolean) => () => {
    const gone: Object3D[] = [];
    scene.traverse((o) => { if (o.visible && test(o)) gone.push(o); });
    for (const o of gone) o.layers.set(5);
    return () => { for (const o of gone) o.layers.set(0); };
  };
  const named = (o: Object3D) => { const m = (o as Mesh).material; return (o as Mesh).isMesh && m && !Array.isArray(m) ? m.name || m.type : ''; };
  await run('all');
  await without('lamps', () => {
    const lamps: Object3D[] = [];
    scene.traverse((o) => { if ((o as unknown as { isPointLight?: boolean }).isPointLight || (o as unknown as { isSpotLight?: boolean }).isSpotLight) lamps.push(o); });
    for (const l of lamps) l.visible = false;
    return () => { for (const l of lamps) l.visible = true; };
  });
  await without('shadow lookups', () => {
    const had: Mesh[] = [];
    scene.traverse((o) => { if ((o as Mesh).isMesh && o.receiveShadow) had.push(o as Mesh); });
    for (const o of had) o.receiveShadow = false;
    return () => { for (const o of had) o.receiveShadow = true; };
  });
  await without('shadow drawing', () => { renderer.shadowMap.autoUpdate = false; return () => { renderer.shadowMap.autoUpdate = true; }; });
  await without('leaves', hide((o) => named(o) === 'ct_leaves'));
  await without('people', hide((o) => !!(o as unknown as { isSkinnedMesh?: boolean }).isSkinnedMesh));
  await without('copies', hide((o) => !!(o as InstancedMesh).isInstancedMesh));
  await without('everything', hide((o) => !!(o as Mesh).isMesh));

  // What the phone really shows while going through the city.
  wait = false;
  for (const ratio of [2]) {
    sharp(ratio);
    for (const [name, x, z] of [['home', 20, 25], ['north', -20, -92], ['west', -100, 24], ['river', 264, 10]] as const) {
      place(x, z);
      for (let i = 0; i < 150; i++) await frame();
      await run(`${name} x${ratio}`, 150);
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
  for (let i = 0; i < 900; i++) {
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
