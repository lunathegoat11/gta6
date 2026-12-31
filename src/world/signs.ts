import { CanvasTexture, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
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
] as const;

const ROW = 96;

export class SignBatch {
  private planes: PlaneGeometry[] = [];

  /** yaw 0 faces +z. Business index wraps around the list. */
  add(business: number, x: number, y: number, z: number, width: number, height: number, yaw: number): void {
    const row = business % BUSINESSES.length;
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
    const mesh = new Mesh(mergeGeometries(this.planes), new MeshStandardMaterial({ map, roughness: 0.5 }));
    mesh.receiveShadow = true;
    return mesh;
  }
}
