import { AdditiveBlending, CanvasTexture, DoubleSide, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Invented businesses: [name, background, lettering]. */
export const BUSINESSES = [
  ['Slouching Tomato Pizza', '#a3271f', '#fff3d6'],
  ['Nine Pigeons Deli', '#1f5a3c', '#ffe9a8'],
  ['Odd Sock Laundromat', '#2a6f97', '#ffffff'],
  ['Regrettable Pawn', '#e2b13c', '#241a08'],
  ['Mostly Keys Hardware', '#333a45', '#ffb347'],
  ['Tuesday Barber', '#f1ece0', '#a3271f'],
  ['Wet Umbrella Bar', '#3b2350', '#ff9ec7'],
  ['Second Alarm Coffee', '#5b3a24', '#ffe6c2'],
  ['Crooked Shelf Books', '#24505a', '#f6e3b5'],
  ['Big Quiet Records', '#17181c', '#7fe0d0'],
  // From here on, places of their own that no other shop may use.
  ['Hollow Point Guns', '#15181b', '#ff5a3c'],
  ['Threadbare', '#e9e4d8', '#17181b'],
  ['Corner Store', '#0f5c34', '#ffe27a'],
  ['Afterimage', '#0a0710', '#ff4fd8'],
] as const;
/** How many of them any shop can be called, and which one is the gun shop. */
export const ANYONE = 10;
export const GUN_SHOP = 10;

const ROW = 96;

export class SignBatch {
  private planes: PlaneGeometry[] = [];

  /** yaw 0 faces +z. */
  add(business: number, x: number, y: number, z: number, width: number, height: number, yaw: number): void {
    const row = business < BUSINESSES.length ? business : business % ANYONE;
    const plane = new PlaneGeometry(width, height);
    const uv = plane.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (row + 1 - uv.getY(i)) / BUSINESSES.length);
    plane.rotateY(yaw).translate(x, y, z);
    this.planes.push(plane);
  }

  /** All signs share one texture, so they cost one draw call. */
  build(): Mesh {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = ROW * BUSINESSES.length;
    const ctx = canvas.getContext('2d')!;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 60px 'Arial Narrow', 'Helvetica Neue', Arial, sans-serif`;
    BUSINESSES.forEach(([name, background, ink], i) => {
      ctx.fillStyle = background;
      ctx.fillRect(0, i * ROW, canvas.width, ROW);
      ctx.fillStyle = ink;
      ctx.fillText(name, canvas.width / 2, (i + 0.54) * ROW, canvas.width - 60);
    });
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 8;
    const mesh = new Mesh(mergeGeometries(this.planes), new MeshStandardMaterial({ map, roughness: 0.95, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.28 }));
    mesh.receiveShadow = true;
    return mesh;
  }
}

/** A word in glass tubes, glowing. */
export function neon(word: string, color: string, width: number): Mesh {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [512, 192];
  const ctx = canvas.getContext('2d')!;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.font = `600 132px 'Avenir Next', 'Futura', Arial, sans-serif`;
  // A wide soft glow, the colored tube, and the hot gas inside it.
  for (const [line, blur, ink, alpha] of [[16, 34, color, 0.5], [9, 10, color, 1], [3, 0, '#fff4ec', 1]] as const) {
    ctx.shadowColor = color;
    ctx.shadowBlur = blur;
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = ink;
    ctx.lineWidth = line;
    ctx.strokeText(word, 256, 100, 470);
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  const material = new MeshBasicMaterial({ map, transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false, side: DoubleSide });
  return new Mesh(new PlaneGeometry(width, (width * 192) / 512), material);
}
