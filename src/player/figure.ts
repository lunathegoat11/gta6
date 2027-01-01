import {
  AnimationMixer, CircleGeometry, Color, Group, MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, SkinnedMesh, Sphere, SphereGeometry, Vector3,
  type AnimationAction, type Bone, type Object3D,
} from 'three';
import type { Look } from '../people/looks';
import { bodies } from './bodies';
import { outfit } from './outfit';
import { holdUp } from './hold';
import { HEIGHT, PUNCH, RUN_SPEED, type Player } from './player';
import { BONES, REST, clip, makeSkeleton, type ClipName } from './skeleton';
import { LYING } from './tumble';
import { clothes } from './wounds';

const UP = new Vector3(0, 1, 0);
const FORWARD = new Vector3(0, 0, 1);

/** Models of the guns, filled in once they are loaded. */
export const armory = new Map<Player['gun'], Object3D>();
const HALF = HEIGHT / 2;
const SCALE = 0.98; // the skeleton stands 1.82 m tall, people here 1.78

/*
 * Moments in the clips, in seconds, read off the clips themselves.
 * walk and run: the left foot lands. They are lined up on it, so one can turn into the other mid-stride.
 * jump: leaving the ground, landing, and upright again. punch: drawing back, contact, and arm returned.
 */
const WALK_LANDS = 0.27;
const RUN_LANDS = 0.38;
const JUMP = { up: 0.82, down: 1.3, stood: 1.74, crouch: 0.62 };
const JAB = { draws: 0.62, contact: 1.18, back: 1.66 };

const walkClip = clip('walk');
const runClip = clip('run');
const WALK_PACE = (walkClip.distance / walkClip.duration) * SCALE;
const RUN_PACE = (runClip.distance / runClip.duration) * SCALE;

type Base = Extract<ClipName, 'idle' | 'look' | 'guard' | 'dance' | 'house' | 'hiphop' | 'walk' | 'run' | 'jump' | 'fall'>;

const dye = new Color();
const [LEFT_ARM, RIGHT_ARM] = [BONES.indexOf('LeftArm'), BONES.indexOf('RightArm')];
const BLINK = 0.17; // seconds from open to shut to open
const TUCK = 0.15; // radians the arms come closer to the body

type Still = 'idle' | 'look' | 'guard' | 'dance' | 'house' | 'hiphop';
const STILLS: Still[] = ['idle', 'look', 'guard', 'dance', 'house', 'hiphop'];

/** A person: a clothed body on the shared skeleton, moved by blended Mixamo clips. It faces +z. */
export class Figure {
  readonly root = new Group();
  readonly shadow: Mesh;
  readonly bones: Bone[];
  private model: SkinnedMesh;
  private mixer: AnimationMixer;
  private base = {} as Record<Base, AnimationAction>;
  private over: Record<'punch' | 'hit', { upper: AnimationAction; legs: AnimationAction; share: number }>;
  /** Where in the stride they are, 0 to 1. The left foot lands at WALK_LANDS. */
  private stride = Math.random();
  private speed = 0;
  private air = 0;
  private aloft = 0;
  private jumped = false;
  private landed = 1;
  private lean = 0;
  private heading: number | null = null;
  private drawnY: number | null = null;
  private calm: Record<Still, number> = { idle: 1, look: 0, guard: 0, dance: 0, house: 0, hiphop: 0 };
  private upright = new Quaternion();
  private lying = new Quaternion();
  private middle = new Vector3();
  private reach = new Quaternion();
  private size: number;
  private cloth: ReturnType<typeof clothes>;
  /** Where the hips are at rest, and how long the legs are compared with those the clips were made for. */
  private hips: Vector3 | null = null;
  private legs = 1;
  /** What the clips themselves wanted, before it was fitted to this body. */
  private clean: { hips: Vector3; arms: Quaternion[] } | null = null;
  private beanie: Mesh | null = null;
  /** Seconds until the next blink, how long they have been speaking, and how far the mouth is open. */
  private blink = Math.random() * 4;
  private words = Math.random() * 99;
  private mouth = 0;
  private guns = new Map<Player['gun'], Object3D>();

