import {
  BoxGeometry, CircleGeometry, Color, ConeGeometry, CylinderGeometry, DirectionalLight, Fog, Group, HemisphereLight, InstancedMesh, MathUtils, Matrix4, Mesh, MeshLambertMaterial,
  PCFShadowMap, PerspectiveCamera, PlaneGeometry, Quaternion, Scene, SphereGeometry, TorusGeometry, Vector3, WebGLRenderer, type BufferGeometry,
} from 'three';
import { host } from '../core/device';
import { Random } from '../world/random';
import './kids.css';

/*
 * Crossroads: drive around a toy town and collect coins. Nothing in here can hurt or be hurt. It shares not a single
 * picture, sound or line of text with the other game; only the numbers of the touch screen go through the same hands.
 */

const KEY = 'crossroads';
const BLOCK = 44;
const ROAD = 12;
const TOWN = 3; // blocks from the middle to the edge
const STEP = BLOCK + ROAD;
const EDGE = TOWN * STEP + ROAD;
const COINS = 12; // in one round
const CARS = [['#ff5b4a', 0], ['#4aa8ff', 0], ['#ffc928', 40], ['#8b5cf6', 90], ['#2fb344', 150], ['#ff8fc7', 230], ['#ffffff', 350], ['#17324d', 500]] as const;

interface Kept { coins: number; total: number; round: number; car: number; owned: number[]; sound: boolean }
const kept: Kept = { coins: 0, total: 0, round: 1, car: 0, owned: [0, 1], sound: true };
try {
  const k = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Kept>;
  for (const n of ['coins', 'total', 'round', 'car'] as const) if (Number.isFinite(k[n])) kept[n] = Math.max(0, k[n]!);
  if (Array.isArray(k.owned)) kept.owned = k.owned.filter((i) => Number.isInteger(i) && CARS[i]);
  if (typeof k.sound === 'boolean') kept.sound = k.sound;
  kept.round = Math.max(1, kept.round);
} catch { /* a fresh start */ }
const keep = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
  } catch { /* not allowed to: it lasts until the app is closed */ }
};

const root = document.querySelector<HTMLDivElement>('#kids')!;
const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFShadowMap;
root.append(renderer.domElement);
const scene = new Scene();
scene.background = new Color(0x9fdcff);
scene.fog = new Fog(0x9fdcff, 90, 240);
const camera = new PerspectiveCamera(58, 1, 0.5, 400);
scene.add(new HemisphereLight(0xffffff, 0x9fd08a, 2.1));
const sun = new DirectionalLight(0xfff3d6, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 1, far: 160 });
scene.add(sun, sun.target);

const rnd = new Random(7);
const paint = (color: number | string) => new MeshLambertMaterial({ color });
/** Things one can't drive through, as boxes seen from above. */
const walls: { x: number; z: number; w: number; d: number }[] = [];
const ramps: { x: number; z: number; turn: number }[] = [];

/** Many copies of one shape, each with its own color. */
class Lot {
  private list: [Matrix4, Color][] = [];
  constructor(private shape: BufferGeometry, private shadow = true) {}
  add(x: number, y: number, z: number, w: number, h: number, d: number, color: number, turn = 0): void {
    this.list.push([new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), turn), new Vector3(w, h, d)), new Color(color)]);
  }
  done(): void {
    const m = new InstancedMesh(this.shape, paint(0xffffff), this.list.length);
    this.list.forEach(([at, c], i) => {
      m.setMatrixAt(i, at);
      m.setColorAt(i, c);
    });
    m.castShadow = this.shadow;
    m.receiveShadow = true;
    m.computeBoundingSphere();
    scene.add(m);
  }
}

