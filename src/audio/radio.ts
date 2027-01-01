import { Random } from '../world/random';
import type { Stereo } from './noises';

/** What plays in cars. All of it is made here, so there is nothing to license and nothing to download. */
export const STATIONS = [
  { id: 'neon', name: 'Neon Coast 101.9', plays: 'Synths for driving at night' },
  { id: 'block', name: 'The Block 97.1', plays: 'Beats from around the corner' },
  { id: 'blue', name: 'Blue Hour', plays: 'Slow jazz, rain or shine' },
] as const;
export type StationId = (typeof STATIONS)[number]['id'];

const TAU = Math.PI * 2;
const note = (n: number) => 440 * 2 ** ((n - 69) / 12);
const saw = (f: number, t: number) => 2 * ((f * t) % 1) - 1;
const tri = (f: number, t: number) => 4 * Math.abs(((f * t) % 1) - 0.5) - 1;

/** A loop of so many beats. Sounds that run past its end come in again at the start, so there is no seam. */
class Tape {
  readonly out: Stereo;
  readonly beat: number;
  constructor(private rate: number, tempo: number, beats: number) {
    this.beat = 60 / tempo;
    const n = Math.round(this.beat * beats * rate);
    this.out = [new Float32Array(n), new Float32Array(n)];
  }
  add(at: number, length: number, level: number, pan: number, voice: (t: number, i: number) => number): void {
    const { rate, out } = this;
    const from = Math.round(at * this.beat * rate);
    const [l, r] = [level * Math.min(1, 1 - pan), level * Math.min(1, 1 + pan)];
    for (let i = 0; i < length * rate; i++) {
      const y = voice(i / rate, i);
      const k = (from + i) % out[0].length;
      out[0][k]! += y * l;
      out[1][k]! += y * r;
    }
  }
  /** A filter that lets the low notes through, with its own memory. */
  low(): (x: number, cut: number) => number {
    let y = 0;
    return (x, cut) => (y += (x - y) * (1 - Math.exp((-TAU * cut) / this.rate)));
  }
  /** Copies of everything, later and fainter, from side to side. */
  echo(beats: number, level: number): void {
    const [l, r] = this.out;
    const n = l.length;
    const d = Math.round(beats * this.beat * this.rate);
    const [dl, dr] = [l.slice(), r.slice()];
    for (let i = 0; i < n; i++) {
      const [a, b] = [(i - d + n) % n, (i - d * 2 + n * 2) % n];
      l[i]! += dr[a]! * level + dl[b]! * level * level;
      r[i]! += dl[a]! * level + dr[b]! * level * level;
    }
  }
  done(drive: number): Stereo {
    for (const c of this.out) for (let i = 0; i < c.length; i++) c[i] = Math.tanh(c[i]! * drive) * 0.8;
    return this.out;
  }
}

const kick = (t: Tape, rate: number, at: number, level = 0.95, deep = 48) => {
  let turn = 0;
  t.add(at, 0.34, level, 0, (s) => { turn += (TAU * (deep + 110 * Math.exp(-s * 32))) / rate; return Math.sin(turn) * Math.exp(-s / 0.14); });
};

