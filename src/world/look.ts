import {
  CanvasTexture, Color, DataUtils, DoubleSide, EquirectangularReflectionMapping, Euler, MeshStandardMaterial, PMREMGenerator, RepeatWrapping, SRGBColorSpace,
  MeshBasicMaterial, TextureLoader, Vector3, type BufferGeometry, type DataTexture, type Material, type Mesh, type Texture, type WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { TOUCH } from '../core/device';
import { canUnpack, dressKit, packedKit, unpack } from './packed';
import { mapToWorld, sway, windowGlass } from './surfaces';

const at = (path: string) => `${import.meta.env.BASE_URL}${path}`;

/** Where the ground-floor shops end and the storeys above them begin, and how high each of those is. */
export const SHOP = 4.56;
export const FLOOR = 3.3;
/** Metres one picture of a facade covers: four bays wide, one storey high. */
const TILE = 12;

export type Brick = 'red' | 'dark' | 'tan';
export const BRICKS: Brick[] = ['red', 'dark', 'tan'];
const BRICK_SIZE: Record<Brick, number> = { red: 1.4, dark: 1, tan: 2 };

/** One piece of a model from the street kit, ready to be drawn many times. */
export interface Part { geometry: BufferGeometry; material: Material }

/** The sky, the sun and everything the city is made of. Loaded once, before the first frame. */
export interface Look {
  sky: Texture;
  /** The same sky blurred for reflections and soft light. */
  light: Texture;
  /** Turns the sky so that its sun stands where ours does. */
  turn: Euler;
  /** Unit vector toward the sun. */
  sun: Vector3;
  parts(name: string): Part[];
  material(name: string): Material;
  time: { value: number };
}

/** Finds the brightest spot of the sky picture and which way it lies. */
function findSun(sky: DataTexture): Vector3 {
  const { width, height, data } = sky.image as unknown as { width: number; height: number; data: Uint16Array };
  let best = 0;
  let spot = 0;
  for (let i = 0; i < width * height; i++) {
    const v = DataUtils.fromHalfFloat(data[i * 4 + 1]!);
    if (v > best) [best, spot] = [v, i];
  }
  const u = ((spot % width) + 0.5) / width;
  const row = (Math.floor(spot / width) + 0.5) / height;
  const up = (sky.flipY ? 0.5 - row : row - 0.5) * Math.PI;
  const around = (u - 0.5) * Math.PI * 2;
  return new Vector3(Math.cos(around) * Math.cos(up), Math.abs(Math.sin(up)), Math.sin(around) * Math.cos(up));
}

/** Four by four windows, the glass taking this share of the width. */
function towerWall(stone: string, glass: string, share: number): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const c = canvas.getContext('2d')!;
  c.fillStyle = stone;
  c.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    c.fillStyle = glass;
    c.globalAlpha = 0.7 + ((i * 7 + j * 5) % 4) * 0.1;
    c.fillRect(i * 64 + 32 * (1 - share), j * 64 + 14, 64 * share, 42);
  }
  const map = new CanvasTexture(canvas);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

/** Keeps snow off a material. */
export function dry<T extends Material>(m: T): T {
  m.defines = { ...m.defines, NO_SNOW: '' };
  return m;
}

/** For people: no snow, and never quite lost in the dark. */
export function lit<T extends Material>(m: T): T {
  m.defines = { ...m.defines, NO_SNOW: '', PERSON: '' };
  return m;
}