{
  const ground = new Mesh(new PlaneGeometry(900, 900).rotateX(-Math.PI / 2), paint(0x86cf6c));
  ground.receiveShadow = true;
  scene.add(ground);
  const flat = new Lot(new BoxGeometry(), false);
  const box = new Lot(new BoxGeometry());
  const roof = new Lot(new ConeGeometry(0.72, 1, 4).rotateY(Math.PI / 4));
  const ball = new Lot(new SphereGeometry(0.5, 14, 10));
  const stem = new Lot(new CylinderGeometry(0.5, 0.5, 1, 10));
  const HOUSES = [0xff9f80, 0xffd36e, 0x8fd3ff, 0xc9a7ff, 0xffb3d1, 0xa5e6b0, 0xfff1c9];
  const ROOFS = [0xd9534a, 0x3f7fbf, 0x7a5bbf, 0x3f9a63, 0xe08a3c];
  flat.add(0, 0.01, 0, EDGE * 2, 0.04, EDGE * 2, 0x6d7785);
  const tree = (x: number, z: number, size = 1) => {
    stem.add(x, 1 * size, z, 0.6 * size, 2 * size, 0.6 * size, 0x9a6b43);
    ball.add(x, 3.1 * size, z, 3.2 * size, 3.2 * size, 3.2 * size, rnd.pick([0x4fb35a, 0x6cc46a, 0x3fa060]));
    ball.add(x + 0.7 * size, 2.4 * size, z + 0.5 * size, 2.1 * size, 2 * size, 2.1 * size, 0x5cbb60);
    walls.push({ x, z, w: 0.9 * size, d: 0.9 * size });
  };
  for (let i = -TOWN; i <= TOWN; i++) for (let j = -TOWN; j <= TOWN; j++) {
    const [cx, cz] = [i * STEP, j * STEP];
    flat.add(cx, 0.06, cz, BLOCK, 0.12, BLOCK, 0xe9e2d2);
    // Lanes down the middle of every road.
    for (let k = -3; k <= 3; k++) {
      flat.add(cx + k * 6.4, 0.04, cz + STEP / 2, 2.6, 0.03, 0.32, 0xffffff);
      flat.add(cx + STEP / 2, 0.04, cz + k * 6.4, 0.32, 0.03, 2.6, 0xffffff);
    }
    const kind = i === 0 && j === 0 ? 'pond' : (i + j * 2 + 9) % 5 === 0 ? 'park' : 'homes';
    flat.add(cx, 0.1, cz, BLOCK - 5, 0.14, BLOCK - 5, kind === 'homes' ? 0xa5dd88 : 0x93d877);
    if (kind === 'homes') {
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
        const [x, z] = [cx + a * 10.5, cz + b * 10.5];
        const [w, d, h] = [rnd.range(9, 12), rnd.range(9, 12), rnd.range(5, 11)];
        const color = rnd.pick(HOUSES);
        box.add(x, h / 2, z, w, h, d, color);
        if (rnd.chance(0.65)) roof.add(x, h + 1.7, z, w * 1.5, 3.6, d * 1.5, rnd.pick(ROOFS));
        else box.add(x, h + 0.3, z, w + 0.8, 0.6, d + 0.8, rnd.pick(ROOFS));
        for (const s of [-1, 1]) {
          for (let y = 2.3; y < h - 1; y += 3) for (const q of [-0.27, 0.27]) {
            box.add(x + q * w, y, z + (s * d) / 2, 1.7, 1.7, 0.14, 0xeaf8ff);
            box.add(x + (s * w) / 2, y, z + q * d, 0.14, 1.7, 1.7, 0xeaf8ff);
          }
        }
        box.add(x, 1.3, z + (b * d) / 2, 1.7, 2.6, 0.2, rnd.pick(ROOFS));
        walls.push({ x, z, w, d });
      }
      tree(cx, cz, 1.1);
      for (const s of [-1, 1]) tree(cx + s * 19, cz, 0.8);
    } else {
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * Math.PI * 2 + 0.2;
        tree(cx + Math.cos(a) * 17.5, cz + Math.sin(a) * 17.5, rnd.range(0.8, 1.2));
      }
      if (kind === 'park') {
        ramps.push({ x: cx, z: cz, turn: rnd.chance(0.5) ? 0 : Math.PI / 2 });
        for (let k = 0; k < 20; k++) {
          const [fx, fz] = [cx + rnd.range(-15, 15), cz + rnd.range(-15, 15)];
          stem.add(fx, 0.45, fz, 0.1, 0.6, 0.1, 0x3fa060);
          ball.add(fx, 0.85, fz, 0.5, 0.36, 0.5, rnd.pick([0xff7ab0, 0xffe14d, 0xffffff, 0xb389ff]));
        }
      }
    }
  }
  // A hedge all around, so that nobody gets lost.
  for (const s of [-1, 1]) for (let k = -EDGE; k <= EDGE; k += 4) {
    ball.add(k, 1.2, s * (EDGE + 2), 4.8, 3.4, 4, 0x4fa55a);
    ball.add(s * (EDGE + 2), 1.2, k, 4, 3.4, 4.8, 0x4fa55a);
  }
  for (let k = 0; k < 26; k++) {
    const a = (k / 26) * Math.PI * 2;
    ball.add(Math.cos(a) * 290, -8, Math.sin(a) * 290, rnd.range(70, 120), rnd.range(50, 90), rnd.range(70, 120), 0x7cc78a);
  }
  for (const lot of [flat, box, roof, ball, stem]) lot.done();
  for (const r of ramps) {
    const wedge = new Mesh(new CylinderGeometry(4.2, 4.2, 7, 3, 1).rotateZ(Math.PI / 2).scale(1, 0.42, 1.25), paint(0xff9f40));
    wedge.position.set(r.x, 0.9, r.z);
    wedge.rotation.y = r.turn;
    wedge.castShadow = wedge.receiveShadow = true;
    scene.add(wedge);
  }
}

