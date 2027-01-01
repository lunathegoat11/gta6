import { BoxGeometry, BufferAttribute, CanvasTexture, Color, RepeatWrapping, SRGBColorSpace, type BufferGeometry } from 'three';

export function paint(geometry: BufferGeometry, color: number): BufferGeometry {
  const c = new Color(color);
  const count = geometry.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) c.toArray(colors, i * 3);
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  return geometry;
}

/** A box whose top can be narrower than its base: front and back are how far each end leans in. */
export function slab(
  color: number, w: number, h: number, d: number, y: number, z: number,
  { front = 0, back = 0, sides = 0 } = {}, x = 0,
): BufferGeometry {
  const g = new BoxGeometry(w, h, d);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    // Full lean at the top edge, none at the bottom, in proportion to how far out the point is.
    const up = p.getY(i) / h + 0.5;
    const along = p.getZ(i) / d;
    p.setZ(i, p.getZ(i) - 2 * Math.abs(along) * (along > 0 ? front : -back) * up);
    p.setX(i, p.getX(i) - 2 * (p.getX(i) / w) * sides * up);
  }
  g.computeVertexNormals();
  return paint(g.translate(x, y, z), color);
}

/** Broken windows: webs of cracks around a few places where something hit, on dark glass. */
export function crackedGlass(): CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgb(16 21 24 / 56%)';
  ctx.fillRect(0, 0, size, size);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const line = (points: [number, number][], alpha: number, width: number) => {
    ctx.strokeStyle = `rgb(226 236 240 / ${alpha}%)`;
    ctx.lineWidth = width;
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  };
  for (const [cx, cy, reach] of [[215, 190, 260], [400, 400, 170], [60, 430, 150]] as const) {
    const spokes = Array.from({ length: 17 }, (_, i) => (i / 17) * Math.PI * 2 + rnd() * 0.25);
    const spots = spokes.map((angle) => {
      const out: [number, number][] = [[cx, cy]];
      let a = angle;
      const far = reach * (0.45 + rnd() * 0.55);
      for (let r = 14; r < far; r += 14 + rnd() * 20) {
        a += (rnd() - 0.5) * 0.14;
        out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
      }
      line(out, 75, 1.3);
      return out;
    });
    // Rings of straight pieces between the spokes, close together near the middle.
    for (let ring = 1; ring < 6; ring++) spots.forEach((s, i) => {
      const next = spots[(i + 1) % spots.length]!;
      const [a, b] = [s[ring], next[ring]];
      if (a && b && rnd() < 0.82 - ring * 0.09) line([a, b], 62, 1);
    });
    const white = ctx.createRadialGradient(cx, cy, 0, cx, cy, 30);
    white.addColorStop(0, 'rgb(235 242 245 / 85%)');
    white.addColorStop(1, 'rgb(235 242 245 / 0%)');
    ctx.fillStyle = white;
    ctx.fillRect(cx - 30, cy - 30, 60, 60);
  }
  const map = new CanvasTexture(canvas);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

/** A blurred patch to put under a car instead of a real shadow. */
export function softRectangle(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.filter = 'blur(7px)';
  ctx.fillRect(13, 13, 38, 102);
  return new CanvasTexture(canvas);
}

/** A burnt patch on the road, darkest in the middle. */
export function scorch(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.filter = 'blur(3px)';
  for (let i = 0; i < 60; i++) {
    const angle = i * 2.4 + Math.sin(i * 7.3);
    const far = 5 + (i / 60) * 44;
    ctx.fillStyle = `rgb(0 0 0 / ${38 - far * 0.55}%)`;
    ctx.beginPath();
    ctx.ellipse(64 + Math.cos(angle) * far, 64 + Math.sin(angle) * far, 9 + 6 * Math.abs(Math.sin(i * 3.1)), 7, angle, 0, Math.PI * 2);
    ctx.fill();
  }
  return new CanvasTexture(canvas);
}