/** heading is where the sun should stand, as an angle from +x toward +z. */
export async function loadLook(renderer: WebGLRenderer, heading: number): Promise<Look> {
  const textures = new TextureLoader();
  const packed = await canUnpack(renderer);
  const picture = async (name: string, color = false) => {
    const t = packed && name.endsWith('.jpg') ? await unpack(name.slice(0, -4)) : await textures.loadAsync(at(`textures/${name}`));
    t.wrapS = t.wrapT = RepeatWrapping;
    t.anisotropy = 8;
    if (color) t.colorSpace = SRGBColorSpace;
    return t;
  };
  const surface = async (name: string, options: ConstructorParameters<typeof MeshStandardMaterial>[0] = {}) => {
    const [map, normalMap, arm] = await Promise.all([picture(`${name}.jpg`, true), picture(`${name}-normal.jpg`), picture(`${name}-arm.jpg`)]);
    return new MeshStandardMaterial({ map, normalMap, roughnessMap: arm, aoMap: arm, ...options });
  };
  const models = new GLTFLoader();
  const [sky, kit, trees, shop, copter, rooms, newYork, far, asphalt, pavement, stone, bark, leaves, shops, ...walls] = await Promise.all([
    new HDRLoader().loadAsync(at('textures/sky.hdr')),
    models.loadAsync(packed ? packedKit : at(`models/street-kit${TOUCH ? '-lite' : ''}.glb`)).then(async (kit) => {
      if (packed) await dressKit(kit.scene);
      return kit;
    }),
    models.loadAsync(at(`models/trees${TOUCH ? '-lite' : ''}.glb`)),
    models.loadAsync(at('models/shop.glb')),
    models.loadAsync(at('models/helicopter.glb')),
    models.loadAsync(at('models/rooms.glb')),
    models.loadAsync(at('models/newyork.glb')),
    TOUCH ? models.loadAsync(at('models/far.glb')) : null,
    surface('asphalt', { color: 0xb4bccb }), surface('pavement', { color: new Color(1.12, 1.27, 1.5) }), surface('stone'), surface('bark'),
    picture('leaves.webp', true), picture('facade-shops.webp', true),
    ...BRICKS.flatMap((b) => [surface(`brick-${b}`), picture(`facade-${b}.webp`, true)]),
  ]);
  sky.mapping = EquirectangularReflectionMapping;
  const maker = new PMREMGenerator(renderer);
  const light = maker.fromEquirectangular(sky).texture;
  maker.dispose();
  const found = findSun(sky);
  const turn = new Euler(0, Math.atan2(found.z, found.x) - heading, 0);
  const flat = Math.hypot(found.x, found.z);
  const sun = new Vector3(Math.cos(heading) * flat, found.y, Math.sin(heading) * flat);

  const time = { value: 0 };
  const own: Record<string, Material> = {
    plain: new MeshStandardMaterial({ roughness: 0.85 }),
    marking: new MeshStandardMaterial({ roughness: 0.75 }),
    glow: new MeshBasicMaterial({ toneMapped: false }),
    tank: new MeshStandardMaterial({ roughness: 0.95 }),
    ct_paint: new MeshStandardMaterial({ roughness: 0.68 }),
    ct_metal: new MeshStandardMaterial({ color: 0x23272a, roughness: 0.45, metalness: 0.7 }),
    ct_cloth: new MeshStandardMaterial({ roughness: 0.9, side: DoubleSide }),
    ct_lamp: new MeshStandardMaterial({ color: 0xfff2d8, roughness: 0.3 }),
    window: windowGlass(light, false),
    shop: windowGlass(light, true),
    gap: new MeshStandardMaterial({ color: 0x08090b, roughness: 0.6 }),
    /** Glass one can really see through, for places one can go into. */
    clear: new MeshStandardMaterial({ color: 0x0b1214, roughness: 0.03, envMap: light, envMapIntensity: 0.9, transparent: true, opacity: 0.17, depthWrite: false }),
    /** Rooms get less of the sky than the street does. */
    indoor: new MeshStandardMaterial({ roughness: 0.82, envMap: light, envMapIntensity: 0.5 }),
    ct_bark: bark,
    ct_leaves: sway(new MeshStandardMaterial({ map: leaves, alphaTest: 0.36, side: DoubleSide, roughness: 1, envMapIntensity: 0.7, vertexColors: true, color: 0xf2ffd8 }), time),
  };
  bark.map!.repeat.set(1, 0.5);
  for (const t of [bark.normalMap!, bark.roughnessMap!]) t.repeat.set(1, 0.5);

  const library = new Map<string, Part[]>();
  /** What each piece looks like from further away. */
  const plain = new Map<string, BufferGeometry>();
  far?.scene.traverse((o) => {
    const { of, part } = o.userData as { of?: string; part?: number };
    if (of !== undefined) plain.set(`${of}|${part}`, (o as Mesh).geometry);
  });
  for (const { scene } of [kit, trees, shop, copter, rooms, newYork]) {
    for (const node of scene.children) {
      const parts: Part[] = [];
      node.traverse((o) => {
        const mesh = o as Mesh<BufferGeometry, MeshStandardMaterial>;
        if (!mesh.isMesh) return;
        const { name } = mesh.material;
        const glass = /glass$/.test(name) && !/^(sh|ny)_/.test(name) ? (node.name.startsWith('shop') ? 'shop' : node.name.startsWith('wall') ? 'gap' : 'window') : name;
        if (/^(sh|gn|hl|ny)_/.test(name)) {
          mesh.material.envMap = light;
          mesh.material.envMapIntensity = 0.8;
          if (name === 'sh_glass') Object.assign(mesh.material, { transparent: true, opacity: 0.16, depthWrite: false });
        }
        const simple = plain.get(`${node.name}|${parts.length}`);
        if (simple) mesh.geometry.userData['far'] = simple;
        parts.push({ geometry: mesh.geometry, material: own[glass] ?? mesh.material });
      });
      library.set(node.name, parts);
    }
  }
  for (const [open, shut] of [['open_glass', 'shop_glass'], ['open_door', 'shop_open']] as const) {
    library.set(open, library.get(shut)!.map((p) => (p.material === own['shop'] ? { ...p, material: own['clear']! } : p)));
  }
  /** Wall panels come in one shape and three bricks. */
  BRICKS.forEach((brick, i) => {
    const wall = mapToWorld(walls[i * 2] as MeshStandardMaterial, BRICK_SIZE[brick], BRICK_SIZE[brick], 0, 0.5);
    for (const shape of ['single', 'double', 'wide', 'blank']) {
      library.set(`${brick}_${shape}`, library.get(`wall_${shape}`)!.map((p) => (p.material.name === 'ct_wall' ? { ...p, material: wall } : p)));
    }
    const map = walls[i * 2 + 1] as Texture;
    own[`facade_${brick}`] = mapToWorld(new MeshStandardMaterial({ map, roughness: 0.8 }), TILE, FLOOR, SHOP, 0, 'facade');
  });
  // Towers far away: rows of windows between stone piers, or sheets of glass.
  own['tower_stone'] = mapToWorld(new MeshStandardMaterial({ map: towerWall('#b3a58f', '#39424b', 0.5), roughness: 0.85, envMap: light, envMapIntensity: 0.7 }), 14, 14.4, 0, 0, 'stone');
  own['tower_blue'] = mapToWorld(new MeshStandardMaterial({ map: towerWall('#4b5b69', '#8fa9bd', 0.84), roughness: 0.25, metalness: 0.4, envMap: light, envMapIntensity: 1 }), 14, 14.4, 0, 0, 'glass');
  for (const [name, like] of [['ny_tower_lime', 'tower_stone'], ['ny_tower_glass', 'tower_blue']] as const) {
    for (const parts of library.values()) for (const p of parts) if (p.material.name === name) p.material = own[like]!;
  }
  own['facade_shops'] = mapToWorld(new MeshStandardMaterial({ map: shops, roughness: 0.5 }), TILE, 4.4, 0.16, 0, 'shops');
  own['asphalt'] = mapToWorld(asphalt, 3, 3, 0, 0.9);
  own['pavement'] = mapToWorld(pavement, 1.8, 1.8, 0, 0.6);
  own['stone'] = mapToWorld(stone, 3, 3, 0, 1);
  // Indoors it never snows.
  for (const m of [own['ct_leaves'], own['indoor'], own['clear'], own['shop'], own['window']]) dry(m!);
  for (const parts of library.values()) for (const p of parts) if (/^(sh|gn|hl)_/.test(p.material.name)) dry(p.material);
  return {
    sky, light, turn, sun, time,
    parts(name) {
      const found = library.get(name);
      if (!found) throw new Error(`Nothing called ${name} in the street kit`);
      return found;
    },
    material(name) {
      const found = own[name];
      if (!found) throw new Error(`No material called ${name}`);
      return found;
    },
  };
}