// A pond with ducks, in the middle of town.
const POND = 11.5;
const ducks: Group[] = [];
{
  const water = new Mesh(new CircleGeometry(POND, 40).rotateX(-Math.PI / 2), paint(0x58bdf0));
  water.position.y = 0.2;
  const rim = new Mesh(new TorusGeometry(POND, 0.5, 8, 48).rotateX(Math.PI / 2), paint(0xf2e3c0));
  rim.position.y = 0.2;
  scene.add(water, rim);
  for (let i = 0; i < 5; i++) {
    const d = new Group();
    const part = (shape: BufferGeometry, color: number, x: number, y: number, z: number) => {
      const m = new Mesh(shape, paint(color));
      m.position.set(x, y, z);
      m.castShadow = true;
      d.add(m);
    };
    const size = i ? 0.62 : 1;
    part(new SphereGeometry(0.75, 14, 10).scale(0.8, 0.62, 1.15), i ? 0xffe14d : 0xffffff, 0, 0.3, 0);
    part(new SphereGeometry(0.42, 12, 10), i ? 0xffe14d : 0xffffff, 0, 1.05, 0.62);
    part(new ConeGeometry(0.17, 0.42, 8).rotateX(Math.PI / 2), 0xff9a2e, 0, 1, 1.15);
    for (const s of [-1, 1]) part(new SphereGeometry(0.06, 6, 6), 0x17324d, s * 0.2, 1.16, 0.96);
    d.scale.setScalar(size);
    ducks.push(d);
    scene.add(d);
  }
}

// The car: round, friendly, and with a face.
const car = { x: 0, z: STEP / 2, y: 0, turn: Math.PI / 2, speed: 0, up: 0, squash: 0 };
const body = new Group();
const coat = paint(CARS[kept.car]?.[0] ?? CARS[0][0]);
const wheels: Mesh[] = [];
{
  const part = (shape: BufferGeometry, material: MeshLambertMaterial, x: number, y: number, z: number) => {
    const m = new Mesh(shape, material);
    m.position.set(x, y, z);
    m.castShadow = true;
    body.add(m);
    return m;
  };
  part(new SphereGeometry(1, 22, 14).scale(1.28, 0.72, 2.15), coat, 0, 0.98, 0);
  part(new SphereGeometry(1, 20, 14).scale(1.02, 0.86, 1.18), coat, 0, 1.55, -0.25);
  part(new SphereGeometry(1, 20, 14).scale(0.95, 0.66, 1.24), paint(0xd9f3ff), 0, 1.62, -0.2);
  for (const s of [-1, 1]) {
    part(new SphereGeometry(0.34, 14, 10), paint(0xffffff), s * 0.68, 1.12, 1.72);
    part(new SphereGeometry(0.17, 10, 8), paint(0x17324d), s * 0.66, 1.15, 2);
    part(new SphereGeometry(0.16, 8, 8), paint(0xff5b4a), s * 0.72, 1, -2);
    for (const z of [1.2, -1.2]) wheels.push(part(new CylinderGeometry(0.56, 0.56, 0.44, 18).rotateZ(Math.PI / 2), paint(0x2c3440), s * 1.12, 0.56, z));
  }
  part(new TorusGeometry(0.32, 0.055, 8, 16, Math.PI).rotateZ(Math.PI), paint(0x17324d), 0, 0.92, 2.08);
  scene.add(body);
}

