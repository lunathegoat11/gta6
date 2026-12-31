import { Random } from '../world/random';

/*
 * Big noises, worked out sample by sample when the game loads: too many layers to build from oscillators while playing.
 * Each is two channels, left and right.
 */

export type Stereo = [Float32Array, Float32Array];
const TAU = Math.PI * 2;

/** A resonance that rings when noise or a knock goes through it. */
class Ring {
  private y1 = 0;
  private y2 = 0;
  private a: number;
  private b: number;
  private g: number;
  constructor(freq: number, decay: number, rate: number) {
    const r = Math.exp(-1 / (decay * rate));
    this.a = 2 * r * Math.cos((TAU * freq) / rate);
    this.b = -r * r;
    this.g = Math.sin((TAU * freq) / rate);
  }
  step(x: number): number {
    const y = this.g * x + this.a * this.y1 + this.b * this.y2;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

/** Two poles that let only low notes through. The cutoff may change as it goes. */
class Low {
  private a = 0;
  private b = 0;
  step(x: number, cut: number, rate: number): number {
    const k = 1 - Math.exp((-TAU * cut) / rate);
    this.a += k * (x - this.a);
    this.b += k * (this.a - this.b);
    return this.b;
  }
}

const make = (seconds: number, rate: number): Stereo => [new Float32Array(Math.ceil(seconds * rate)), new Float32Array(Math.ceil(seconds * rate))];

/** Brings the loudest moment to a level, and lets the end fade. */
function finish(out: Stereo, peak: number, rate: number): Stereo {
  let most = 1e-6;
  for (const c of out) for (const v of c) most = Math.max(most, Math.abs(v));
  const tail = Math.min(out[0].length, Math.round(0.12 * rate));
  for (const c of out) {
    for (let i = 0; i < c.length; i++) c[i]! *= (peak / most) * Math.min(1, (c.length - i) / tail);
  }
  return out;
}

/** A car's fuel tank going up between buildings. */
export function explosionNoise(rate: number, seed: number): Stereo {
  const rnd = new Random(seed);
  const out = make(4.6, rate);
  out.forEach((c, side) => {
    const roar = new Low();
    const belly = new Low();
    const rumble = new Low();
    let turn = 0;
    let gust = 1;
    let aim = 1;
    for (let i = 0; i < c.length; i++) {
      const t = i / rate;
      const n = rnd.range(-1, 1);
      // The front of the blast: a few thousandths of a second, everything at once.
      const crack = n * Math.exp(-t / 0.006) * 1.5;
      // The pressure wave, felt more than heard.
      turn += (TAU * (38 + 95 * Math.exp(-t * 8))) / rate;
      const wave = Math.sin(turn) * (1 - Math.exp(-t / 0.003)) * (Math.exp(-t / 0.3) * 1.1 + Math.exp(-t / 1.1) * 0.15);
      // The fireball: noise that starts bright and closes down as it rolls upward, in gusts.
      if (i % Math.round(rate / 19) === 0) aim = rnd.range(0.45, 1.35);
      gust += (aim - gust) * (14 / rate);
      const fire = roar.step(n, 340 + 6000 * Math.exp(-t * 6) + 900 * Math.exp(-t * 1.3), rate) * (Math.exp(-t / 0.22) * 2.8 + Math.exp(-t / 0.95) * 2.6 * gust);
      const body = belly.step(n, 210, rate) * (Math.exp(-t / 0.7) * 3.4 * gust);
      const far = rumble.step(rnd.range(-1, 1), 60, rate) * Math.min(1, t / 0.25) * Math.exp(-t / 1.5) * 4 * gust;
      c[i] = Math.tanh((crack + wave + fire + body + far) * 1.7);
    }
    // The fronts across the street throw it back, duller each time.
    for (const [late, level, cut] of [[0.098 + side * 0.021, 0.42, 1500], [0.21 - side * 0.034, 0.3, 850], [0.37 + side * 0.045, 0.2, 480], [0.62, 0.12, 300]] as const) {
      const wall = new Low();
      const d = Math.round(late * rate);
      for (let i = c.length - 1; i >= d; i--) c[i]! += level * c[i - d]! * 0.5;
      for (let i = d; i < c.length; i++) c[i]! += level * wall.step(c[i - d]!, cut, rate) * 0.5;
    }
  });
  // Metal and glass come down over the next seconds.
  for (let k = 0; k < 46; k++) {
    const at = 0.5 + rnd.next() ** 1.4 * 2.9;
    const heavy = rnd.chance(0.3);
    knock(out, rate, at, heavy ? rnd.range(260, 900) : rnd.range(1500, 5200), heavy ? 0.09 : 0.035, rnd.range(0.02, heavy ? 0.1 : 0.05), rnd.range(-0.8, 0.8), rnd);
  }
  return finish(out, 1, rate);
}

/** One thing hitting another: a click that rings at three notes that don't fit together. */
function knock(out: Stereo, rate: number, at: number, freq: number, decay: number, level: number, side: number, rnd: Random): void {
  const rings = [new Ring(freq, decay, rate), new Ring(freq * 1.59, decay * 0.7, rate), new Ring(freq * 2.71, decay * 0.45, rate)];
  const from = Math.round(at * rate);
  const click = Math.round(rate * 0.0016);
  const end = Math.min(out[0].length - from, Math.round(decay * 7 * rate));
  const [l, r] = [Math.sqrt(0.5 - side / 2), Math.sqrt(0.5 + side / 2)];
  for (let i = 0; i < end; i++) {
    const x = i < click ? rnd.range(-1, 1) : 0;
    const y = (rings[0]!.step(x) + rings[1]!.step(x) * 0.6 + rings[2]!.step(x) * 0.4) * level;
    out[0][from + i]! += y * l;
    out[1][from + i]! += y * r;
  }
}

/** One second of a helicopter, to be played in a loop: eleven beats of the blades, and the turbine behind them. */
export function rotorNoise(rate: number): Stereo {
  const rnd = new Random(31);
  const out = make(1, rate);
  const BEATS = 11;
  out.forEach((c, side) => {
    const slap = new Low();
    const wash = new Low();
    for (let i = 0; i < c.length; i++) {
      const t = i / rate;
      const beat = (t * BEATS) % 1;
      const hit = Math.exp(-beat * 9) * Math.min(1, beat / 0.03);
      const n = rnd.range(-1, 1);
      c[i] = Math.tanh(slap.step(n, 260 + 900 * hit, rate) * hit * 5 + Math.sin(TAU * 74 * (t + side * 0.0004)) * hit * 0.55 + wash.step(n, 1500, rate) * 0.13
        + Math.sin(TAU * 612 * t) * 0.02 + Math.sin(TAU * 1224 * t) * 0.012);
    }
  });
  return [out[0].map((v) => v * 0.7), out[1].map((v) => v * 0.7)];
}

export const TEMPO = 124;
/** Eight bars of house music, to be played in a loop: drums, a bass line, chords and a little tune. */
export function clubLoop(rate: number): Stereo {
  const rnd = new Random(5);
  const beat = 60 / TEMPO;
  const out = make(beat * 32, rate);
  const total = out[0].length;
  const note = (n: number) => 440 * 2 ** ((n - 69) / 12);
  /** Adds a sound that starts at a time and wraps around the end, so the loop has no seam. */
  const add = (at: number, length: number, level: number, pan: number, voice: (t: number) => number) => {
    const from = Math.round(at * rate);
    const [l, r] = [level * Math.min(1, 1 - pan), level * Math.min(1, 1 + pan)];
    for (let i = 0; i < length * rate; i++) {
      const y = voice(i / rate);
      const k = (from + i) % total;
      out[0][k]! += y * l;
      out[1][k]! += y * r;
    }
  };
  const saw = (f: number, t: number) => 2 * ((f * t) % 1) - 1;
  const roots = [45, 45, 41, 43, 45, 45, 48, 43];
  const chords = [[57, 60, 64, 67], [57, 60, 64, 69], [53, 57, 60, 64], [55, 59, 62, 65], [57, 60, 64, 67], [57, 60, 64, 71], [52, 55, 60, 64], [55, 59, 62, 67]];
  for (let b = 0; b < 32; b++) {
    const at = b * beat;
    const bar = Math.floor(b / 4);
    let turn = 0;
    add(at, 0.34, 0.95, 0, (t) => { turn += (TAU * (46 + 130 * Math.exp(-t * 34))) / rate; return Math.sin(turn) * Math.exp(-t / 0.13) + (t < 0.003 ? rnd.range(-0.5, 0.5) : 0); });
    if (b % 2 === 1) add(at, 0.2, 0.34, 0.08, (t) => rnd.range(-1, 1) * (Math.exp(-t / 0.05) + (t < 0.03 ? 0.6 * Math.sin(t * 700) : 0)));
    for (const [off, long] of [[0.5, 0.075], [0.25, 0.018], [0.75, 0.02]] as const) {
      let was = 0;
      add(at + off * beat, long * 5, off === 0.5 ? 0.17 : 0.07, off === 0.25 ? -0.4 : 0.3, (t) => { const n = rnd.range(-1, 1); const y = n - was; was = n; return y * Math.exp(-t / long); });
    }
    // The bass answers the kick, never on top of it.
    for (const [off, up] of [[0.5, 0], [0.75, b % 4 === 3 ? 12 : 0], ...(b % 4 === 2 ? [[0.25, 7]] : [])] as [number, number][]) {
      const f = note(roots[bar]! + up - 12);
      const low = new Low();
      add(at + off * beat, beat * 0.3, 0.5, 0, (t) => low.step(saw(f, t) + saw(f * 1.004, t) * 0.6, 160 + 900 * Math.exp(-t * 16), rate) * Math.min(1, t / 0.004) * Math.exp(-t / 0.16));
    }
    if (b % 4 === 0) for (const off of [0, 0.75, 1.5, 2.75]) {
      const low = [new Low(), new Low()];
      [-0.35, 0.35].forEach((pan, side) => add(at + off * beat, 0.5, 0.12, pan, (t) => {
        let y = 0;
        for (const n of chords[bar]!) y += saw(note(n) * (side ? 1.003 : 0.998), t);
        return low[side]!.step(y, 500 + 3400 * Math.exp(-t * 8), rate) * Math.min(1, t / 0.005) * Math.exp(-t / 0.15);
      }));
    }
    if (bar >= 4) for (const off of [0, 0.5]) {
      const n = chords[bar]![(b * 2 + off * 2 + (b % 3)) % 4]! + 12;
      for (const [late, level] of [[0, 0.09], [0.75, 0.045], [1.5, 0.022]] as const) add(at + (off + late) * beat, 0.35, level, late ? (late > 1 ? 0.6 : -0.6) : 0, (t) => (Math.sin(TAU * note(n) * t) + 0.3 * Math.sin(TAU * note(n) * 2 * t)) * Math.min(1, t / 0.004) * Math.exp(-t / 0.11));
    }
  }
  for (const c of out) for (let i = 0; i < c.length; i++) c[i] = Math.tanh(c[i]! * 1.05) * 0.8;
  return out;
}

/** How hard a crash is. */
export type Weight = 0 | 1 | 2 | 3;
/** From which change of speed on, metres per second: a tap, a bump, a smash, a wreck. */
export const WEIGHTS = [0, 3.2, 8, 15] as const;

const PANELS = [96, 143, 227, 341, 512, 780, 1130, 1690, 2450];

/** Bodywork giving way. A tap is a plastic thud; a wreck folds, tears, loses its glass and drops parts. */
export function crashNoise(rate: number, weight: Weight, seed: number): Stereo {
  const rnd = new Random(seed);
  const out = make([0.35, 0.7, 1.5, 2.4][weight]!, rate);
  const [fold, grains, ringing, low] = ([[0.02, 3, 0.03, 0.05], [0.07, 14, 0.09, 0.08], [0.17, 60, 0.16, 0.13], [0.34, 150, 0.24, 0.2]] as const)[weight];
  const size = Math.round(fold * rate);

  // What pushes the metal: a first blow, then folds one after another, fewer and fewer.
  const blows = new Float32Array(out[0].length);
  const add = (at: number, level: number, length: number) => {
    const from = Math.round(at * rate);
    const n = Math.round(length * rate);
    for (let i = 0; i < n && from + i < blows.length; i++) blows[from + i]! += rnd.range(-1, 1) * level * (1 - i / n) ** 2;
  };
  add(0, 1, 0.004 + weight * 0.003);
  for (let k = 0; k < grains; k++) {
    const when = rnd.next() ** 1.7;
    add((when * size) / rate, rnd.range(0.25, 0.95) * (1 - when * 0.65), rnd.range(0.002, 0.011));
  }

  out.forEach((c, side) => {
    const rings = PANELS.map((f) => new Ring(f * rnd.range(0.94, 1.06), (ringing * 220) / (f + 140), rate));
    const crunch = new Low();
    const thud = new Low();
    let turn = 0;
    for (let i = 0; i < c.length; i++) {
      const t = i / rate;
      const x = blows[Math.max(0, i - side * 9)]!;
      let y = crunch.step(x, weight === 0 ? 900 : 2400 + weight * 1500, rate) * (weight === 0 ? 0.6 : 1.7);
      rings.forEach((r, k) => { y += r.step(x) * (weight === 0 ? (k < 5 ? 0.09 : 0.01) : 0.14); });
      turn += (TAU * (44 + 58 * Math.exp(-t * 28))) / rate;
      y += Math.sin(turn) * Math.exp(-t / low) * (0.5 + weight * 0.32) * Math.min(1, t / 0.002);
      y += thud.step(x, 190, rate) * (2 + weight * 1.6);
      c[i] = Math.tanh(y * (0.9 + weight * 0.35));
    }
  });

  if (weight >= 2) {
    // Steel tearing: narrow noise that slides down, uneven.
    const strips = weight === 3 ? 5 : 2;
    for (let k = 0; k < strips; k++) {
      const from = rnd.range(0.02, 0.05 + fold * 0.8);
      const length = rnd.range(0.09, 0.16 + weight * 0.05);
      const pitch = rnd.range(520, 1500);
      let phase = 0;
      const start = Math.round(from * rate);
      const n = Math.round(length * rate);
      const pan = rnd.range(0.25, 0.75);
      for (let i = 0; i < n && start + i < out[0].length; i++) {
        const s = i / n;
        phase += (TAU * pitch * (1 - s * 0.35) * (1 + rnd.range(-0.35, 0.35))) / rate;
        const y = Math.sin(phase + Math.sin(phase * 0.51) * 1.8) * Math.sin(Math.PI * s) * 0.17 * rnd.range(0.5, 1);
        out[0][start + i]! += y * (1 - pan) * 2;
        out[1][start + i]! += y * pan * 2;
      }
    }
    // The windows: one bright crash, then splinters skipping over the road.
    const pane = Math.round(0.03 * rate);
    out.forEach((c) => {
      let before = 0;
      for (let i = pane; i < c.length; i++) {
        const n = rnd.range(-1, 1);
        const t = (i - pane) / rate;
        c[i]! += (n - before) * 0.17 * (weight - 1) * Math.exp(-t / 0.055);
        before = n;
      }
    });
    for (let k = 0; k < 26 * (weight - 1); k++) {
      knock(out, rate, 0.04 + rnd.next() ** 2 * (0.5 + weight * 0.22), rnd.range(3200, 9500), rnd.range(0.008, 0.035), rnd.range(0.03, 0.13), rnd.range(-0.9, 0.9), rnd);
    }
    // And the pieces that came off.
    for (let k = 0; k < 5 * (weight - 1); k++) {
      knock(out, rate, rnd.range(0.35, 0.6 + weight * 0.35), rnd.range(300, 1300), rnd.range(0.03, 0.09), rnd.range(0.06, 0.2), rnd.range(-0.7, 0.7), rnd);
    }
  }
  return finish(out, [0.24, 0.42, 0.8, 1][weight]!, rate);
}