function neon(rate: number): Stereo {
  const rnd = new Random(84);
  const t = new Tape(rate, 102, 64);
  const roots = [45, 41, 48, 43, 45, 41, 50, 52];
  const chords = [[57, 60, 64], [53, 57, 60], [55, 60, 64], [55, 59, 62], [57, 60, 64], [53, 57, 65], [57, 62, 65], [56, 59, 64]];
  const tune = [76, 0, 72, 74, 76, 0, 79, 0, 74, 0, 72, 0, 69, 72, 74, 0];
  for (let b = 0; b < 64; b++) {
    const bar = Math.floor(b / 8) % 8;
    // Arpeggio: the thing that makes it sound like headlights on wet asphalt.
    for (let k = 0; k < 4; k++) {
      const c = chords[bar]!;
      const n = c[(b * 4 + k) % 3]! + (k % 2 ? 12 : 0) + 12;
      const f = note(n);
      const low = t.low();
      t.add(b + k / 4, 0.22, 0.075, k % 2 ? 0.45 : -0.45, (s) => low(saw(f, s) + saw(f * 1.006, s), 500 + 2600 * Math.exp(-s * 15)) * Math.exp(-s / 0.09));
    }
    for (const off of [0, 0.5]) {
      const f = note(roots[bar]! - 12 + (off && b % 4 === 3 ? 12 : 0));
      const low = t.low();
      t.add(b + off, 0.27, 0.42, 0, (s) => low(saw(f, s) + Math.sin(TAU * f * s), 240 + 900 * Math.exp(-s * 14)) * Math.exp(-s / 0.17) * Math.min(1, s / 0.004));
    }
  }
  for (let k = 0; k < 8; k++) for (const n of chords[k]!) for (const side of [-0.6, 0.6]) {
    const f = note(n) * (1 + side * 0.004);
    const low = t.low();
    t.add(k * 8, t.beat * 8.4, 0.042, side, (s) => low(saw(f, s), 700 + 500 * Math.sin(s * 0.8)) * Math.min(1, s / 0.6) * Math.min(1, (t.beat * 8.4 - s) / 0.5));
  }
  t.echo(0.75, 0.3);
  for (let b = 0; b < 64; b++) {
    if (b >= 8) kick(t, rate, b);
    if (b % 2 && b >= 8) t.add(b, 0.5, 0.4, 0, (s) => rnd.range(-1, 1) * (s < 0.17 ? Math.exp(-s / 0.12) : 0.24 * Math.exp(-(s - 0.17) / 0.03)) + Math.sin(TAU * 190 * s) * Math.exp(-s / 0.05) * 0.5); // gated, like it's 1985
    let was = 0;
    t.add(b + 0.5, 0.1, 0.1, 0.25, (s) => { const n = rnd.range(-1, 1); const y = n - was; was = n; return y * Math.exp(-s / 0.03); });
  }
  for (let b = 32; b < 64; b++) {
    const n = tune[b % 16]!;
    if (!n) continue;
    const f = note(n);
    for (const [late, level] of [[0, 0.13], [0.75, 0.055], [1.5, 0.025]] as const) t.add(b + late, 0.62, level, late ? 0.5 - late * 0.6 : 0, (s) => (tri(f * (1 + 0.004 * Math.sin(s * 34)), s) + 0.4 * saw(f, s) * 0.5) * Math.min(1, s / 0.01) * Math.exp(-s / 0.26));
  }
  return t.done(1.05);
}

function block(rate: number): Stereo {
  const rnd = new Random(97);
  const t = new Tape(rate, 88, 32);
  const keys = [[50, 57, 60, 65], [48, 55, 60, 64], [46, 53, 57, 62], [45, 52, 55, 61]];
  for (let bar = 0; bar < 8; bar++) {
    const at = bar * 4;
    const c = keys[bar % 4]!;
    // A tired electric piano, sampled off a dusty record.
    for (const off of [0, 1.5, 2.75]) c.forEach((n, i) => {
      const f = note(n + 12);
      const low = t.low();
      t.add(at + off + i * 0.018, 1.3, 0.085, i % 2 ? 0.3 : -0.3, (s) => low(Math.sin(TAU * f * s * (1 + 0.0022 * Math.sin(s * 5))) + 0.35 * Math.sin(TAU * f * 2 * s) * Math.exp(-s * 7), 1900) * Math.min(1, s / 0.006) * Math.exp(-s / 0.5));
    });
    const sub = (off: number, n: number, long: number) => { const f = note(n); t.add(at + off, long, 0.52, 0, (s) => Math.sin(TAU * f * s + 0.5 * Math.sin(TAU * f * s)) * Math.min(1, s / 0.01) * Math.min(1, (long - s) / 0.06)); };
    sub(0, c[0]! - 12, 0.62);
    sub(1.75, c[0]! - 12, 0.3);
    sub(2.5, c[0]! - 5, 0.5);
    for (const off of bar % 2 ? [0, 1.25, 2.5, 3.5] : [0, 2.25, 2.5]) kick(t, rate, at + off, 0.9, 52);
    for (const off of [1, 3]) t.add(at + off + 0.012, 0.24, 0.52, 0.04, (s) => rnd.range(-1, 1) * Math.exp(-s / 0.06) + Math.sin(TAU * 205 * s) * Math.exp(-s / 0.04));
    for (let k = 0; k < 8; k++) {
      // The off beats drag a little. That is what makes heads nod.
      const late = k % 2 ? 0.58 - 0.5 : 0;
      let was = 0;
      t.add(at + k / 2 + late, k === 7 ? 0.2 : 0.07, k % 2 ? 0.1 : 0.16, 0.3, (s) => { const n = rnd.range(-1, 1); const y = n - was; was = n; return y * Math.exp(-s / (k === 7 ? 0.07 : 0.02)); });
    }
    if (bar % 4 > 1) for (const [off, n] of [[0.5, 74], [1, 77], [1.5, 74], [3, 72], [3.5, 69]] as const) {
      const f = note(n);
      const low = t.low();
      t.add(at + off, 0.4, 0.085, -0.45, (s) => low(saw(f, s), 1500) * Math.min(1, s / 0.02) * Math.exp(-s / 0.16));
    }
  }
  // Crackle.
  for (let k = 0; k < 260; k++) t.add(rnd.range(0, 32), 0.002, rnd.range(0.02, 0.09), rnd.range(-0.8, 0.8), () => rnd.range(-1, 1));
  return t.done(1.15);
}