// Coins.
const coinShape = new CylinderGeometry(0.95, 0.95, 0.24, 24).rotateX(Math.PI / 2);
const coins = Array.from({ length: COINS }, () => {
  const m = new Mesh(coinShape, new MeshLambertMaterial({ color: 0xffc928, emissive: 0xb37400, emissiveIntensity: 0.55 }));
  m.castShadow = true;
  scene.add(m);
  return { mesh: m, x: 0, z: 0, y: 1.5, taken: false };
});
// Points to the nearest coin, for those who have lost their way.
const pointer = new Mesh(new ConeGeometry(0.5, 1.5, 4).rotateX(Math.PI / 2), new MeshLambertMaterial({ color: 0xffc928, emissive: 0xb37400, emissiveIntensity: 0.6 }));
scene.add(pointer);
const sparks = Array.from({ length: 40 }, () => {
  const m = new Mesh(new SphereGeometry(0.16, 6, 6), new MeshLambertMaterial({ color: 0xffe27a, emissive: 0xffc928, emissiveIntensity: 0.8 }));
  m.visible = false;
  scene.add(m);
  return { mesh: m, v: new Vector3(), life: 0 };
});
let spark = 0;

// ---------- On the screen ----------
const add = (html: string): HTMLElement => {
  const t = document.createElement('div');
  t.innerHTML = html.trim();
  const el = t.firstElementChild as HTMLElement;
  root.append(el);
  return el;
};
const coinsEl = add('<div class="coins"><i></i><span>0</span></div>');
const roundEl = add('<div class="round"></div>');
const gear = add('<button type="button" class="gear" aria-label="Settings"><svg viewBox="0 0 24 24"><path fill-rule="evenodd" d="M10 2h4l.6 2.700 2 .9L19 4.200 21.800 7l-1.400 2.400.8 2 2.800.6v0l-2.800.6-.8 2 1.400 2.400-2.800 2.800-2.400-1.400-2 .9L14 22h-4l-.6-2.700-2-.9L5 19.800 2.200 17l1.400-2.400-.8-2L0 12l2.800-.6.8-2L2.200 7 5 4.200l2.400 1.400 2-.9zM12 8a4 4 0 100 8 4 4 0 000-8z"/></svg></button>');
const cheerEl = add('<div class="cheer"></div>');
const stick = add('<div class="kstick"><i></i></div>');
const knob = stick.querySelector('i')!;
const hold: Record<string, boolean> = {};
for (const [name, text] of [['go', 'Go'], ['stop', 'Stop'], ['honk', 'Beep'], ['hop', 'Hop']] as const) {
  const b = add(`<button type="button" class="kb ${name}">${text}</button>`);
  const set = (on: boolean) => {
    hold[name] = on;
    b.classList.toggle('down', on);
    if (on && name === 'honk') beep();
    if (on && name === 'hop') hop();
  };
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    b.setPointerCapture(e.pointerId);
    set(true);
  });
  for (const end of ['pointerup', 'pointercancel']) b.addEventListener(end, () => set(false));
}
const title = add('<div class="title"><h1>Crossroads</h1><p>Drive around town and find all the coins!</p><button type="button">Play</button></div>');
let playing = false;
title.querySelector('button')!.addEventListener('click', () => {
  playing = true;
  title.hidden = true;
  wake();
  cheer('Let’s go!');
});
const cheer = (text: string) => {
  cheerEl.textContent = text;
  cheerEl.classList.remove('on');
  void cheerEl.offsetWidth;
  cheerEl.classList.add('on');
};

