import { AmbientLight, Box3, DirectionalLight, Group, Mesh, OrthographicCamera, Scene, Vector3, WebGLRenderTarget, type WebGLRenderer } from 'three';
import { GUNS, type Gun } from '../weapons/arsenal';
import type { Look } from '../world/look';

/** A model from the kit as an object of its own. */
export function single(look: Look, name: string): Group {
  const g = new Group();
  for (const { geometry, material } of look.parts(name)) g.add(new Mesh(geometry, material));
  return g;
}

/** Photographs every gun from the side, for menus. */
export function photograph(renderer: WebGLRenderer, look: Look): Record<Gun, string> {
  const [w, h] = [384, 160];
  const target = new WebGLRenderTarget(w, h, { samples: 4 });
  const scene = new Scene();
  const key = new DirectionalLight(0xffffff, 5);
  key.position.set(-1, 2, 3);
  scene.add(key, new AmbientLight(0xffffff, 2.2));
  scene.environment = look.light;
  scene.environmentIntensity = 2.5;
  const out = {} as Record<Gun, string>;
  const pixels = new Uint8Array(w * h * 4);
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  const ctx = canvas.getContext('2d')!;
  for (const gun of GUNS) {
    const model = single(look, `gun_${gun}`);
    scene.add(model);
    const box = new Box3().setFromObject(model);
    const middle = box.getCenter(new Vector3());
    const size = box.getSize(new Vector3());
    const half = Math.max(size.x / 2, (size.y / 2) * (w / h)) * 1.08;
    const camera = new OrthographicCamera(-half, half, (half * h) / w, (-half * h) / w, 0.01, 10);
    camera.position.set(middle.x, middle.y, 3);
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, w, h, pixels);
    const image = ctx.createImageData(w, h);
    // Rows come bottom up, and in linear light.
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const [from, to] = [((h - 1 - y) * w + x) * 4, (y * w + x) * 4];
      for (let c = 0; c < 3; c++) image.data[to + c] = 255 * Math.min(1, (pixels[from + c]! / 255) ** (1 / 2.2) * 1.25);
      image.data[to + 3] = pixels[from + 3]!;
    }
    ctx.putImageData(image, 0, 0);
    out[gun] = canvas.toDataURL();
    scene.remove(model);
  }
  renderer.setRenderTarget(null);
  target.dispose();
  return out;
}

