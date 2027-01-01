import {
  BufferAttribute, BufferGeometry, SRGBColorSpace, TextureLoader, Vector3, type Texture, type WebGLRenderer,
} from 'three';
import { canUnpack, unpack } from '../world/packed';

/** A realistic person: their shape in the T-pose, their own proportions, and the sheet with skin and clothes. */
export interface Body {
  geometry: BufferGeometry;
  /** Where each bone sits from its parent, in the order of BONES. */
  joints: Vector3[];
  map: Texture;
  normalMap: Texture;
  /** Height and depth of the eyes and of the hinge of the jaw, and the angle a lid turns to close. */
  face: { eye: [number, number]; jaw: [number, number]; close: number };
}

type Span = [offset: number, length: number];
interface Entry { height: number; face: Body['face']; lids: Span; joints: [number, number, number][]; position: Span; normal: Span; uv: Span; skin: Span; weight: Span; index: Span }

/** Filled by loadBodies. While it is empty, as in tests, people are drawn from simple shapes. */
export const bodies = new Map<string, Body>();

/** Everyone there is, made by tools/bake-people.mjs from Microsoft's Rocketbox characters. */
export async function loadBodies(renderer: WebGLRenderer): Promise<void> {
  const at = (path: string) => `${import.meta.env.BASE_URL}${path}`;
  const [list, data] = await Promise.all([
    fetch(at('models/people.json')).then((r) => r.json() as Promise<Record<string, Entry>>),
    fetch(at('models/people.bin')).then((r) => r.arrayBuffer()),
  ]);
  const textures = new TextureLoader();
  const packed = await canUnpack(renderer);
  const sheet = (name: string) => packed ? unpack(`people/${name}`) : textures.loadAsync(at(`textures/people/${name}.webp`));
  await Promise.all(Object.entries(list).map(async ([name, e]) => {
    const [map, normalMap] = await Promise.all([sheet(`${name}.color`), sheet(`${name}.normal`)]);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 4;
    for (const t of [map, normalMap]) renderer.initTexture(t);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(Float32Array.from(new Int16Array(data, ...e.position), (v) => v / 14000), 3));
    g.setAttribute('normal', new BufferAttribute(new Int8Array(data, ...e.normal), 3, true));
    g.setAttribute('uv', new BufferAttribute(new Uint16Array(data, ...e.uv), 2, true));
    g.setAttribute('skinIndex', new BufferAttribute(new Uint8Array(data, ...e.skin), 4));
    g.setAttribute('skinWeight', new BufferAttribute(new Uint8Array(data, ...e.weight), 4, true));
    g.setAttribute('aFace', new BufferAttribute(new Uint8Array(data, ...e.lids), 4, true));
    g.setIndex(new BufferAttribute(new Uint16Array(data, ...e.index), 1));
    bodies.set(name, { geometry: g, joints: e.joints.map((j) => new Vector3(...j)), map, normalMap, face: e.face });
  }));
}