const panel = add('<div class="panel" hidden><div class="card"></div></div>');
const card = panel.querySelector<HTMLElement>('.card')!;
const settingsPage = () => {
  card.innerHTML = `<h2>Settings</h2><label>Sound<input type="checkbox" data-do="sound" ${kept.sound ? 'checked' : ''}></label>
    <div class="line">Your car</div><div class="cars">${CARS.map(([c, price], i) => `<button type="button" data-car="${i}" style="--c:${c}" class="${i === kept.car ? 'on' : ''} ${kept.owned.includes(i) ? '' : 'locked'}" aria-label="Car ${i + 1}">${kept.owned.includes(i) ? '' : price}</button>`).join('')}</div>
    <small>Coins collected: ${kept.total}. New colors cost coins.</small>
    <button type="button" class="more" data-do="developer">Developer</button><button type="button" class="main" data-do="close">Back</button>`;
};
const developerPage = () => {
  card.innerHTML = `<h2>Developer</h2><div class="line"><span>Version</span><span>1.0 (7)</span></div><div class="line"><span>Frame time</span><span>${frame.toFixed(1)} ms</span></div>
    <label>Developer mode<input type="checkbox" data-do="mode"></label><small>For testing. Not part of the game.</small><button type="button" class="main" data-do="settings">Back</button>`;
};
gear.addEventListener('click', () => {
  panel.hidden = !panel.hidden;
  if (!panel.hidden) settingsPage();
});
card.addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-do], [data-car]');
  if (!t) return;
  if (t.dataset['car']) {
    const i = Number(t.dataset['car']);
    const price = CARS[i]![1];
    if (!kept.owned.includes(i)) {
      if (kept.coins < price) return cheer(`${price - kept.coins} more coins!`);
      kept.coins -= price;
      kept.owned.push(i);
      cheer('New car!');
    }
    kept.car = i;
    coat.color.set(CARS[i]![0]);
    keep();
    show();
    return settingsPage();
  }
  const what = t.dataset['do'];
  if (what === 'close') panel.hidden = true;
  if (what === 'developer') developerPage();
  if (what === 'settings') settingsPage();
  if (what === 'sound') {
    kept.sound = (t as HTMLInputElement).checked;
    keep();
  }
  if (what === 'mode' && (t as HTMLInputElement).checked) {
    // The app asks for a face before it goes anywhere. In a browser there is nobody to ask.
    window.setTimeout(() => {
      (t as HTMLInputElement).checked = false;
      if (host) host.postMessage('developer');
      else window.location.href = './index.html';
    }, 260);
  }
});
const show = () => {
  coinsEl.querySelector('span')!.textContent = String(kept.coins);
  roundEl.textContent = `Round ${kept.round}: ${coins.filter((c) => !c.taken).length} to find`;
};

// ---------- Sound ----------
let ctx: AudioContext | null = null;
const wake = () => {
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
};
const tone = (pitch: number, at = 0, length = 0.16, level = 0.14, shape: OscillatorType = 'triangle') => {
  if (!ctx || !kept.sound) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = shape;
  o.frequency.value = pitch;
  g.gain.setValueAtTime(level, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + length);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + length);
};
const beep = () => {
  tone(523, 0, 0.16, 0.12, 'square');
  tone(659, 0.17, 0.2, 0.12, 'square');
};
let combo = 0;
let sinceCoin = 9;
const SCALE = [523, 587, 659, 784, 880, 1047, 1175, 1319];

// ---------- Driving ----------
const keys = new Set<string>();
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'Space') hop();
  if (e.code === 'KeyH') beep();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());
const steer = { x: 0, y: 0, id: -1 };
const reach = 50;
const moveStick = (e: PointerEvent) => {
  const b = stick.getBoundingClientRect();
  let [x, y] = [e.clientX - b.left - b.width / 2, e.clientY - b.top - b.height / 2];
  const far = Math.hypot(x, y);
  if (far > reach) [x, y] = [(x / far) * reach, (y / far) * reach];
  [steer.x, steer.y] = [x / reach, -y / reach];
  knob.style.transform = `translate(${x}px, ${y}px)`;
};
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (e.clientX > window.innerWidth * 0.5) return;
  steer.id = e.pointerId;
  moveStick(e);
});
stick.addEventListener('pointerdown', (e) => {
  steer.id = e.pointerId;
  moveStick(e);
});
window.addEventListener('pointermove', (e) => e.pointerId === steer.id && moveStick(e));
for (const end of ['pointerup', 'pointercancel'] as const) window.addEventListener(end, (e) => {
  if (e.pointerId !== steer.id) return;
  steer.id = -1;
  steer.x = steer.y = 0;
  knob.style.transform = '';
});
const hop = () => {
  if (car.y > 0.05 || !playing) return;
  car.up = 8.5;
  tone(330, 0, 0.12, 0.1);
  tone(495, 0.07, 0.16, 0.1);
};

