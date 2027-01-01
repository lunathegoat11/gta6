import { CompressedTexture, LinearFilter, LinearMipmapLinearFilter, type CompressedPixelFormat, type Mesh, type MeshStandardMaterial, type Object3D, type Texture, type WebGLRenderer } from 'three';
import { KTXLoader } from 'three/addons/loaders/KTXLoader.js';
import { TOUCH } from '../core/device';

/*
 * Pictures that stay packed on the graphics chip, made for the iPhone by tools/bake-phone.mjs. They take a ninth of the
 * memory. Anything that can't read them, or a build without them, gets the ordinary ones.
 */
const at = (name: string) => `${import.meta.env.BASE_URL}astc/${name}`;
const reader = new KTXLoader();
const SRGB = 0x93d0 - 0x93b0; // the same formats are listed a second time for colors

let ready: Promise<boolean> | null = null;
/** Whether the packed pictures are there and can be used. */
export const canUnpack = (renderer: WebGLRenderer): Promise<boolean> => ready ??= (async () => {
  if (!TOUCH || !renderer.extensions.has('WEBGL_compressed_texture_astc')) return false;
  const there = await fetch(at('asphalt.ktx')).catch(() => null);
  // A server may answer with a page instead of saying that there is no such file.
  return !!there?.ok && new Uint8Array(await there.arrayBuffer())[1] === 0x4b;
})();

export async function unpack(name: string): Promise<Texture> {
  const file = await fetch(at(`${name}.ktx`));
  if (!file.ok) throw new Error(`No packed picture called ${name}`);
  const { mipmaps, width, height, format } = reader.parse(await file.arrayBuffer(), true) as unknown as { mipmaps: CompressedTexture['mipmaps']; width: number; height: number; format: number };
  const t = new CompressedTexture(mipmaps, width, height, (format >= 0x93d0 ? format - SRGB : format) as CompressedPixelFormat);
  t.magFilter = LinearFilter;
  t.minFilter = mipmaps!.length > 1 ? LinearMipmapLinearFilter : LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** The street kit without its pictures, and then with the packed ones put in their places. */
export const packedKit = at('street-kit.glb');
export async function dressKit(kit: Object3D): Promise<void> {
  const swapped = new Map<Texture, Promise<Texture>>();
  const jobs: Promise<void>[] = [];
  const done = new Set<MeshStandardMaterial>();
  kit.traverse((o) => {
    const material = (o as Mesh<never, MeshStandardMaterial>).material;
    if (!material || done.has(material)) return;
    done.add(material);
    for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'] as const) {
      const old = material[key];
      if (!old) continue;
      let fresh = swapped.get(old);
      if (!fresh) swapped.set(old, (fresh = unpack(`kit/${old.name}`).then((t) => {
        for (const k of ['wrapS', 'wrapT', 'colorSpace', 'anisotropy', 'channel'] as const) (t as unknown as Record<string, unknown>)[k] = old[k];
        t.repeat.copy(old.repeat);
        t.offset.copy(old.offset);
        old.dispose();
        return t;
      })));
      jobs.push(fresh.then((t) => { material[key] = t; }));
    }
  });
  await Promise.all(jobs);
}
