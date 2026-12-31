/*
 * Turns characters from the Microsoft Rocketbox library (MIT) into public/models/people.bin and people.json.
 *   node tools/bake-people.mjs <folder with fbx files>
 * Every body is put into the T-pose of src/player/clips.json: the same bones, facing +z, none of them turned.
 * So one set of clips moves everybody, though each keeps their own proportions. Fingers curl a little and then
 * follow the hand. Units become metres.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { BufferAttribute, BufferGeometry, Matrix4, Quaternion, Vector3 } from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

globalThis.window ??= globalThis;
globalThis.document ??= { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };

const folder = process.argv[2];
const { bones } = JSON.parse(readFileSync(new URL('../src/player/clips.json', import.meta.url)));
const NAMES = bones.map((b) => b.name);
const V = (a) => new Vector3(...a);
const SOURCE = { Hips: 'Pelvis', Spine: 'Spine', Spine1: 'Spine1', Spine2: 'Spine2', Neck: 'Neck', Head: 'Head' };
for (const [side, s] of [['Left', 'L'], ['Right', 'R']]) {
  Object.assign(SOURCE, {
    [`${side}Shoulder`]: `${s}_Clavicle`, [`${side}Arm`]: `${s}_UpperArm`, [`${side}ForeArm`]: `${s}_Forearm`, [`${side}Hand`]: `${s}_Hand`,
    [`${side}UpLeg`]: `${s}_Thigh`, [`${side}Leg`]: `${s}_Calf`, [`${side}Foot`]: `${s}_Foot`, [`${side}ToeBase`]: `${s}_Toe0`,
  });
}
/** Where each part of the texture sheet lies: left, top and size in pixels, of 1536 by 1024. */
const CELLS = { body: [0, 0, 1024], head: [1024, 0, 512], opacity: [1024, 512, 256], helmet: [1280, 512, 256], hat: [1280, 512, 256], equipment: [1024, 768, 256], pistol: null };
const [W, H] = [1536, 1024];

const people = {};
const chunks = [];
let offset = 0;
const push = (array) => {
  const at = offset;
  const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
  const padded = Buffer.alloc(Math.ceil(bytes.length / 4) * 4);
  bytes.copy(padded);
  chunks.push(padded);
  offset += padded.length;
  return [at, array.length];
};