function blue(rate: number): Stereo {
  const rnd = new Random(56);
  const t = new Tape(rate, 72, 32);
  const chords = [[48, 55, 58, 63, 67], [53, 57, 60, 63, 67], [46, 53, 57, 62, 65], [51, 55, 58, 62, 65], [45, 51, 55, 60, 63], [50, 54, 57, 60, 65], [43, 50, 53, 58, 62], [43, 47, 53, 56, 63]];
  const walk = [[36, 39, 43, 46], [41, 45, 48, 45], [34, 38, 41, 44], [39, 43, 46, 43], [33, 36, 39, 43], [38, 42, 45, 42], [31, 34, 38, 41], [31, 35, 41, 35]];
  const horn: [number, number, number][] = [[2, 75, 1.4], [3.5, 72, 0.5], [4, 74, 2.2], [9, 70, 0.6], [9.66, 72, 0.5], [10.2, 74, 1.6], [12, 70, 2.4], [17, 79, 1.2], [18.33, 77, 0.6], [19, 75, 1.7], [21, 74, 0.5], [21.66, 72, 2], [25, 70, 0.7], [25.66, 67, 0.6], [26.33, 70, 1.3], [28, 67, 2.8]];
  for (let bar = 0; bar < 8; bar++) {
    for (const off of [0.02, bar % 2 ? 2.66 : 1.66]) chords[bar]!.slice(1).forEach((n, i) => {
      const f = note(n);
      t.add(bar * 4 + off + i * 0.03, 2, 0.06, (i - 1.5) * 0.25, (s) => [1, 2, 3, 4.02].reduce((y, h, k) => y + (Math.sin(TAU * f * h * s) * Math.exp(-s * (1.4 + k * 1.6))) / (1 + k * 1.5), 0) * Math.min(1, s / 0.004));
    });
    for (let b = 0; b < 4; b++) {
      const f = note(walk[bar]![b]!);
      t.add(bar * 4 + b, 0.72, 0.42, 0, (s) => (Math.sin(TAU * f * s) + 0.35 * Math.sin(TAU * f * 2 * s) * Math.exp(-s * 9) + 0.12 * Math.sin(TAU * f * 3 * s) * Math.exp(-s * 14)) * Math.min(1, s / 0.008) * Math.exp(-s / 0.33));
      for (const [off, level] of b % 2 ? [[0, 0.1], [0.66, 0.07]] : [[0, 0.07]]) {
        let was = 0;
        t.add(bar * 4 + b + off!, 0.5, level!, 0.35, (s) => { const n = rnd.range(-1, 1); const y = (n - was) * 0.5 + 0.1 * Math.sin(TAU * 4210 * s); was = n; return y * Math.exp(-s / 0.13); });
      }
      const low = t.low();
      t.add(bar * 4 + b, 0.5, 0.05, -0.3, (s) => low(rnd.range(-1, 1), 2600) * Math.sin(Math.PI * Math.min(1, s / 0.5)) * 2); // brushes
    }
  }
  for (const [at, n, beats] of horn) {
    const f = note(n - 12);
    const long = beats * t.beat;
    const low = t.low();
    let phase = 0;
    t.add(at, long, 0.16, -0.12, (s) => {
      phase += (f * (1 + 0.006 * Math.sin(s * 31) * Math.min(1, s / 0.5) - 0.02 * Math.exp(-s * 22))) / rate;
      return low(2 * (phase % 1) - 1 + rnd.range(-0.09, 0.09), 500 + 1500 * Math.min(1, s / 0.12) * Math.exp(-s * 0.6)) * Math.min(1, s / 0.05) * Math.min(1, (long - s) / 0.12);
    });
  }
  t.echo(1.33, 0.14);
  return t.done(1.1);
}

export const play: Record<StationId, (rate: number) => Stereo> = { neon, block, blue };
