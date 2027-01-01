import { MathUtils, Vector3, type Camera } from 'three';
import { settings } from '../core/settings';
import { Random } from '../world/random';
import { STATIONS, type StationId } from './radio';
import { WEIGHTS, TEMPO, clubLoop, crashNoise, explosionNoise, rotorNoise, type Stereo, type Weight } from './noises';

/** A sound that goes on and moves about: how loud it is follows from how far away it is. */
interface Voice { gain: GainNode; pan: StereoPannerNode; pitch: AudioParam[]; filter: BiquadFilterNode }

const SIRENS = 2;

/** Recordings of the real thing, cut by tools/bake-sounds.mjs: how many takes there are of each. */
const TAKES = { punch: 12, fall: 7, crash0: 4, crash1: 4, crash2: 3, crash3: 3 } as const;
type Recording = keyof typeof TAKES;

/** Everything one hears. Hits and crashes are recordings; the rest is made from oscillators and noise. */
export class Sound {
  private master: GainNode;
  private noise: AudioBuffer;
  private sirens: Voice[] = [];
  private rotors: { gain: GainNode; pan: StereoPannerNode; air: BiquadFilterNode }[];
  private music: { gain: GainNode; pan: StereoPannerNode; wall: BiquadFilterNode; since: number };
  private engine: Voice;
  private tires: Voice;
  private rain: { gain: GainNode; roof: BiquadFilterNode };
  private horn: Voice;
  private radioGain: GainNode;
  private radioMuffle: BiquadFilterNode;
  private songs = new Map<StationId, AudioBuffer>();
  private playing: { id: StationId; source: AudioBufferSourceNode } | null = null;
  /** Which station is on; the last one is silence. */
  station = 0;
  private muted = false;
  private time = 0;
  private right = new Vector3();
  private to = new Vector3();
  private rnd = new Random(12);
  private lastCrash = 0;
  private lastWeight = 0;
  private blasts: AudioBuffer[];
  private crashes: AudioBuffer[][];
  private takes = new Map<Recording, AudioBuffer[]>();
  private last = new Map<Recording, number>();

  /** Another context than the speakers' lets a test listen to it. */
  constructor(private ctx: AudioContext | OfflineAudioContext = new AudioContext()) {
    const master = (this.master = ctx.createGain());
    const limit = ctx.createDynamicsCompressor();
    // Only catches peaks. Any lower and a tap would come out as loud as a wreck.
    limit.threshold.value = -5;
    limit.knee.value = 4;
    limit.ratio.value = 14;
    limit.attack.value = 0.001;
    limit.release.value = 0.16;
    master.gain.value = 0.55 * settings.volume;
    master.connect(limit).connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = this.rnd.range(-1, 1);

    const keep = (sound: Stereo): AudioBuffer => {
      const b = ctx.createBuffer(2, sound[0].length, ctx.sampleRate);
      sound.forEach((c, i) => b.getChannelData(i).set(c));
      return b;
    };
    this.blasts = [3, 8].map((seed) => keep(explosionNoise(ctx.sampleRate, seed)));
    this.crashes = WEIGHTS.map((_, w) => [1, 2, 3].map((seed) => keep(crashNoise(ctx.sampleRate, w as Weight, w * 10 + seed))));

    void this.load();

    const chop = keep(rotorNoise(ctx.sampleRate));
    this.rotors = [1, 0.94].map((pitch) => {
      const source = ctx.createBufferSource();
      source.buffer = chop;
      source.loop = true;
      source.playbackRate.value = pitch;
      const air = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const pan = ctx.createStereoPanner();
      source.connect(air).connect(gain).connect(pan).connect(master);
      source.start();
      return { gain, pan, air };
    });

    {
      const source = ctx.createBufferSource();
      source.buffer = keep(clubLoop(ctx.sampleRate));
      source.loop = true;
      const wall = ctx.createBiquadFilter();
      wall.frequency.value = 200;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const pan = ctx.createStereoPanner();
      source.connect(wall).connect(gain).connect(pan).connect(master);
      source.start();
      this.music = { gain, pan, wall, since: ctx.currentTime };
    }

    // The city never goes quiet: a low rumble with a little air in it.
    for (const [cut, level] of [[110, 0.16], [900, 0.012]] as const) {
      const n = this.hiss();
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = cut;
      const g = ctx.createGain();
      g.gain.value = level;
      n.connect(f).connect(g).connect(master);
    }
    for (let i = 0; i < SIRENS; i++) this.sirens.push(this.voice(['sawtooth', 'square'], [1, 1.007], 1500, 1.1));
    this.engine = this.voice(['sawtooth', 'square', 'sawtooth'], [1, 0.5, 1.51], 420, 0.8);
    this.tires = this.voice([], [], 1700, 3, true);
    this.horn = this.voice(['square', 'sawtooth'], [1, 1.26], 1900, 0.9);
    for (const p of this.horn.pitch) p.value = 392;
    {
      const wash = this.hiss();
      const high = ctx.createBiquadFilter();
      high.type = 'highpass';
      high.frequency.value = 480;
      const roof = ctx.createBiquadFilter();
      roof.frequency.value = 7000;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      wash.connect(high).connect(roof).connect(gain).connect(master);
      this.rain = { gain, roof };
    }
    this.radioGain = ctx.createGain();
    this.radioGain.gain.value = 0;
    this.radioMuffle = ctx.createBiquadFilter();
    this.radioMuffle.frequency.value = 15000;
    this.radioMuffle.connect(this.radioGain).connect(master);
    if (typeof Worker !== 'undefined' && ctx instanceof AudioContext) this.compose();
  }