for (const file of readdirSync(folder).filter((f) => f.endsWith('.fbx')).sort()) {
  const name = file.slice(0, -4);
  const b = readFileSync(`${folder}/${file}`);
  const root = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
  root.updateMatrixWorld(true);
  const src = {};
  root.traverse((o) => { if (o.isBone) src[o.name.replace(/^Bip0?1_/, '')] ??= o; });
  const at = (n) => src[n].getWorldPosition(new Vector3()).divideScalar(100);

  // How far each bone has to be turned from the pose it comes in.
  const turn = {};
  const align = (from, to) => new Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize());
  const frame = (along, across) => {
    const x = along.clone().normalize();
    const y = new Vector3().crossVectors(across, x).normalize();
    return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, new Vector3().crossVectors(x, y)));
  };
  for (const n of ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head']) turn[n] = new Quaternion();
  const rest = (n) => V(bones[NAMES.indexOf(n)].at);
  for (const [side, s, sign] of [['Left', 'L', 1], ['Right', 'R', -1]]) {
    const out = new Vector3(sign, 0, 0);
    turn[`${side}Shoulder`] = align(at(`${s}_UpperArm`).sub(at(`${s}_Clavicle`)), new Vector3(sign, -0.1, -0.12));
    turn[`${side}Arm`] = align(at(`${s}_Forearm`).sub(at(`${s}_UpperArm`)), out);
    turn[`${side}ForeArm`] = align(at(`${s}_Hand`).sub(at(`${s}_Forearm`)), out);
    // The hand lies flat, palm down, with the index finger in front.
    const across = at(`${s}_Finger1`).sub(at(`${s}_Finger4`));
    turn[`${side}Hand`] = frame(out, new Vector3(0, 0, 1)).multiply(frame(at(`${s}_Finger2`).sub(at(`${s}_Hand`)), across).invert());
    turn[`${side}UpLeg`] = align(at(`${s}_Calf`).sub(at(`${s}_Thigh`)), rest(`${side}Leg`));
    turn[`${side}Leg`] = align(at(`${s}_Foot`).sub(at(`${s}_Calf`)), rest(`${side}Foot`));
    const toes = at(`${s}_Toe0`).sub(at(`${s}_Foot`));
    turn[`${side}Foot`] = turn[`${side}ToeBase`] = align(new Vector3(toes.x, 0, toes.z), new Vector3(0, 0, 1));
  }
  // Where the joints end up.
  const joint = {};
  const hips = at('L_Thigh').add(at('R_Thigh')).multiplyScalar(0.5);
  hips.y += 0.06;
  const place = (n) => (n === 'Hips' ? hips.clone() : at(SOURCE[n]));
  bones.forEach(({ name: n, parent }) => {
    if (parent < 0) return void (joint[n] = hips.clone());
    const p = NAMES[parent];
    joint[n] = place(n).sub(place(p)).applyQuaternion(turn[p]).add(joint[p]);
  });

  // For every source bone: the matrix from the pose it comes in to the T-pose, and which of our bones it follows.
  const moves = new Map();
  const follow = new Map();
  const target = (o) => Object.keys(SOURCE).find((n) => src[SOURCE[n]] === o);
  const move = (o) => {
    if (moves.has(o)) return moves.get(o);
    const own = target(o);
    let m;
    if (own) {
      m = new Matrix4().makeTranslation(joint[own]).multiply(new Matrix4().makeRotationFromQuaternion(turn[own])).multiply(new Matrix4().makeTranslation(place(own).negate()));
      follow.set(o, NAMES.indexOf(own));
    } else if (o.parent?.isBone) {
      m = move(o.parent).clone();
      follow.set(o, follow.get(o.parent));
      const finger = o.name.match(/_([LR])_Finger(\d)(\d?)$/);
      if (finger) {
        // A relaxed hand is never flat.
        const pivot = o.getWorldPosition(new Vector3()).divideScalar(100).applyMatrix4(m);
        const thumb = finger[2] === '0';
        const bend = (thumb ? 0.12 : [0.3, 0.42, 0.3][Number(finger[3] || 0)]) * (finger[1] === 'L' ? -1 : 1);
        m.premultiply(new Matrix4().makeTranslation(pivot).multiply(new Matrix4().makeRotationZ(bend)).multiply(new Matrix4().makeTranslation(pivot.clone().negate())));
      }
    } else {
      m = new Matrix4();
      follow.set(o, 0);
    }
    moves.set(o, m);
    return m;
  };

  // Eyelids and jaw: the skeleton has no bones for them, so the game bends them itself. How much each point follows.
  const FACE = [/EyeBlinkTop$/, /EyeBlinkBottom$/, /MJaw$|MBottomLip$|MouthBottom$|MTongue$/];
  const faces = [];
  const positions = [];
  const normals = [];
  const uvs = [];
  const skin = [];
  const weights = [];
  const strange = new Set();
  root.traverse((mesh) => {
    if (!mesh.isSkinnedMesh) return;
    const g = mesh.geometry;
    const materials = [mesh.material].flat();
    const parts = g.groups.length ? g.groups : [{ start: 0, count: g.attributes.position.count, materialIndex: 0 }];
    const list = mesh.skeleton.bones;
    const p = new Vector3();
    const q = new Vector3();
    const sum = new Vector3();
    const n = new Vector3();
    const nsum = new Vector3();
    for (const { start, count, materialIndex } of parts) {
      const kind = materials[materialIndex].name.split('_').pop().toLowerCase();
      const cell = CELLS[kind];
      if (cell === undefined) strange.add(materials[materialIndex].name);
      if (!cell) continue;
      for (let i = start; i < start + count; i++) {
        p.fromBufferAttribute(g.attributes.position, i).applyMatrix4(mesh.matrixWorld).divideScalar(100);
        n.fromBufferAttribute(g.attributes.normal, i).transformDirection(mesh.matrixWorld);
        sum.set(0, 0, 0);
        nsum.set(0, 0, 0);
        const share = new Map();
        const lids = [0, 0, 0];
        for (let k = 0; k < 4; k++) {
          const w = g.attributes.skinWeight.getComponent(i, k);
          if (w <= 0) continue;
          const bone = list[g.attributes.skinIndex.getComponent(i, k)];
          const m = move(bone);
          FACE.forEach((f, which) => { if (f.test(bone.name)) lids[which] += w; });
          if (/MouthCorner$/.test(bone.name)) lids[2] += w * 0.45;
          sum.addScaledVector(q.copy(p).applyMatrix4(m), w);
          nsum.addScaledVector(q.copy(n).transformDirection(m), w);
          share.set(follow.get(bone), (share.get(follow.get(bone)) ?? 0) + w);
        }
        faces.push(...lids, 0);
        positions.push(sum.x, sum.y, sum.z);
        nsum.normalize();
        normals.push(nsum.x, nsum.y, nsum.z);
        const wrap = (v) => (v >= 0 && v <= 1 ? v : v - Math.floor(v));
        const [cx, cy, size] = cell;
        const inset = (v) => Math.min(size - 1.5, Math.max(1.5, v * size));
        uvs.push((cx + inset(wrap(g.attributes.uv.getX(i)))) / W, 1 - (cy + inset(1 - wrap(g.attributes.uv.getY(i)))) / H);
        const four = [...share].sort((x, y) => y[1] - x[1]).slice(0, 4);
        const total = four.reduce((t, [, w]) => t + w, 0);
        for (let k = 0; k < 4; k++) {
          skin.push(four[k]?.[0] ?? 0);
          weights.push((four[k]?.[1] ?? 0) / total);
        }
      }
    }
  });
  // Soles on the ground.
  let floor = Infinity;
  let top = 0;
  for (let i = 1; i < positions.length; i += 3) {
    floor = Math.min(floor, positions[i]);
    top = Math.max(top, positions[i]);
  }
  for (let i = 1; i < positions.length; i += 3) positions[i] -= floor;
  for (const j of Object.values(joint)) j.y -= floor;

  // The most any lid point follows its bone; that point has to close all the way.
  const most = [0, 1].map((k) => Math.max(0.01, ...faces.filter((_, i) => i % 4 === k)));
  for (let i = 0; i < faces.length; i++) if (i % 4 < 2) faces[i] /= most[i % 4];
  /** Height and depth of something in the head, which is never turned. */
  const spot = (n) => {
    const p = at(n).applyMatrix4(move(src[n]));
    return [+(p.y - floor).toFixed(4), +p.z.toFixed(4)];
  };
  const [eye, jaw, lid, under] = ['LEye', 'MJaw', 'LEyeBlinkTop', 'LEyeBlinkBottom'].map(spot);
  const slope = ([y, z]) => Math.atan2(y - eye[0], z - eye[1]);

  let g = new BufferGeometry();
  g.setAttribute('face', new BufferAttribute(Float32Array.from(faces), 4));
  g.setAttribute('position', new BufferAttribute(Float32Array.from(positions), 3));
  g.setAttribute('normal', new BufferAttribute(Float32Array.from(normals), 3));
  g.setAttribute('uv', new BufferAttribute(Float32Array.from(uvs), 2));
  g.setAttribute('skinIndex', new BufferAttribute(Uint8Array.from(skin), 4));
  g.setAttribute('skinWeight', new BufferAttribute(Float32Array.from(weights), 4));
  g = mergeVertices(g, 1e-4);
  const a = g.attributes;
  people[name] = {
    height: +(top - floor).toFixed(3),
    face: { eye, jaw, close: +(slope(lid) - slope(under)).toFixed(3) },
    lids: push(Uint8Array.from(a.face.array, (v) => Math.round(v * 255))),
    joints: bones.map(({ name: n, parent }) => joint[n].clone().sub(parent < 0 ? new Vector3() : joint[NAMES[parent]]).toArray().map((v) => +v.toFixed(4))),
    position: push(Int16Array.from(a.position.array, (v) => Math.round(v * 14000))), // up to 2.3 m
    normal: push(Int8Array.from(a.normal.array, (v) => Math.round(v * 127))),
    uv: push(Uint16Array.from(a.uv.array, (v) => Math.round(v * 65535))),
    skin: push(Uint8Array.from(a.skinIndex.array)),
    weight: push(Uint8Array.from(a.skinWeight.array, (v) => Math.round(v * 255))),
    index: push(Uint16Array.from(g.index.array)),
  };
  console.log(name.padEnd(20), `${(top - floor).toFixed(2)} m`, `${a.position.count} points`, `${g.index.count / 3} triangles`, `hips ${joint.Hips.y.toFixed(3)}`, strange.size ? `no texture for ${[...strange]}` : '');
}
writeFileSync(new URL('../public/models/people.bin', import.meta.url), Buffer.concat(chunks));
writeFileSync(new URL('../public/models/people.json', import.meta.url), JSON.stringify(people) + '\n');
console.log(`${(offset / 1e6).toFixed(1)} MB`);
