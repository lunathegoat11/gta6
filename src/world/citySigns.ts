import { CanvasTexture, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, ShaderMaterial } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TOUCH } from '../core/device';

const WIDE = 2066; // two of the large signs and the gaps around them
const FONT = `'Helvetica Neue', Arial, sans-serif`;
const GREEN = '#0b6b45';

type Draw = (c: CanvasRenderingContext2D, w: number, h: number) => void;
interface Cell { x: number; y: number; w: number; h: number; draw: Draw }

const plate = (color: string, border: string | null, draw: Draw): Draw => (c, w, h) => {
  c.fillStyle = color;
  c.fillRect(0, 0, w, h);
  if (border) {
    c.strokeStyle = border;
    c.lineWidth = Math.max(4, h * 0.03);
    c.strokeRect(h * 0.05, h * 0.05, w - h * 0.1, h - h * 0.1);
  }
  draw(c, w, h);
};
const words = (text: string, size: number, color = '#fff', x = 0.5, y = 0.52, align: CanvasTextAlign = 'center', weight = 700): Draw => (c, w, h) => {
  c.fillStyle = color;
  c.textAlign = align;
  c.textBaseline = 'middle';
  c.font = `${weight} ${Math.round(h * size)}px ${FONT}`;
  c.fillText(text, w * x, h * y, w * (align === 'center' ? 0.92 : 0.9 - x));
};
const all = (...draws: Draw[]): Draw => (c, w, h) => draws.forEach((d) => d(c, w, h));
const arrow = (x: number, y: number, size: number, angle: number, color = '#fff'): Draw => (c, w, h) => {
  c.save();
  c.translate(w * x, h * y);
  c.rotate(angle);
  c.scale(h * size, h * size);
  c.fillStyle = color;
  c.beginPath();
  for (const [px, py] of [[0, -0.5], [0.42, 0], [0.16, 0], [0.16, 0.5], [-0.16, 0.5], [-0.16, 0], [-0.42, 0]] as const) c.lineTo(px, py);
  c.fill();
  c.restore();
};
const ring: Draw = (c, w, h) => {
  c.strokeStyle = '#c8102e';
  c.lineWidth = w * 0.09;
  c.beginPath();
  c.arc(w / 2, h * 0.3, w * 0.3, 0, 7);
  c.moveTo(w * 0.29, h * 0.3 - w * 0.21);
  c.lineTo(w * 0.71, h * 0.3 + w * 0.21);
  c.stroke();
};
const street = (name: string, kind: string): Draw => plate(GREEN, '#fff', all(words(name, 0.56, '#fff', 0.1, 0.54, 'left'), words(kind, 0.34, '#fff', 0.94, 0.42, 'right')));
const shield = (x: number, text: string): Draw => (c, w, h) => {
  c.fillStyle = '#fff';
  c.beginPath();
  c.arc(w * x, h * 0.3, h * 0.17, 0, 7);
  c.fill();
  words(text, 0.17, '#111', x, 0.31)(c, w, h);
};

