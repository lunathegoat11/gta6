import { BufferAttribute, Color, Quaternion, Vector3, type BufferGeometry, type MeshStandardMaterial } from 'three';
import type { Look } from '../people/looks';
import { bodies } from './bodies';
import { BONES, makeSkeleton, type BoneName } from './skeleton';
import { clothes } from './wounds';

/*
 * Someone behind the wheel. Nobody sees their legs move, so they are bent into the seat once and then drawn as a
 * plain shape. The hips sit at the origin and the hands are on a wheel in front of them.
 */

const known = new Map<string, BufferGeometry>();
const dye = new Color();
const DOWN = new Vector3(0, -1, 0);

function sit(name: string): BufferGeometry {
  const { geometry, joints } = bodies.get(name)!;
  const skeleton = makeSkeleton(joints);
  const bone = (n: BoneName) => skeleton.bones[BONES.indexOf(n)]!;
  const lean = (n: BoneName, angle: number) => bone(n).quaternion.setFromAxisAngle(new Vector3(1, 0, 0), angle);
  bone('Hips').position.set(0, 0, 0);
  // A little back, with the head up again.
  lean('Hips', -0.14);
  lean('Spine1', 0.04);
  lean('Neck', 0.06);
  lean('Head', 0.05);
  /** Points a limb some way in the space of the car. The bones above it have to be turned already. */
  const aim = (n: BoneName, rest: Vector3, x: number, y: number, z: number) => {
    const b = bone(n);
    b.parent!.updateWorldMatrix(true, false);
    const above = b.parent!.getWorldQuaternion(new Quaternion());
    b.quaternion.setFromUnitVectors(rest, new Vector3(x, y, z).normalize()).premultiply(above.invert());
  };
  for (const [side, s] of [['Left', 1], ['Right', -1]] as const) {
    const out = new Vector3(s, 0, 0);
    aim(`${side}UpLeg`, DOWN, s * 0.14, 0.12, 1);
    aim(`${side}Leg`, DOWN, s * 0.02, -0.72, 0.69);
    aim(`${side}Foot`, new Vector3(0, 0, 1), 0, 0.35, 0.94);
    aim(`${side}Arm`, out, s * 0.2, -0.72, 0.6);
    aim(`${side}ForeArm`, out, -s * 0.3, 0.32, 0.88);
    aim(`${side}Hand`, out, -s * 0.25, 0.42, 0.85);
  }
  skeleton.bones[0]!.updateMatrixWorld(true);
  const g = geometry.clone();
  const [p, n] = [g.getAttribute('position') as BufferAttribute, geometry.getAttribute('normal')];
  const normals = new Float32Array(p.count * 3);
  const [index, weight] = [geometry.getAttribute('skinIndex'), geometry.getAttribute('skinWeight')];
  const [from, to, turned, moved, one] = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  const matrices = skeleton.bones.map((b, i) => b.matrixWorld.clone().multiply(skeleton.boneInverses[i]!));
  g.setAttribute('aRest', new BufferAttribute(Float32Array.from(p.array), 3));
  for (let i = 0; i < p.count; i++) {
    from.fromBufferAttribute(p, i);
    turned.fromBufferAttribute(n, i);
    to.set(0, 0, 0);
    moved.set(0, 0, 0);
    for (let k = 0; k < 4; k++) {
      const w = weight.getComponent(i, k);
      if (w === 0) continue;
      const m = matrices[index.getComponent(i, k)]!;
      to.addScaledVector(one.copy(from).applyMatrix4(m), w);
      moved.addScaledVector(one.copy(turned).transformDirection(m), w);
    }
    p.setXYZ(i, to.x, to.y, to.z);
    moved.normalize().toArray(normals, i * 3);
  }
  g.setAttribute('normal', new BufferAttribute(normals, 3));
  for (const spare of ['skinIndex', 'skinWeight', 'aFace']) g.deleteAttribute(spare);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

const dressed = new Map<string, MeshStandardMaterial>();

/** Shape and clothes of someone at the wheel, or null while the realistic bodies are not loaded. */
export function seated(look: Look): { geometry: BufferGeometry; material: MeshStandardMaterial } | null {
  const body = bodies.get(look.body);
  if (!body) return null;
  let geometry = known.get(look.body);
  if (!geometry) known.set(look.body, (geometry = sit(look.body)));
  const { top, pants, shoes } = look.dyed ?? {};
  const key = [look.body, top, pants, shoes].join();
  let material = dressed.get(key);
  if (!material) {
    const made = clothes(body, true);
    [top, pants, shoes].forEach((c, i) => {
      if (c === undefined) return;
      dye.set(c);
      made.dyes[i]!.set(dye.r, dye.g, dye.b, 1);
    });
    // Little daylight gets into a car, and none of it is worked out. This stands in for it.
    made.material.emissive.set(0xffffff);
    made.material.emissiveMap = body.map;
    made.material.emissiveIntensity = 0.16;
    dressed.set(key, (material = made.material));
  }
  return { geometry, material };
}