const solid = (x: number, z: number, r: number) => walls.find((w) => Math.abs(x - w.x) < w.w / 2 + r && Math.abs(z - w.z) < w.d / 2 + r);
/** Fresh coins: on the roads, in the parks, and a few up in the air over the ramps. */
const scatter = () => {
  coins.forEach((c, i) => {
    for (let n = 0; n < 60; n++) {
      const along = Math.random() < 0.5;
      const line = (Math.floor(Math.random() * (TOWN * 2 + 2)) - TOWN - 0.5) * STEP;
      const spot = (Math.random() - 0.5) * 2 * (EDGE - 12);
      [c.x, c.z] = along ? [spot, line] : [line, spot];
      c.y = 1.5;
      if (i < Math.min(3, ramps.length)) {
        const r = ramps[(i * 2 + kept.round) % ramps.length]!;
        [c.x, c.z, c.y] = [r.x, r.z, 4.4];
      }
      if (!solid(c.x, c.z, 1.5) && Math.hypot(c.x - car.x, c.z - car.z) > 14 && Math.abs(c.x) < EDGE - 4 && Math.abs(c.z) < EDGE - 4 && coins.every((o, k) => k >= i || Math.hypot(o.x - c.x, o.z - c.z) > 9)) break;
    }
    c.taken = false;
    c.mesh.visible = true;
  });
  show();
};

/** How high the ground is: flat, except for the ramps. */
const ground = (x: number, z: number): number => {
  for (const r of ramps) {
    const [dx, dz] = [x - r.x, z - r.z];
    const [side, along] = r.turn ? [dz, dx] : [dx, dz];
    if (Math.abs(side) < 3.6 && Math.abs(along) < 4.6) return Math.max(0, 2.5 * (1 - Math.abs(along) / 4.6));
  }
  return 0;
};