  private hiss(): AudioBufferSourceNode {
    const n = this.ctx.createBufferSource();
    n.buffer = this.noise;
    n.loop = true;
    n.start();
    return n;
  }

  private voice(shapes: OscillatorType[], ratios: number[], cut: number, q: number, noisy = false): Voice {
    const { ctx } = this;
    const filter = ctx.createBiquadFilter();
    filter.type = noisy ? 'bandpass' : 'lowpass';
    filter.frequency.value = cut;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const pan = ctx.createStereoPanner();
    const pitch = shapes.map((type, i) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = 100;
      o.detune.value = 1200 * Math.log2(ratios[i]!);
      const part = ctx.createGain();
      part.gain.value = 1 / shapes.length;
      o.connect(part).connect(filter);
      o.start();
      return o.frequency;
    });
    if (noisy) this.hiss().connect(filter);
    filter.connect(gain).connect(pan).connect(this.master);
    return { gain, pan, pitch, filter };
  }

  /** Has the songs written, one after the other. */
  private compose(): void {
    const { ctx } = this;
    const worker = new Worker(new URL('./radioWorker.ts', import.meta.url), { type: 'module' });
    const left = STATIONS.map((s) => s.id);
    const next = () => {
      const id = left.shift();
      if (id) worker.postMessage({ id, rate: ctx.sampleRate });
      else worker.terminate();
    };
    worker.onmessage = ({ data }: MessageEvent<{ id: StationId; left: Float32Array<ArrayBuffer>; right: Float32Array<ArrayBuffer> }>) => {
      const b = ctx.createBuffer(2, data.left.length, ctx.sampleRate);
      b.copyToChannel(data.left, 0);
      b.copyToChannel(data.right, 1);
      this.songs.set(data.id, b);
      next();
    };
    worker.onerror = () => worker.terminate(); // a quiet drive, then
    next();
  }

  /** The next station. Returns its name and what it plays. */
  tune(by = 1): { name: string; plays: string } {
    this.station = (this.station + by + STATIONS.length + 1) % (STATIONS.length + 1);
    return STATIONS[this.station] ?? { name: 'Radio off', plays: '' };
  }

  /** In the car with the engine on, or not. */
  private radio(on: boolean): void {
    const now = this.ctx.currentTime;
    const wanted = STATIONS[this.station];
    const song = wanted && this.songs.get(wanted.id);
    if (this.playing && this.playing.id !== wanted?.id) {
      this.playing.source.stop();
      this.playing = null;
    }
    if (on && song && !this.playing) {
      const source = this.ctx.createBufferSource();
      source.buffer = song;
      source.loop = true;
      source.connect(this.radioMuffle);
      // As if it had been on all along.
      source.start(0, (now + this.station * 17) % song.duration);
      this.playing = { id: wanted.id, source };
    }
    this.radioGain.gain.setTargetAtTime(on && song ? 0.34 * settings.music : 0, now, 0.15);
    if (!on && this.playing && this.radioGain.gain.value < 0.004) {
      this.playing.source.stop();
      this.playing = null;
    }
  }

  /** The weather: how hard it rains, 0 to 1, and how much of a roof there is overhead. */
  weather(rain: number, covered: number): void {
    const now = this.ctx.currentTime;
    this.rain.gain.gain.setTargetAtTime(rain * (0.17 - covered * 0.07), now, 0.4);
    this.rain.roof.frequency.setTargetAtTime(7200 - covered * 6300, now, 0.3);
  }

  thunder(): void {
    const near = this.rnd.range(0.35, 1);
    this.burst(0, 0.5 + near, 1600 * near, 70, 0.5 * near, 0.3);
    for (let i = 0; i < 5; i++) this.burst(0.15 + i * this.rnd.range(0.22, 0.5), 1.6, 260, 45, 0.5 * near * (1 - i * 0.14), this.rnd.range(-0.6, 0.6));
    this.thump(0, 70, 28, 1.6, 0.6 * near);
  }

  /** Something good was found. */
  chime(): void {
    for (const [i, f] of [659, 880, 1319].entries()) this.tone(i * 0.075, f, 0.5, 0.12);
  }

  private tone(delay: number, pitch: number, length: number, level: number): void {
    const { ctx } = this;
    const at = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = pitch;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0008, at + length);
    o.connect(g).connect(this.master);
    o.start(at);
    o.stop(at + length + 0.02);
  }

  /** A roller door, and a spray gun. */
  shutter(): void {
    for (let i = 0; i < 16; i++) this.burst(i * 0.055, 0.05, 1900, 500, 0.1, (i % 2) * 0.4 - 0.2, 'bandpass');
    this.thump(0.92, 90, 40, 0.2, 0.35);
  }

  spray(): void {
    for (const t of [0, 0.42, 0.95]) this.burst(t, 0.36, 7000, 5200, 0.12, 0, 'highpass');
  }

  honk(on: boolean): void {
    this.horn.gain.gain.setTargetAtTime(on ? 0.15 : 0, this.ctx.currentTime, 0.015);
  }

  /** Which beat of the club's music is playing, counted from the start. */
  get beat(): number {
    return ((this.ctx.currentTime - this.music.since) * TEMPO) / 60;
  }

  /** The club's music: full inside, only the bass through the walls. door is where it gets out; inside is 0 to 1. */
  club(door: Vector3, inside: number, camera: Camera): void {
    const now = this.ctx.currentTime;
    const { loud, side, far } = this.place(door, camera, 9);
    const { gain, pan, wall } = this.music;
    gain.gain.setTargetAtTime(MathUtils.lerp(far < 70 ? 0.42 * loud : 0, 0.62, inside) * settings.music * 1.25, now, 0.12);
    pan.pan.setTargetAtTime(side * (1 - inside) * 0.8, now, 0.12);
    wall.frequency.setTargetAtTime(MathUtils.lerp(150 + 500 * loud, 17000, inside ** 2), now, 0.12);
  }

  toggle(): boolean {
    this.muted = !this.muted;
    this.level();
    return this.muted;
  }

  /** Takes over the volume from the options. */
  level(): void {
    this.master.gain.setTargetAtTime(this.muted ? 0 : 0.55 * settings.volume, this.ctx.currentTime, 0.04);
  }

  /** Browsers only let a page make noise once the player has pressed something. */
  wake(): void {
    if (this.ctx instanceof AudioContext && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  /** How loud something at a place is, and from which side it comes. */
  private place(at: Vector3, camera: Camera, reach: number): { loud: number; side: number; far: number } {
    this.to.copy(at).sub(camera.position);
    const far = this.to.length();
    this.right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    return { loud: 1 / (1 + (far / reach) ** 2), side: MathUtils.clamp((this.to.dot(this.right) / Math.max(far, 4)) * 0.8, -0.8, 0.8), far };
  }

  /** Fetches the recordings. Until they are here, or if one is missing, the made-up sounds stand in. */
  async load(): Promise<void> {
    await Promise.all(Object.entries(TAKES).map(async ([name, count]) => {
      try {
        const all = await Promise.all(Array.from({ length: count }, async (_, i) => {
          const file = await fetch(`${import.meta.env.BASE_URL}sounds/${name}-${i}.flac`);
          return this.ctx.decodeAudioData(await file.arrayBuffer());
        }));
        this.takes.set(name as Recording, all);
      } catch (e) {
        console.warn(`No recordings of ${name}`, e);
      }
    }));
  }

  /** One of the takes, never the same twice in a row. */
  private take(name: Recording): AudioBuffer | null {
    const all = this.takes.get(name);
    if (!all) return null;
    let i = this.rnd.int(0, all.length - 2);
    if (i >= (this.last.get(name) ?? all.length)) i++;
    this.last.set(name, i);
    return all[i]!;
  }

  /** Each frame. sirens are the places of patrol cars at work. car is null while the player walks. */
  update(camera: Camera, dt: number, sirens: readonly Vector3[], copters: readonly Vector3[], car: { speed: number; throttle: number; skid: number; power: number } | null): void {
    this.time += dt;
    const now = this.ctx.currentTime;
    const near = [...sirens].sort((a, b) => a.distanceToSquared(camera.position) - b.distanceToSquared(camera.position));
    this.sirens.forEach((v, i) => {
      const at = near[i];
      if (!at) {
        v.gain.gain.setTargetAtTime(0, now, 0.25);
        return;
      }
      const { loud, side, far } = this.place(at, camera, 30);
      // A slow wail far off, the quick yelp once they are close.
      const fast = far < 38;
      const t = this.time * (fast ? 3.1 : 0.24) + i * 0.41;
      const swing = fast ? (t % 1) ** 0.7 : 0.5 - 0.5 * Math.cos(t * Math.PI * 2);
      for (const p of v.pitch) p.setTargetAtTime(640 + 780 * swing, now, 0.012);
      v.filter.frequency.setTargetAtTime(700 + 2400 * loud, now, 0.1);
      v.gain.gain.setTargetAtTime(0.13 * loud * (i ? 0.7 : 1), now, 0.08);
      v.pan.pan.setTargetAtTime(side, now, 0.08);
    });
    this.rotors.forEach((r, i) => {
      const at = copters[i];
      const { loud, side, far } = at ? this.place(at, camera, 62) : { loud: 0, side: 0, far: 0 };
      r.gain.gain.setTargetAtTime(at ? 0.75 * loud : 0, now, 0.15);
      r.pan.pan.setTargetAtTime(side * 0.7, now, 0.1);
      r.air.frequency.setTargetAtTime(Math.max(260, 5200 / (1 + (far / 70) ** 2)), now, 0.15);
    });
    const { engine, tires } = this;
    this.radio(car !== null);
    if (car) {
      // Four gears: the note climbs, drops and climbs again.
      const speed = Math.abs(car.speed);
      const gear = Math.min(3, Math.floor(speed / 9.5));
      const revs = 0.28 + 0.72 * Math.min(1, (speed - gear * 9.5) / (9.5 + gear * 2)) + (gear === 0 ? 0 : 0.12);
      for (const p of engine.pitch) p.setTargetAtTime((38 + 92 * revs) * (0.85 + 0.25 * car.power), now, 0.07);
      engine.filter.frequency.setTargetAtTime(180 + 900 * revs * (0.45 + 0.55 * Math.abs(car.throttle)), now, 0.06);
      engine.gain.gain.setTargetAtTime(0.09 + 0.1 * Math.abs(car.throttle), now, 0.08);
      tires.gain.gain.setTargetAtTime(car.skid > 0.25 ? Math.min(0.13, car.skid * 0.13) : 0, now, 0.05);
    } else {
      engine.gain.gain.setTargetAtTime(0, now, 0.15);
      tires.gain.gain.setTargetAtTime(0, now, 0.05);
    }
  }

  /** A burst of noise that dies away, through a filter that closes. */
  private burst(delay: number, length: number, from: number, to: number, level: number, side: number, type: BiquadFilterType = 'lowpass'): void {
    const { ctx } = this;
    const at = ctx.currentTime + delay;
    const n = ctx.createBufferSource();
    n.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(from, at);
    f.frequency.exponentialRampToValueAtTime(to, at + length);
    const g = ctx.createGain();
    g.gain.setValueAtTime(level, at);
    g.gain.exponentialRampToValueAtTime(0.0008, at + length);
    const p = ctx.createStereoPanner();
    p.pan.value = side;
    n.connect(f).connect(g).connect(p).connect(this.master);
    n.start(at, this.rnd.range(0, 1.2), length + 0.05);
  }

  private thump(delay: number, from: number, to: number, length: number, level: number): void {
    const { ctx } = this;
    const at = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(from, at);
    o.frequency.exponentialRampToValueAtTime(to, at + length);
    const g = ctx.createGain();
    g.gain.setValueAtTime(level, at);
    g.gain.exponentialRampToValueAtTime(0.0008, at + length);
    o.connect(g).connect(this.master);
    o.start(at);
    o.stop(at + length + 0.02);
  }

  /** deep is 1 for a pistol, more for heavier guns. */
  shot(at: Vector3, camera: Camera, deep = 1): void {
    const { loud: near, side, far } = this.place(at, camera, 26);
    const loud = near * Math.min(1.25, 0.75 + deep * 0.25) * 2.6;
    const late = far / 340;
    this.burst(late, 0.05, 9000, 1800, 0.9 * loud, side); // the crack, the body, then the street answering
    this.burst(late, 0.2 + deep * 0.05, 2600 / deep, 240 / deep, 0.75 * loud, side);
    this.thump(late, 170 / deep, 45, 0.1 + deep * 0.03, 0.7 * loud);
    this.burst(late + 0.09, 0.75, 900, 160, 0.16 * Math.sqrt(loud), -side * 0.5);
  }

  /** Plays one of the big noises from a place. Distance takes the high notes first, and sound takes its time. */
  private play(what: AudioBuffer, at: Vector3, camera: Camera, reach: number, level: number, pitch: number): void {
    const { ctx } = this;
    const { loud, side, far } = this.place(at, camera, reach);
    if (loud * level < 0.004) return;
    const source = ctx.createBufferSource();
    source.buffer = what;
    source.playbackRate.value = pitch;
    const air = ctx.createBiquadFilter();
    air.type = 'lowpass';
    air.frequency.value = Math.max(320, 19000 / (1 + (far / 38) ** 1.5));
    const g = ctx.createGain();
    g.gain.value = level * loud;
    const p = ctx.createStereoPanner();
    p.pan.value = side * 0.8;
    source.connect(air).connect(g).connect(p).connect(this.master);
    source.start(ctx.currentTime + far / 340);
  }

  /** strength is a change of speed in metres per second. */
  crash(at: Vector3, camera: Camera, strength: number): void {
    if (strength < 1) return;
    let weight = 0;
    WEIGHTS.forEach((from, w) => { if (strength >= from) weight = w; });
    // One crash takes several ticks. Only something heavier than what is already heard gets through.
    if (this.time - this.lastCrash < 0.25 && weight <= this.lastWeight) return;
    [this.lastCrash, this.lastWeight] = [this.time, weight];
    const from = WEIGHTS[weight]!;
    const share = Math.min(1, (strength - from) / ((WEIGHTS[weight + 1] ?? 30) - from));
    const real = this.take(`crash${weight as Weight}`);
    const reach = 14 + weight * 9;
    if (!real) return this.play(this.rnd.pick(this.crashes[weight]!), at, camera, reach, (0.75 + share * 0.35) * 1.5, this.rnd.range(0.93, 1.07) - weight * 0.02);
    // The harder the hit, the louder and the deeper.
    this.play(real, at, camera, reach, [0.34, 0.62, 1.1, 1.6][weight]! * (0.8 + share * 0.4), this.rnd.range(0.94, 1.06) - share * 0.05);
    // What one feels in the chest more than hears. No microphone of the time caught it.
    if (weight >= 2) this.thump(0, 88, 34, 0.2 + weight * 0.06, this.place(at, camera, reach).loud * (0.3 + weight * 0.15));
  }

  /** An empty gun, or one being loaded. */
  click(times = 1): void {
    for (let i = 0; i < times; i++) this.burst(i * 0.16, 0.025, 5200 - i * 1400, 2400, 0.22, 0.1, 'bandpass');
  }

  /** The world stops: a low note that sinks, for a death. */
  toll(): void {
    this.thump(0, 92, 31, 3.2, 0.9);
    this.thump(0.02, 138, 46, 2.2, 0.35);
    this.burst(0, 1.8, 900, 70, 0.35, 0);
  }

  /** Money changes hands. */
  till(): void {
    for (const [i, f] of [1568, 2093, 3136].entries()) this.thump(0.04 + i * 0.07, f, f * 0.995, 0.35, 0.09);
    this.burst(0, 0.05, 6000, 3000, 0.12, 0.2, 'bandpass');
  }

  /** Someone hits the ground, or the front of a car. hard is 0 to 1. */
  fall(at: Vector3, camera: Camera, hard: number): void {
    const real = this.take('fall');
    if (real) this.play(real, at, camera, 12, 0.5 + hard * 0.9, this.rnd.range(0.86, 1) - hard * 0.08);
  }

  punch(at: Vector3, camera: Camera): void {
    const real = this.take('punch');
    if (real) return this.play(real, at, camera, 9, this.rnd.range(0.85, 1.1), this.rnd.range(0.92, 1.08));
    const { loud, side } = this.place(at, camera, 9);
    this.thump(0, 190, 60, 0.09, 0.75 * loud);
    this.burst(0, 0.06, 2400, 500, 0.5 * loud, side);
  }

  /** A slap on the water, the gulp as it closes, and drops raining back. */
  splash(at: Vector3, camera: Camera, size: number): void {
    const { loud, side } = this.place(at, camera, 30);
    const level = loud * Math.min(1, 0.5 + size * 0.25);
    this.burst(0, 0.5, 5200, 500, 0.8 * level, side);
    this.thump(0.03, 120, 38, 0.35, 0.8 * level);
    this.burst(0.25, 1.3, 2600, 900, 0.35 * level, side, 'bandpass');
  }

  explosion(at: Vector3, camera: Camera): void {
    this.play(this.rnd.pick(this.blasts), at, camera, 85, 2.1, this.rnd.range(0.9, 1.04));
  }
}
