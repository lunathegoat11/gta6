import { AnimationClip, Bone, Matrix4, QuaternionKeyframeTrack, Skeleton, Vector3, VectorKeyframeTrack } from 'three';
import data from './clips.json';

/*
 * The skeleton everybody shares and the Mixamo clips that move it, as written by tools/bake-clips.mjs.
 * At rest it stands in a T-pose facing +z with its feet at the origin, left hand toward +x, and no bone is turned.
 */

export type BoneName = 'Hips' | 'Spine' | 'Spine1' | 'Spine2' | 'Neck' | 'Head' | `${'Left' | 'Right'}${
  'Shoulder' | 'Arm' | 'ForeArm' | 'Hand' | 'UpLeg' | 'Leg' | 'Foot' | 'ToeBase'}`;
export type ClipName = keyof typeof data.clips;

export const BONES = data.bones.map((b) => b.name as BoneName);
/** Where each bone starts in the T-pose. */
export const REST: Vector3[] = [];
for (const b of data.bones) REST.push(new Vector3(...(b.at as [number, number, number])).add(REST[b.parent] ?? new Vector3()));

const INVERSES = REST.map((at) => new Matrix4().makeTranslation(-at.x, -at.y, -at.z));
const LEGS = /Hips|Leg|Foot|Toe/;

/** A skeleton of one's own. The first bone is the root of the rest. */
export function makeSkeleton(joints?: readonly Vector3[]): Skeleton {
  const bones = data.bones.map((b, i) => {
    const bone = new Bone();
    bone.name = b.name;
    if (joints) bone.position.copy(joints[i]!);
    else bone.position.set(...(b.at as [number, number, number]));
    return bone;
  });
  data.bones.forEach((b, i) => bones[b.parent]?.add(bones[i]!));
  if (!joints) return new Skeleton(bones, INVERSES);
  const rest: Vector3[] = [];
  data.bones.forEach((b, i) => rest.push(joints[i]!.clone().add(rest[b.parent] ?? new Vector3())));
  return new Skeleton(bones, rest.map((at) => new Matrix4().makeTranslation(-at.x, -at.y, -at.z)));
}

function unpack(text: string, scale: number): Float32Array {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  return Float32Array.from(new Int16Array(bytes.buffer), (n) => n / scale);
}

export interface Clip {
  duration: number;
  /** Ground covered in one round, for clips that walk or run. */
  distance: number;
  whole: AnimationClip;
  /** The same movement for one half of the body only, so people can throw a punch while walking. */
  upper: AnimationClip;
  legs: AnimationClip;
}

const made = new Map<ClipName, Clip>();

export function clip(name: ClipName): Clip {
  const known = made.get(name);
  if (known) return known;
  const { duration, distance, frames, hips, turns } = data.clips[name];
  const times = Float32Array.from({ length: frames }, (_, i) => (i / (frames - 1)) * duration);
  const all = unpack(turns, 32767);
  const n = BONES.length;
  const tracks = BONES.map((bone, b) => {
    const values = new Float32Array(frames * 4);
    for (let f = 0; f < frames; f++) values.set(all.subarray((f * n + b) * 4, (f * n + b) * 4 + 4), f * 4);
    return new QuaternionKeyframeTrack(`${bone}.quaternion`, times as unknown as number[], values as unknown as number[]);
  });
  const sway = new VectorKeyframeTrack('Hips.position', times as unknown as number[], unpack(hips, 1e4) as unknown as number[]);
  const result: Clip = {
    duration, distance,
    whole: new AnimationClip(name, duration, [...tracks, sway]),
    upper: new AnimationClip(`${name} upper`, duration, tracks.filter((t) => !LEGS.test(t.name))),
    legs: new AnimationClip(`${name} legs`, duration, [...tracks.filter((t) => LEGS.test(t.name)), sway]),
  };
  made.set(name, result);
  return result;
}