/** Everything that is written on a sign somewhere. */
const DRAWN: Record<string, [w: number, h: number, Draw]> = {
  'E 11 St': [512, 128, street('E 11', 'St')],
  'E 12 St': [512, 128, street('E 12', 'St')],
  'E 13 St': [512, 128, street('E 13', 'St')],
  'E 14 St': [512, 128, street('E 14', 'St')],
  '1 Av': [512, 128, street('First', 'Av')],
  '2 Av': [512, 128, street('Second', 'Av')],
  'Water St': [512, 128, street('Water', 'St')],
  oneway: [512, 170, plate('#111', null, all((c, w, h) => { c.fillStyle = '#fff'; c.beginPath(); for (const [x, y] of [[0.04, 0.3], [0.72, 0.3], [0.72, 0.1], [0.97, 0.5], [0.72, 0.9], [0.72, 0.7], [0.04, 0.7]] as const) c.lineTo(w * x, h * y); c.fill(); }, words('ONE WAY', 0.3, '#111', 0.4, 0.52)))],
  onewayL: [512, 170, plate('#111', null, all((c, w, h) => { c.fillStyle = '#fff'; c.beginPath(); for (const [x, y] of [[0.96, 0.3], [0.28, 0.3], [0.28, 0.1], [0.03, 0.5], [0.28, 0.9], [0.28, 0.7], [0.96, 0.7]] as const) c.lineTo(w * x, h * y); c.fill(); }, words('ONE WAY', 0.3, '#111', 0.6, 0.52)))],
  speed: [256, 330, plate('#fff', '#111', all(words('SPEED', 0.15, '#111', 0.5, 0.18), words('LIMIT', 0.15, '#111', 0.5, 0.34), words('25', 0.46, '#111', 0.5, 0.7)))],
  noparking: [256, 384, plate('#fff', null, all(ring, words('P', 0.24, '#111', 0.5, 0.305), words('NO PARKING', 0.1, '#c8102e', 0.5, 0.64), words('8AM – 6PM', 0.085, '#c8102e', 0.5, 0.76), words('INCLUDING SUNDAY', 0.06, '#c8102e', 0.5, 0.87)))],
  honk: [256, 300, plate('#fff', '#c8102e', all(words("DON'T", 0.2, '#111', 0.5, 0.25), words('HONK', 0.24, '#c8102e', 0.5, 0.5), words('$350 PENALTY', 0.11, '#111', 0.5, 0.78)))],
  closed: [512, 300, plate('#fff', '#111', all(words('ROAD', 0.36, '#111', 0.5, 0.3), words('CLOSED', 0.36, '#111', 0.5, 0.7)))],
  subway: [512, 190, plate('#111', null, all(words('14 St – 1 Av', 0.3, '#fff', 0.06, 0.26, 'left'), (c, w, h) => { [['L', '#a7a9ac'], ['4', '#00933c'], ['N', '#fccc0a']].forEach(([t, k], i) => { c.fillStyle = k!; c.beginPath(); c.arc(w * (0.12 + i * 0.17), h * 0.7, h * 0.2, 0, 7); c.fill(); words(t!, 0.28, k === '#fccc0a' ? '#111' : '#fff', 0.12 + i * 0.17, 0.71)(c, w, h); }); }))],
  bridge: [1024, 300, plate(GREEN, '#fff', all(words('Brooklyn Bridge', 0.34, '#fff', 0.06, 0.34, 'left'), words('ALL TRAFFIC', 0.2, '#fff', 0.06, 0.74, 'left'), arrow(0.9, 0.5, 0.62, 0)))],
  fdrN: [1024, 420, plate(GREEN, '#fff', all(shield(0.1, 'FDR'), words('FDR Drive', 0.22, '#fff', 0.2, 0.3, 'left'), words('NORTH', 0.14, '#fff', 0.84, 0.3), words('Midtown Tunnel', 0.22, '#fff', 0.06, 0.62, 'left'), arrow(0.25, 0.86, 0.2, Math.PI), arrow(0.5, 0.86, 0.2, Math.PI), arrow(0.75, 0.86, 0.2, Math.PI)))],
  fdrS: [1024, 420, plate(GREEN, '#fff', all(shield(0.1, 'FDR'), words('FDR Drive', 0.22, '#fff', 0.2, 0.3, 'left'), words('SOUTH', 0.14, '#fff', 0.84, 0.3), words('Battery Park', 0.22, '#fff', 0.06, 0.62, 'left'), arrow(0.25, 0.86, 0.2, Math.PI), arrow(0.5, 0.86, 0.2, Math.PI), arrow(0.75, 0.86, 0.2, Math.PI)))],
  exit: [1024, 420, plate(GREEN, '#fff', all((c, w, h) => { c.fillStyle = '#f6c900'; c.fillRect(w * 0.62, h * 0.07, w * 0.33, h * 0.2); }, words('EXIT 2', 0.15, '#111', 0.785, 0.175), words('E 11 St  E 14 St', 0.24, '#fff', 0.45, 0.5), words('1/4 MILE', 0.18, '#fff', 0.45, 0.8), arrow(0.9, 0.62, 0.4, Math.PI / 4)))],
  welcome: [1024, 420, plate('#0d4f8b', '#fff', all(words('Welcome to', 0.17, '#fff', 0.5, 0.22), words('BROOKLYN', 0.38, '#ffd34d', 0.5, 0.52), words('How sweet it is!', 0.16, '#fff', 0.5, 0.83)))],
  leaving: [1024, 420, plate('#0d4f8b', '#fff', all(words('Leaving Brooklyn', 0.27, '#fff', 0.5, 0.34), words('Fuhgeddaboudit', 0.27, '#ffd34d', 0.5, 0.7)))],
  arms: [1024, 190, plate('#17402c', null, all(words('HOUSTON ARMS', 0.52, '#e8cf8f', 0.5, 0.4), words('STUDIOS FOR RENT', 0.2, '#e8cf8f', 0.5, 0.82)))],
  garage: [1024, 170, plate('#14161c', '#e3b02a', all(words('THIRTEENTH STREET GARAGE', 0.44, '#f6f1e2', 0.5, 0.38), words('REPAIRS · PAINT · NO QUESTIONS', 0.24, '#e3b02a', 0.5, 0.78)))],
  hospital: [1024, 84, plate('#b3121f', null, words('ST. BRIGID HOSPITAL  ·  EMERGENCY', 0.62, '#fff', 0.5, 0.54))],
  pier: [1024, 300, plate('#12263a', '#fff', all(words('PIER 36', 0.5, '#fff', 0.5, 0.4), words('EAST RIVER · NO SWIMMING', 0.17, '#9fc4dd', 0.5, 0.8)))],
  tunnel: [1024, 200, plate('#151a1f', null, words('LIGHTS ON IN TUNNEL', 0.5, '#ffb52e'))],
};

/** Packs the cells in rows, tallest first. */
function pack(): Map<string, Cell> {
  const cells = new Map<string, Cell>();
  let [x, y, row] = [0, 0, 0];
  for (const [name, [w, h, draw]] of Object.entries(DRAWN).sort((a, b) => b[1][1] - a[1][1])) {
    if (x + w > WIDE) [x, y, row] = [0, y + row + 6, 0];
    cells.set(name, { x, y, w, h, draw });
    x += w + 6;
    row = Math.max(row, h);
  }
  return cells;
}

