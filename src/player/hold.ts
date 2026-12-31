import { Matrix4, Quaternion, Vector3, type Bone } from 'three';
import type { Player } from './player';
import { BONES, REST, type BoneName } from './skeleton';

/*
 * Holding a gun up: the hands go to the grip and the fore-end, the elbows bend to fit, the chest turns and
 * the head looks along the barrel. Done after the clips have moved the body, so it stays steady on the move.
 * Everything here is in the space of the body, which faces +z with its left toward +x.
 */

interface Hold {
  /** The grip, from the middle of the shoulders: to the side, up, and forward. */
  grip: [number, number, number];
  /** The other hand, from the grip: to the side, up, and along the barrel. */
  other: [number, number, number];
  /** How far the left shoulder comes forward, radians. */
  turn: number;
  /** Palm up under a fore-end, or around the other hand. */
  under: boolean;
}

const HOLDS: Record<Player['gun'], Hold> = {
  pistol: { grip: [-0.04, 0.06, 0.47], other: [0.035, -0.035, -0.01], turn: 0, under: false },
  smg: { grip: [-0.11, 0, 0.32], other: [0.01, 0.005, 0.25], turn: -0.5, under: true },
  shotgun: { grip: [-0.12, -0.015, 0.41], other: [0.01, -0.01, 0.25], turn: -0.6, under: true },
  rifle: { grip: [-0.11, 0, 0.32], other: [0.01, 0.015, 0.28], turn: -0.55, under: true },
};
const PALM = 0.085; // from the wrist to the middle of the palm
const at = (name: BoneName) => BONES.indexOf(name);
const SHOULDERS = REST[at('LeftArm')]!.y;
const UP = new Vector3(0, 1, 0);

const ahead = new Vector3();
const over = new Vector3();
const palm = new Vector3();
const wrist = new Vector3();
const from = new Vector3();
const way = new Vector3();
const bend = new Vector3();
const elbow = new Vector3();
const [x, y, z] = [new Vector3(), new Vector3(), new Vector3()];
const basis = new Matrix4();
const goal = new Quaternion();
const parent = new Quaternion();

/** How a bone is turned in the space of the body, and where it starts. */
function placeOf(bone: Bone, turn: Quaternion, start: Vector3): void {
  turn.copy(bone.quaternion);
  start.copy(bone.position);
  for (let b = bone.parent as Bone | null; b?.isBone; b = b.parent as Bone | null) {
    turn.premultiply(b.quaternion);
    start.applyQuaternion(b.quaternion).add(b.position);
  }
}

const spare = new Vector3();
/** Turns a bone toward an orientation in the space of the body. */
function face(bone: Bone, share: number): void {
  placeOf(bone.parent as Bone, parent, spare);
  bone.quaternion.slerp(goal.premultiply(parent.invert()), share);
}

/** Sets goal so that the arm's own direction points along `along`, and its back toward `back`. */
function lay(side: 1 | -1, along: Vector3, back: Vector3): void {
  x.copy(along).multiplyScalar(side).normalize();
  z.crossVectors(x, back).normalize();
  y.crossVectors(z, x);
  goal.setFromRotationMatrix(basis.makeBasis(x, y, z));
}

/** side is 1 for the left arm, which points along +x at rest, and -1 for the right. */
function arm(bones: Bone[], side: 1 | -1, fingers: Vector3, back: Vector3, share: number): void {
  const name = side === 1 ? 'Left' : 'Right';
  const [upper, lower, hand] = [bones[at(`${name}Arm`)]!, bones[at(`${name}ForeArm`)]!, bones[at(`${name}Hand`)]!];
  wrist.copy(palm).addScaledVector(fingers, -PALM);
  placeOf(upper, parent, from);
  const [a, b] = [lower.position.length(), hand.position.length()];
  way.copy(wrist).sub(from);
  const far = Math.min(way.length(), (a + b) * 0.995);
  way.normalize();
  // The elbow hangs down and a little out.
  bend.set(side * 0.45, -1, -0.1);
  bend.addScaledVector(way, -bend.dot(way)).normalize();
  const along = (a * a - b * b + far * far) / (2 * far);
  elbow.copy(from).addScaledVector(way, along).addScaledVector(bend, Math.sqrt(Math.max(0, a * a - along * along)));
  wrist.copy(from).addScaledVector(way, far);
  bend.negate();
  lay(side, way.copy(elbow).sub(from), bend);
  face(upper, share);
  lay(side, way.copy(wrist).sub(elbow), bend);
  face(lower, share);
  lay(side, fingers, back);
  face(hand, share);
}

const fingers = new Vector3();
const back = new Vector3();

/** share is how far the gun is up, tilt how far it points up in radians. */
export function holdUp(bones: Bone[], gun: Player['gun'], tilt: number, share: number): void {
  if (share <= 0) return;
  const { grip, other, turn, under } = HOLDS[gun];
  ahead.set(0, Math.sin(tilt), Math.cos(tilt));
  over.set(0, Math.cos(tilt), -Math.sin(tilt));

  goal.setFromAxisAngle(UP, turn);
  face(bones[at('Spine')]!, share);
  goal.setFromAxisAngle(UP, turn);
  face(bones[at('Spine2')]!, share);
  for (const name of ['Neck', 'Head'] as const) {
    goal.setFromAxisAngle(LEFTWARD, -tilt * (name === 'Neck' ? 0.4 : 0.8));
    face(bones[at(name)]!, share);
  }

  // Where the shoulders really are, so crouching and bobbing carry the gun along.
  placeOf(bones[at('Neck')]!, parent, middle);
  middle.y += SHOULDERS - REST[at('Neck')]!.y;
  const put = ([side, up, forth]: readonly [number, number, number]) => palm.addScaledVector(LEFTWARD, side).addScaledVector(over, up).addScaledVector(ahead, forth);
  palm.copy(middle);
  put(grip);
  arm(bones, -1, fingers.copy(ahead), back.copy(LEFTWARD).negate(), share);
  palm.copy(middle);
  put(grip);
  put(other);
  if (under) {
    fingers.copy(ahead).addScaledVector(LEFTWARD, -0.55).normalize();
    back.copy(over).negate();
  } else {
    fingers.copy(ahead).addScaledVector(LEFTWARD, -0.4).normalize();
    back.copy(LEFTWARD).addScaledVector(over, -0.3);
  }
  arm(bones, 1, fingers, back, share);
}
const LEFTWARD = new Vector3(1, 0, 0);
const middle = new Vector3();