const eye = new Vector3(0, 9, STEP / 2);
const look = new Vector3();
let time = 0;
let frame = 16.7;
const drive = (dt: number) => {
  const gas = hold['go'] || keys.has('KeyW') || keys.has('ArrowUp') ? 1 : steer.y > 0.55 ? steer.y : 0;
  const back = hold['stop'] || keys.has('KeyS') || keys.has('ArrowDown') ? 1 : steer.y < -0.6 ? 1 : 0;
  const side = MathUtils.clamp(steer.x + Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft')), -1, 1);
  const grounded = car.y <= ground(car.x, car.z) + 0.05;
  if (gas) car.speed += (24 - car.speed) * 0.9 * gas * dt;
  else if (back) car.speed += (car.speed > 0.5 ? -30 : -8 - car.speed) * dt;
  else car.speed *= Math.exp(-1.1 * dt);
  if (grounded) car.turn -= side * MathUtils.clamp(car.speed / 7, -1, 1) * (2.5 - Math.abs(car.speed) * 0.035) * dt;
  const [vx, vz] = [Math.sin(car.turn) * car.speed, Math.cos(car.turn) * car.speed];
  const before = ground(car.x, car.z);
  let [x, z] = [car.x + vx * dt, car.z + vz * dt];
  // Houses are made of rubber here: a soft bounce, and on one goes.
  const bump = (car.y < 3 && (solid(x, z, 1.5) !== undefined)) || Math.abs(x) > EDGE - 1.5 || Math.abs(z) > EDGE - 1.5 || Math.hypot(x, z) < POND + 1.5;
  if (bump) {
    [x, z] = [car.x - vx * dt * 1.5, car.z - vz * dt * 1.5];
    if (Math.abs(car.speed) > 3) {
      car.squash = 1;
      tone(190, 0, 0.18, 0.16, 'sine');
      tone(285, 0.06, 0.16, 0.12, 'sine');
    }
    car.speed *= -0.45;
  }
  [car.x, car.z] = [x, z];
  const floor = ground(x, z);
  if (floor < before - 0.02 && grounded && Math.abs(car.speed) > 9 && before > 1.6) car.up = Math.abs(car.speed) * 0.42; // off the top of the ramp
  car.up -= 20 * dt;
  car.y += car.up * dt;
  if (car.y < floor) {
    if (car.up < -6) car.squash = 0.6;
    car.y = floor;
    car.up = 0;
  }
  car.squash *= Math.exp(-7 * dt);

  sinceCoin += dt;
  for (const c of coins) {
    if (c.taken || Math.hypot(c.x - car.x, c.z - car.z) > 2.9 || Math.abs(c.y - 1 - car.y) > 2.6) continue;
    c.taken = true;
    c.mesh.visible = false;
    combo = sinceCoin < 3.5 ? combo + 1 : 0;
    sinceCoin = 0;
    tone(SCALE[combo % 8]!, 0, 0.12);
    tone(SCALE[(combo + 2) % 8]!, 0.07, 0.24);
    kept.coins++;
    kept.total++;
    for (let i = 0; i < 9; i++) {
      const s = sparks[spark++ % sparks.length]!;
      s.mesh.position.set(c.x, c.y, c.z);
      s.v.set(Math.random() * 10 - 5, 4 + Math.random() * 5, Math.random() * 10 - 5);
      s.life = 0.7;
      s.mesh.visible = true;
    }
    if (combo === 2) cheer('Three in a row!');
    if (combo === 5) cheer('Super!');
    if (coins.every((q) => q.taken)) {
      const bonus = 5 + kept.round;
      kept.coins += bonus;
      kept.total += bonus;
      kept.round++;
      cheer(`All found! +${bonus}`);
      SCALE.forEach((f, i) => tone(f, 0.1 + i * 0.07, 0.25));
      scatter();
    }
    keep();
    show();
  }
};

const resize = () => {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
  camera.updateProjectionMatrix();
};
window.addEventListener('resize', resize);
resize();
scatter();

let last = performance.now();
renderer.setAnimationLoop((now: number) => {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  frame += (now - last - frame) * 0.05;
  last = now;
  time += dt;
  if (playing && panel.hidden) drive(dt);
  body.position.set(car.x, car.y + 0.12, car.z);
  body.rotation.set(car.y > 0.1 ? -car.up * 0.02 : 0, car.turn, 0);
  body.scale.set(1 + car.squash * 0.12, 1 - car.squash * 0.24, 1 + car.squash * 0.08);
  for (const w of wheels) w.rotation.x += (car.speed / 0.56) * dt;
  coins.forEach((c, i) => {
    c.mesh.position.set(c.x, c.y + Math.sin(time * 2.4 + i) * 0.22, c.z);
    c.mesh.rotation.y = time * 2.2 + i;
  });
  const nearest = coins.filter((c) => !c.taken).sort((a, b) => Math.hypot(a.x - car.x, a.z - car.z) - Math.hypot(b.x - car.x, b.z - car.z))[0];
  pointer.visible = playing && nearest !== undefined && Math.hypot(nearest.x - car.x, nearest.z - car.z) > 9;
  if (nearest) {
    pointer.position.set(car.x, car.y + 4 + Math.sin(time * 4) * 0.15, car.z);
    pointer.rotation.y = Math.atan2(nearest.x - car.x, nearest.z - car.z);
  }
  for (const s of sparks) {
    if (s.life <= 0) continue;
    s.life -= dt;
    s.v.y -= 14 * dt;
    s.mesh.position.addScaledVector(s.v, dt);
    s.mesh.visible = s.life > 0;
  }
  ducks.forEach((d, i) => {
    const a = time * 0.24 - i * 0.24;
    d.position.set(Math.cos(a) * 6.6, 0.3 + Math.sin(time * 2 + i) * 0.05, Math.sin(a) * 6.6);
    d.rotation.y = -a;
  });
  const back = playing ? 11.5 : 24;
  const from = playing ? car.turn : time * 0.12;
  look.set(car.x - Math.sin(from) * back, car.y * 0.6 + (playing ? 6.6 : 15), car.z - Math.cos(from) * back);
  eye.lerp(look, 1 - Math.exp(-(playing ? 4.5 : 2) * dt));
  camera.position.copy(eye);
  camera.lookAt(car.x + Math.sin(car.turn) * 4, car.y + 1.6, car.z + Math.cos(car.turn) * 4);
  sun.position.set(car.x + 38, 62, car.z + 24);
  sun.target.position.set(car.x, 0, car.z);
  renderer.render(scene, camera);
});
show();
if (import.meta.env.DEV) Object.assign(window, { kids: { car, coins, kept } });