/** Signs of the city, all on one picture and in one draw call. */
export class CitySigns {
  private planes: PlaneGeometry[] = [];
  private cells = pack();
  private high = Math.max(...[...this.cells.values()].map((c) => c.y + c.h)) + 6;

  /** yaw 0 faces +z. The height follows from the width. both: readable from behind as well. */
  add(name: keyof typeof DRAWN & string, x: number, y: number, z: number, width: number, yaw: number, both = false): void {
    const cell = this.cells.get(name)!;
    for (const turn of both ? [0, Math.PI] : [0]) {
      const plane = new PlaneGeometry(width, (width * cell.h) / cell.w);
      const uv = plane.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (cell.x + uv.getX(i) * cell.w) / WIDE, 1 - (cell.y + (1 - uv.getY(i)) * cell.h) / this.high);
      const way = yaw + turn;
      plane.rotateY(way).translate(x + Math.sin(way) * 0.02, y, z + Math.cos(way) * 0.02);
      this.planes.push(plane);
    }
  }

  build(): Mesh {
    const canvas = document.createElement('canvas');
    const size = TOUCH ? 0.7 : 1; // this one sheet takes more memory than any other picture
    [canvas.width, canvas.height] = [Math.round(WIDE * size), Math.round(this.high * size)];
    const c = canvas.getContext('2d')!;
    c.scale(canvas.width / WIDE, canvas.height / this.high);
    for (const { x, y, w, h, draw } of this.cells.values()) {
      c.save();
      c.translate(x, y);
      c.beginPath();
      c.rect(0, 0, w, h);
      c.clip();
      draw(c, w, h);
      c.restore();
    }
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 8;
    // Road signs throw light back, so they are never quite dark.
    return new Mesh(mergeGeometries(this.planes), new MeshStandardMaterial({ map, roughness: 0.6, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.2 }));
  }
}

const ADS: [string, string, string, string][] = [
  ['#b3001b', '#fff', 'Coca-Cola', 'Ice cold on E 12 St'],
  ['#0a0710', '#ff4fd8', 'AFTERIMAGE', 'Tonight. Every night.'],
  ['#f2c500', '#111', 'THE PIGEON KING', 'Now on Broadway'],
  ['#0b2a6b', '#fff', 'NYPD', 'See something? Say something.'],
  ['#fff', '#111', 'I ♥ NY', ''],
  ['#111', '#ff6a1a', 'AIR', 'Gravity is optional'],
];

/** Screens the size of a house. Each shows one advertisement after another, and wipes between them. */
export function screens(list: { x: number; y: number; z: number; w: number; h: number; yaw: number }[], time: { value: number }): Mesh {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [1024, 512 * ADS.length];
  const c = canvas.getContext('2d')!;
  ADS.forEach(([back, ink, big, small], i) => {
    c.fillStyle = back;
    c.fillRect(0, i * 512, 1024, 512);
    c.fillStyle = ink;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `italic 800 190px ${FONT}`;
    c.fillText(big, 512, i * 512 + (small ? 220 : 256), 960);
    c.font = `600 62px ${FONT}`;
    c.fillText(small, 512, i * 512 + 400, 940);
  });
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  const planes = list.map(({ x, y, z, w, h, yaw }, i) => {
    const p = new PlaneGeometry(w, h).rotateY(yaw).translate(x, y, z);
    // Nothing here is lit, so the normals are free to say which screen it is.
    for (let k = 0; k < 4; k++) p.getAttribute('normal').setXYZ(k, i * 1.7, 0, 0);
    return p;
  });
  return new Mesh(mergeGeometries(planes), new ShaderMaterial({
    uniforms: { uMap: { value: map }, uTime: time },
    vertexShader: 'varying vec2 vUv; varying float vWhich; varying float vFog; void main() { vUv = uv; vWhich = normal.x; vec4 p = modelViewMatrix * vec4(position, 1.0); vFog = -p.z; gl_Position = projectionMatrix * p; }',
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform float uTime; varying vec2 vUv; varying float vWhich; varying float vFog;
      vec3 ad(float n) { return texture2D(uMap, vec2(vUv.x, 1.0 - (mod(n, ${ADS.length}.0) + 1.0 - vUv.y) / ${ADS.length}.0)).rgb; }
      void main() {
        float t = uTime / 7.0 + vWhich;
        float n = floor(t);
        vec3 color = mix(ad(n), ad(n + 1.0), step(vUv.x, smoothstep(0.88, 1.0, fract(t)) * 1.01 - 0.005));
        vec2 dots = fract(vUv * vec2(220.0, 110.0)) - 0.5;
        float led = mix(1.0 - smoothstep(0.25, 0.6, length(dots)) * 0.75, 0.72, smoothstep(14.0, 50.0, vFog));
        gl_FragColor = vec4(color * led * 1.55 + 0.01, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
}
