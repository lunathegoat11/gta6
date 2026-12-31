/*
 * Turns the Mixamo downloads in assets/mixamo into src/player/clips.json, which is what the game loads.
 *   node tools/bake-clips.mjs
 * Only movement is kept: no mesh, no fingers. Every bone's rest pose becomes "no rotation" in a plain
 * T-pose facing +z, so clothes can be modelled in ordinary coordinates. Units become metres.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { AnimationMixer, Quaternion, Vector3 } from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';

globalThis.window ??= globalThis;
globalThis.document ??= { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };

const SIDES = (side) => ['Shoulder', 'Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot', 'ToeBase'].map((b) => side + b);
const BONES = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', ...SIDES('Left'), ...SIDES('Right')];
const PARENT = { Spine: 'Hips', Spine1: 'Spine', Spine2: 'Spine1', Neck: 'Spine2', Head: 'Neck' };
for (const s of ['Left', 'Right']) {
  Object.assign(PARENT, {
    [`${s}Shoulder`]: 'Spine2', [`${s}Arm`]: `${s}Shoulder`, [`${s}ForeArm`]: `${s}Arm`, [`${s}Hand`]: `${s}ForeArm`,
    [`${s}UpLeg`]: 'Hips', [`${s}Leg`]: `${s}UpLeg`, [`${s}Foot`]: `${s}Leg`, [`${s}ToeBase`]: `${s}Foot`,
  });
}
/** stays: dances around one spot, so whatever ground it gains is taken out again. travel: moves over the ground, which the game does itself. highest: hips may not rise above this, for the same reason. */
const CLIPS = {
  idle: { file: 'idle', fps: 15 },
  look: { file: 'look', fps: 15 },
  walk: { file: 'xbot_walk', fps: 30, travel: true },
  run: { file: 'run', fps: 30, travel: true },
  jump: { file: 'jump', fps: 30, highest: 1.04 },
  fall: { file: 'fall', fps: 30 },
  punch: { file: 'punch', fps: 30 },
  guard: { file: 'guard', fps: 30 },
  hit: { file: 'hit', fps: 30 },
  house: { file: 'house', fps: 20, stays: true },
  dance: { file: 'dance', fps: 20, stays: true },
  hiphop: { file: 'hiphop', fps: 20, stays: true },
};

const load = (file) => {
  const b = readFileSync(new URL(`../assets/mixamo/${file}.fbx`, import.meta.url));
  return new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
};
const bonesOf = (root) => {
  const found = {};
  root.traverse((o) => { if (o.isBone) found[o.name.replace('mixamorig', '')] = o; });
  return BONES.map((n) => found[n]);
};
const pack = (numbers) => Buffer.from(Int16Array.from(numbers).buffer).toString('base64');
const round = (n) => Math.round(n * 1e4) / 1e4;

const body = load(CLIPS.walk.file);
body.updateMatrixWorld(true);
const rest = bonesOf(body).map((b) => ({ at: b.getWorldPosition(new Vector3()).divideScalar(100), turn: b.getWorldQuaternion(new Quaternion()) }));
const parents = BONES.map((n) => BONES.indexOf(PARENT[n]));
const out = {
  bones: BONES.map((name, i) => {
    const from = parents[i] < 0 ? new Vector3() : rest[parents[i]].at;
    return { name, parent: parents[i], at: rest[i].at.clone().sub(from).toArray().map(round) };
  }),
  clips: {},
};

for (const [name, { file, fps, travel, highest, stays }] of Object.entries(CLIPS)) {
  const root = load(file);
  const clip = root.animations[0];
  const bones = bonesOf(root);
  const mixer = new AnimationMixer(root);
  mixer.clipAction(clip).play();
  const frames = Math.round(clip.duration * fps);
  const turns = [];
  const hips = [];
  let worst = 0;
  const start = new Vector3();
  const end = new Vector3();
  const pose = (t) => {
    mixer.setTime(Math.min(t, clip.duration * 0.99999));
    root.updateMatrixWorld(true);
  };
  pose(0);
  bones[0].getWorldPosition(start);
  pose(clip.duration);
  bones[0].getWorldPosition(end);
  const distance = travel ? (end.z - start.z) / 100 : 0;
  for (let f = 0; f <= frames; f++) {
    pose((f / frames) * clip.duration);
    const world = bones.map((b, i) => b.getWorldQuaternion(new Quaternion()).multiply(rest[i].turn.clone().invert()));
    const p = bones[0].getWorldPosition(new Vector3()).divideScalar(100);
    // Check: following the new bones from the hips has to end up where Mixamo's own toes are.
    const at = [];
    BONES.forEach((_, i) => {
      at[i] = i === 0 ? p.clone() : new Vector3(...out.bones[i].at).applyQuaternion(world[parents[i]]).add(at[parents[i]]);
      worst = Math.max(worst, at[i].distanceTo(bones[i].getWorldPosition(new Vector3()).divideScalar(100)));
    });
    p.z -= distance * (f / frames);
    if (stays) {
      p.x -= (start.x + (end.x - start.x) * (f / frames)) / 100;
      p.z -= (start.z + (end.z - start.z) * (f / frames)) / 100;
    }
    if (highest) p.y = Math.min(p.y, highest);
    hips.push(...p.toArray().map((n) => Math.round(n * 1e4)));
    world.forEach((q, i) => {
      const local = parents[i] < 0 ? q.clone() : world[parents[i]].clone().invert().multiply(q);
      turns.push(...local.normalize().toArray().map((n) => Math.round(n * 32767)));
    });
  }
  out.clips[name] = { duration: round(clip.duration), frames: frames + 1, distance: round(distance), hips: pack(hips), turns: pack(turns) };
  console.log(name.padEnd(6), `${clip.duration.toFixed(2)} s`, `${frames + 1} frames`, `travels ${distance.toFixed(2)} m`, `error ${(worst * 1000).toFixed(1)} mm`);
}
const text = JSON.stringify(out);
writeFileSync(new URL('../src/player/clips.json', import.meta.url), text + '\n');
console.log(`${(text.length / 1024).toFixed(0)} KB`);