  constructor(look: Look) {
    const body = bodies.get(look.body);
    this.size = (body ? 1 : SCALE) * look.tall;
    this.cloth = clothes(body, false, body ? look.stage : undefined);
    if (body) {
      this.hips = body.joints[0]!;
      this.legs = this.hips.y / REST[0]!.y;
    }
    const skeleton = makeSkeleton(body?.joints);
    this.bones = skeleton.bones;
    this.model = new SkinnedMesh(body?.geometry ?? outfit(look), this.cloth.material);
    this.model.add(this.bones[0]!);
    this.model.bind(skeleton);
    this.model.boundingSphere = new Sphere(new Vector3(0, 0.95, 0), 1.7); // roomy, so it need not be worked out again
    this.model.scale.setScalar(this.size);
    this.model.receiveShadow = true;
    if (body) this.dress(look);
    this.root.add(this.model);
    this.mixer = new AnimationMixer(this.model);
    const action = (from: ReturnType<typeof clip>['whole'], held: boolean) => {
      const a = this.mixer.clipAction(from).play().setEffectiveWeight(0);
      a.paused = held; // held clips are put at a moment by hand
      return a;
    };
    for (const name of [...STILLS, 'walk', 'run', 'jump', 'fall'] as const) {
      this.base[name] = action(clip(name).whole, name === 'walk' || name === 'run' || name === 'jump');
    }
    for (const name of STILLS) this.base[name].time = Math.random() * clip(name).duration;
    const both = (name: 'punch' | 'hit') => ({ upper: action(clip(name).upper, true), legs: action(clip(name).legs, true), share: 0 });
    this.over = { punch: both('punch'), hit: both('hit') };
    // City shadows are drawn once and never again, so people get a cheap disc instead.
    this.shadow = new Mesh(
      new CircleGeometry(0.42, 20).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ color: 0x000000, transparent: true, depthWrite: false }),
    );
  }

  /** Where figures live while anyone can see them. Out of it, their bones cost nothing. */
  static stage: Object3D | null = null;

  set visible(on: boolean) {
    this.root.visible = this.shadow.visible = on;
    if (!Figure.stage) return;
    if (on && !this.root.parent) Figure.stage.add(this.root, this.shadow);
    else if (!on && this.root.parent) {
      this.root.removeFromParent();
      this.shadow.removeFromParent();
    }
  }

  private turnOf = Math.floor(Math.random() * 12);
  private owed = 0;

  /** On their feet. at is the smoothed position between physics ticks; ground is the height below it. */
  /** every: how many frames one pose may last. Nobody can tell from far away. */
  update(player: Player, at: Vector3, ground: number, dt: number, every = 1): void {
    this.turn(player.heading, dt);
    this.bleed(player, dt);
    this.express(player, dt);
    // Smooth curb steps on the ground, follow exactly in the air.
    this.drawnY = this.drawnY === null || !player.grounded ? at.y : MathUtils.damp(this.drawnY, at.y, 22, dt);

    this.speed = MathUtils.damp(this.speed, player.actual.length(), 14, dt);
    if (every > 1 && ++this.turnOf % every && player.swing < 0 && player.flinch > 0.5) {
      this.owed += dt;
      this.root.position.set(at.x, this.drawnY, at.z);
      this.root.quaternion.setFromAxisAngle(UP, this.heading!);
      return this.placeShadow(at, ground);
    }
    dt += this.owed;
    this.owed = 0;
    this.leap(player, dt);
    const pace = this.speed / ((this.size / SCALE) * this.legs); // short legs take more steps
    // Standing gives way to walking, and walking to running, each by its share.
    const moving = Math.min(1, pace / 1.1);
    const running = MathUtils.clamp((pace - WALK_PACE * 1.25) / (RUN_PACE - WALK_PACE * 1.25), 0, 1);
    // One round of the stride covers this much ground, so the feet stay where they are put down.
    const round = MathUtils.lerp(walkClip.distance, runClip.distance, running) * SCALE * Math.max(0.25, moving);
    this.stride = (this.stride + (pace / round) * dt) % 1;
    this.base.walk.time = this.stride * walkClip.duration;
    this.base.run.time = ((this.stride + RUN_LANDS - WALK_LANDS + 1) % 1) * runClip.duration;

    for (const name of STILLS) {
      const wanted = name === (player.stance === 'easy' ? 'idle' : player.stance) ? 1 : 0;
      this.calm[name] = MathUtils.damp(this.calm[name], wanted, 7, dt);
    }
    const still = STILLS.reduce((sum, name) => sum + this.calm[name], 0);
    const down = 1 - this.air;
    const settling = down * this.landed * (1 - 0.75 * moving);
    const walk = down - settling;
    this.weigh({
      ...Object.fromEntries(STILLS.map((name) => [name, (walk * (1 - moving) * this.calm[name]) / still])),
      walk: walk * moving * (1 - running),
      run: walk * moving * running,
      jump: settling + this.air * (this.jumped ? 1 : 0),
      fall: this.air * (this.jumped ? 0 : 1),
    });

    const { swing, flinch } = player;
    const jab = swing < 0 ? JAB.back
      : swing < PUNCH.lands ? MathUtils.mapLinear(swing, 0, PUNCH.lands, JAB.draws, JAB.contact)
      : MathUtils.mapLinear(swing, PUNCH.lands, PUNCH.ends, JAB.contact, JAB.back);
    this.lay('punch', swing >= 0 && swing < PUNCH.ends - 0.1 ? 1 : 0, jab, moving, dt);
    this.lay('hit', flinch < 0.42 ? 1 : 0, 0.1 + Math.min(flinch, 0.8), moving, dt);
    this.advance(dt);
    this.reachOut(player.reaching);
    this.handsUp(player.yielding);
    if (player.armed) holdUp(this.bones, player.gun, player.tilt, MathUtils.smoothstep(player.aiming, 0, 1));
    if (player.armed) this.draw(player.gun);
    else for (const model of this.guns.values()) model.visible = false;

    // The renderer need not look through the skeleton of someone with empty hands.
    this.bones[0]!.visible = player.armed || this.beanie !== null;

    // Into the bend when turning at speed.
    this.model.position.set(0, 0, 0);
    this.model.rotation.set(0, 0, this.lean * Math.min(1, this.speed / RUN_SPEED));
    this.root.position.set(at.x, this.drawnY, at.z);
    this.root.quaternion.setFromAxisAngle(UP, this.heading!);
    this.placeShadow(at, ground);
  }

  /** Tumbling, lying still, or getting up again. turn is how the body lies. */
  updateDown(player: Player, at: Vector3, turn: Quaternion, ground: number, dt: number): void {
    this.bleed(player, dt);
    this.express(player, dt);
    const rising = player.posture === 'rising';
    const up = MathUtils.smootherstep(rising ? player.rise : 0, 0.1, 0.95);
    if (!rising) {
      this.lying.copy(turn);
      this.middle.copy(at).setY(at.y + LYING);
      this.heading = player.heading;
    }
    // The body turns around its middle on the ground and around its feet when standing.
    this.upright.setFromAxisAngle(UP, this.heading ?? player.heading);
    this.root.quaternion.slerpQuaternions(this.lying, this.upright, up);
    this.model.position.set(0, -HALF * (1 - up), 0);
    this.model.rotation.set(0, 0, 0);
    this.root.position.lerpVectors(this.middle, at, up);
    const loose = player.posture === 'down' ? Math.min(1, player.tumble.velocity.length() / 5) : 0;
    const crouch = Math.sin(up * Math.PI) * 0.9;
    this.base.jump.time = JUMP.crouch;
    this.weigh({ idle: (1 - loose) * (1 - crouch), fall: loose * (1 - crouch), jump: crouch });
    for (const o of Object.values(this.over)) for (const a of [o.upper, o.legs]) a.setEffectiveWeight((o.share = 0));
    this.advance(dt);
    this.drawnY = null;
    this.speed = this.air = this.landed = 0;
    for (const model of this.guns.values()) model.visible = false;
    this.placeShadow(at, ground);
  }

  /** Blinks, talks, screams. The dead do none of it: their eyes are half shut and the mouth hangs open. */
  private express(who: Player, dt: number): void {
    const { face } = this.cloth;
    who.speaking = Math.max(0, who.speaking - dt);
    who.screaming = Math.max(0, who.screaming - dt);
    if (who.health <= 0) {
      face.x = MathUtils.damp(face.x, 0.62, 2.5, dt);
      face.y = MathUtils.damp(face.y, 0.4, 2.5, dt);
      return;
    }
    this.blink -= dt;
    if (this.blink < -BLINK) this.blink = Math.random() < 0.15 ? 0.12 : 1.6 + Math.random() * 4;
    // Shut quickly, open again a little slower.
    const t = -this.blink / BLINK;
    face.x = this.blink > 0 ? 0 : t < 0.35 ? t / 0.35 : 1 - (t - 0.35) / 0.65;
    if (who.flinch < 0.3) face.x = 1;
    this.words += dt;
    const w = this.words;
    // Syllables come in groups, with a breath between them.
    const talk = Math.max(0, Math.sin(w * 21) * 0.5 + Math.sin(w * 13.3 + 1) * 0.4 + 0.25) * (Math.sin(w * 2.3) > -0.75 ? 1 : 0);
    const open = who.screaming > 0 ? 0.85 + 0.15 * Math.sin(w * 31) : who.speaking > 0 ? talk * 0.62 : 0;
    this.mouth = MathUtils.damp(this.mouth, open, 24, dt);
    face.y = this.mouth;
  }

  /** Wounds soak through the clothes, quickly at first. */
  private bleed({ wounds }: Player, dt: number): void {
    this.cloth.stains.forEach((s, i) => {
      const w = wounds[i];
      if (!w) return void (s.w = 0);
      w.age += dt;
      s.set(w.x, w.y, w.z, w.size * (0.35 + 0.65 * (1 - Math.exp(-w.age / 2.6))));
    });
  }

  private turn(heading: number, dt: number): void {
    this.heading ??= heading;
    const off = Math.atan2(Math.sin(heading - this.heading), Math.cos(heading - this.heading));
    const step = off * (1 - Math.exp(-30 * dt)); // only smooths out the physics ticks
    this.heading += step;
    this.lean = MathUtils.damp(this.lean, dt > 0 ? MathUtils.clamp((-step / dt) * 0.03, -0.13, 0.13) : 0, 6, dt);
  }

  /** A jump runs through its clip as fast as the body really rises and falls. */
  private leap(player: Player, dt: number): void {
    const { grounded, velocity: v } = player;
    if (!grounded) {
      if (this.aloft === 0) this.jumped = v.y > 2;
      this.aloft += dt;
      if (this.aloft > 1) this.jumped = false; // a long way down
      this.base.jump.time = MathUtils.clamp(MathUtils.mapLinear(v.y, 6, -6, JUMP.up, JUMP.down), JUMP.up, JUMP.down);
    } else {
      if (this.aloft > 0.2) this.landed = 1;
      this.aloft = 0;
      this.landed = Math.max(0, this.landed - dt / 0.4);
      if (this.landed > 0) this.base.jump.time = MathUtils.lerp(JUMP.stood, JUMP.down, this.landed);
    }
    this.air = MathUtils.damp(this.air, grounded ? 0 : 1, grounded ? 30 : 18, dt);
  }

  /**
   * Moves the clips on and fits them to this body: they carry the hips at the height of the one they were made with,
   * and hold the arms away from its broad sides. The mixer only writes what changed, so it has to find its own values again.
   */
  private advance(dt: number): void {
    if (!this.hips) return void this.mixer.update(dt);
    const root = this.bones[0]!;
    const arms = [this.bones[LEFT_ARM]!, this.bones[RIGHT_ARM]!];
    if (this.clean) {
      root.position.copy(this.clean.hips);
      arms.forEach((a, i) => a.quaternion.copy(this.clean!.arms[i]!));
    } else this.clean = { hips: new Vector3(), arms: [new Quaternion(), new Quaternion()] };
    this.mixer.update(dt);
    this.clean.hips.copy(root.position);
    arms.forEach((a, i) => {
      this.clean!.arms[i]!.copy(a.quaternion);
      a.quaternion.premultiply(this.reach.setFromAxisAngle(FORWARD, i ? TUCK : -TUCK));
    });
    root.position.sub(REST[0]!).multiplyScalar(this.legs).add(this.hips);
  }

  private weigh(weights: Partial<Record<Base, number>>): void {
    for (const name of Object.keys(this.base) as Base[]) this.base[name].setEffectiveWeight(weights[name] ?? 0);
  }

  /** Puts a punch or a flinch over whatever else the body does. On the move the legs carry on by themselves. */
  private lay(name: 'punch' | 'hit', wanted: number, time: number, moving: number, dt: number): void {
    const o = this.over[name];
    o.share = MathUtils.damp(o.share, wanted, wanted ? 17 : 10, dt);
    // The mixer weighs clips against each other, so a share of the whole has to be turned into a weight.
    const weight = (share: number) => (share < 0.01 ? 0 : share / (1.02 - share));
    o.upper.setEffectiveWeight(weight(o.share));
    o.legs.setEffectiveWeight(weight(o.share * (1 - moving)));
    if (wanted) o.upper.time = o.legs.time = time;
  }

  /** Puts the gun they hold into the right hand. */
  draw(gun: Player['gun']): void {
    for (const [name, model] of this.guns) model.visible = name === gun;
    const model = armory.get(gun);
    if (this.guns.has(gun) || !model) return;
    const own = model.clone();
    // At rest the right hand points along -x with its palm down. The gun lies in the palm, its top toward the thumb.
    own.position.set(-0.085, -0.03, 0);
    own.rotation.x = Math.PI / 2;
    this.bones[BONES.indexOf('RightHand')]!.add(own);
    this.guns.set(gun, own);
  }

  /** Other clothes on the same body. */
  dress(look: Look): void {
    if (!this.hips) {
      this.model.geometry = outfit(look);
      return;
    }
    const { top, pants, shoes } = look.dyed ?? {};
    [top, pants, shoes].forEach((c, i) => {
      dye.set(c ?? 0);
      this.cloth.dyes[i]!.set(dye.r, dye.g, dye.b, c === undefined ? 0 : 1);
    });
    if (look.dyed && look.hat && !this.beanie) {
      this.beanie = new Mesh(new SphereGeometry(1, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.56).scale(0.099, 0.118, 0.12), new MeshStandardMaterial({ color: 0x17181b, roughness: 0.95 }));
      this.beanie.position.set(0, 0.128, 0.022);
      this.beanie.rotation.x = -0.16;
      this.bones[BONES.indexOf('Head')]!.add(this.beanie);
    }
    if (this.beanie) this.beanie.visible = look.hat;
  }

  /** Starts a dance at a moment, so that people who dance together do so in step. */
  cue(seconds: number): void {
    for (const name of ['dance', 'house', 'hiphop'] as const) this.base[name].time = seconds % clip(name).duration;
  }

  private handsUp(share: number): void {
    if (share <= 0.01) return;
    for (const [side, sign] of [['Left', 1], ['Right', -1]] as const) {
      this.reach.setFromAxisAngle(FORWARD, sign * 0.95);
      this.bones[BONES.indexOf(`${side}Arm`)]!.quaternion.slerp(this.reach, share);
      this.reach.setFromAxisAngle(FORWARD, sign * 0.75);
      this.bones[BONES.indexOf(`${side}ForeArm`)]!.quaternion.slerp(this.reach, share);
    }
  }

  /** Both hands out, for a car door or someone's arms. */
  private reachOut(share: number): void {
    if (share <= 0) return;
    for (const [bone, side] of [['LeftArm', -1], ['RightArm', 1]] as const) {
      this.reach.setFromAxisAngle(UP, (side * Math.PI) / 2.2);
      this.bones[BONES.indexOf(bone)]!.quaternion.slerp(this.reach, share);
    }
  }

  private placeShadow(at: Vector3, ground: number): void {
    const lift = Math.max(0, at.y - ground);
    this.shadow.position.set(at.x, ground + 0.035, at.z);
    this.shadow.scale.setScalar(1 + lift * 0.3);
    (this.shadow.material as MeshBasicMaterial).opacity = 0.22 / (1 + lift * 1.5);
  }
}
