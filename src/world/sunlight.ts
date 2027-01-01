import { QUALITY } from '../core/device';
import { DirectionalLight, ShaderChunk, type Bone, type Camera, type Mesh, type Object3D, type Scene, type Vector3 } from 'three';

/*
 * One sun, two shadow maps. The city's is large and drawn once, then again only when something has been
 * knocked over. The other covers the surroundings of the player and is drawn every frame, with just the
 * cars and people in it. Lighting looks both up and takes the darker, by way of a light of no strength
 * that comes first and hands its shadow on.
 */
const LOOKUP = 'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ]';
const chunk = ShaderChunk.lights_fragment_begin;
if (!chunk.includes(LOOKUP)) throw new Error('three.js changed how it looks up sunlight shadows');
const start = chunk.indexOf(LOOKUP);
const end = chunk.indexOf(';', start) + 1;
const shadow = chunk.slice(start, end).replace('directLight.color *= ', '');
// Nothing that faces away from the sun needs to know whether something else is in its way.
const FACING = 'dot( geometryNormal, directLight.direction ) > 0.0';
const both = `
float movingShadow = 1.0;
${chunk.slice(0, start)}
#if UNROLLED_LOOP_INDEX == 0
  movingShadow = ${FACING} ? ${shadow.slice(0, -1)} : 1.0;
#else
  directLight.color *= ${FACING} ? movingShadow * ( ${shadow.slice(0, -1)} ) : 0.0;
#endif
${chunk.slice(end)}`;
/*
 * Every surface works through every lamp there is, also those that are off or far away: police lights, explosions, shots,
 * headlights. On a phone that took longer than all the rest. So lamps that don't reach a spot are passed over, and so is
 * the light of no strength.
 */
const SHINE = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
const pieces = both.split(SHINE);
if (pieces.length !== 5) throw new Error('three.js changed how it adds up its lights');
const [lamps, spots, suns, far, rest] = pieces as [string, string, string, string, string];
ShaderChunk.lights_fragment_begin = `${lamps}if ( directLight.visible ) { ${SHINE} }${spots}if ( directLight.visible ) { ${SHINE} }${suns}${SHINE}${far}
#if UNROLLED_LOOP_INDEX > 0
  if ( directLight.color.r + directLight.color.g + directLight.color.b > 0.0 ) { ${SHINE} }
#endif
${rest}`;

const AROUND = 48; // metres from the middle of the view that cars and people cast shadows

export class Sunlight {
  readonly city = new DirectionalLight(0xffcf98, 5.6);
  private near = new DirectionalLight(0xffffff, 0);
  private casters: Object3D[] = [];
  private standing: Object3D[] | null = null;
  private cast: boolean | null = null;
  private stale = true;

  /** toward is the unit vector to the sun. */
  constructor(scene: Scene, private toward: Vector3) {
    const { city, near } = this;
    city.position.copy(toward).multiplyScalar(210);
    city.shadow.mapSize.set(QUALITY.cityShadow, QUALITY.cityShadow);
    city.shadow.normalBias = 0.1;
    Object.assign(city.shadow.camera, { left: -118, right: 118, top: 100, bottom: -75, near: 5, far: 460 });
    near.shadow.mapSize.set(QUALITY.nearShadow, QUALITY.nearShadow);
    near.shadow.normalBias = 0.03;
    near.shadow.bias = -0.0004;
    Object.assign(near.shadow.camera, { left: -AROUND, right: AROUND, top: AROUND, bottom: -AROUND, near: 1, far: 190 });
    for (const light of [near, city]) {
      light.castShadow = true;
      light.shadow.autoUpdate = false;
    }
    scene.add(near, near.target, city); // near first: its shadow is needed when city's turn comes
  }

  /** The sun has moved on. */
  stand(toward: Vector3): void {
    this.toward.copy(toward);
    this.city.position.copy(toward).multiplyScalar(210);
    this.stale = true;
  }

  /** Something solid moved for good: the city's shadows have to be drawn again. */
  refresh(): void {
    this.stale = true;
  }

  /** Before each frame. still and moving hold everything that casts shadows. */
  aim(still: Object3D, moving: readonly Object3D[], camera: Camera, focus: Vector3): void {
    const { city, near } = this;
    const redraw = this.stale;
    this.stale = false;
    city.shadow.needsUpdate = redraw;
    near.shadow.needsUpdate = !redraw;
    // Everything in the scene is offered to both maps, so what doesn't belong is switched off for the frame.
    this.standing ??= (() => {
      const all: Object3D[] = [];
      still.traverse((o) => { if (o.userData['casts']) all.push(o); });
      return all;
    })();
    if (this.cast !== redraw) for (const o of this.standing) o.castShadow = redraw;
    this.cast = redraw;
    this.casters.length = 0;
    const gather = (o: Object3D): void => {
      if (o.userData['casts'] === false || (o as Bone).isBone) return;
      if ((o as Mesh).isMesh) this.casters.push(o);
      for (const c of o.children) gather(c);
    };
    for (const m of moving) gather(m);
    for (const o of this.casters) o.castShadow = !redraw;
    // Steps of a whole shadow pixel, or edges would crawl as the player walks.
    const pixel = (AROUND * 2) / near.shadow.mapSize.x;
    camera.getWorldDirection(near.target.position).setY(0).normalize().multiplyScalar(AROUND * 0.45).add(focus);
    near.target.position.divideScalar(pixel * 8).round().multiplyScalar(pixel * 8);
    near.position.copy(this.toward).multiplyScalar(95).add(near.target.position);
  }
}
