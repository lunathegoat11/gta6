// Cuts the recordings in assets/sounds into single hits for the game. Needs ffmpeg. Run: node tools/bake-sounds.mjs
// Each layer: [recording, start, length, gain, delay, filter]. Lengths and delays in seconds.
import { execFileSync } from 'node:child_process';
import { writeFileSync, unlinkSync } from 'node:fs';

const RATE = 44100;
const body = [0.1, 1.68, 4.85, 6.18, 7.7, 10.53, 12.33, 14.18].map((at) => [[478155, at, 0.42, 1, 0]]);
const face = [0.34, 1.95, 3.48, 5.13].map((at) => [[503277, at, 0.5, 1, 0]]);
const SOUNDS = {
  punch: [...body, ...face],
  // A body going down, or meeting a car.
  fall: [0.55, 2.57, 4.57, 6.57, 8.54, 10.59, 12.55].map((at) => [[586841, at, 0.55, 1, 0]]),
  // A bumper giving: mostly thud, a little sheet metal.
  crash0: [[1.72, 0.55], [7.91, 4.57], [12.73, 8.54], [16.58, 10.59]].map(([tin, thud]) => [[806647, tin, 0.5, 0.45, 0, 'lowpass=f=3800'], [586841, thud, 0.4, 1, 0, 'lowpass=f=900']]),
  crash1: [[38.08, 0.55, 2.57], [40.1, 1, 6.57], [42.8, 0.95, 12.55]].map(([at, long, thud]) => [[675850, at, long, 1, 0], [586841, thud, 0.4, 0.8, 0, 'lowpass=f=500']])
    .concat([[[675911, 7.02, 0.9, 1, 0], [586841, 4.57, 0.4, 0.7, 0, 'lowpass=f=500']]]),
  crash2: [
    [[426021, 1.4, 1.7, 1, 0]],
    [[237375, 0.42, 2.2, 1, 0], [592388, 0.02, 1.2, 0.3, 0.04, 'highpass=f=1800']],
    [[675911, 2.85, 1.7, 1, 0], [426021, 1.4, 0.5, 0.5, 0], [592388, 0.6, 1.3, 0.35, 0.05, 'highpass=f=1500']],
  ],
  crash3: [
    [[807437, 0, 1.03, 1, 0], [592388, 0.02, 2.2, 0.8, 0.03]],
    [[426021, 1.4, 1.9, 1, 0], [592388, 0.02, 2.2, 0.75, 0.06], [237375, 0.42, 3.2, 0.6, 0.11]],
    [[807437, 0, 1.03, 0.9, 0], [675911, 2.85, 1.7, 0.7, 0.08], [237375, 0.42, 3.4, 0.7, 0.02], [592388, 0.3, 1.8, 0.45, 0.2, 'highpass=f=1200']],
  ],
};

const read = ([file, at, long, gain, , filter]) => {
  // Starts a little early: the exact beginning is found below.
  const early = Math.min(at, 0.03);
  const out = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(at - early), '-t', String(long + early), '-i', `assets/sounds/${file}.mp3`,
    ...(filter ? ['-af', filter] : []), '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1e9 });
  let x = new Float32Array(out.buffer.slice(out.byteOffset, out.byteOffset + out.length));
  const top = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const start = Math.max(0, x.findIndex((v) => Math.abs(v) > top * 0.12) - 40);
  x = x.subarray(start);
  // The same strength for every layer, measured over the first blow.
  const n = Math.min(x.length, Math.round(0.12 * RATE));
  let e = 0;
  for (let i = 0; i < n; i++) e += x[i] ** 2;
  const k = (gain * 0.25) / Math.sqrt(e / n);
  const fade = Math.min(x.length, Math.round(Math.min(0.5, long * 0.45) * RATE));
  return x.map((v, i) => v * k * Math.min(1, i / 20) * Math.min(1, (x.length - i) / fade) ** 1.6);
};

const list = {};
for (const [name, takes] of Object.entries(SOUNDS)) {
  list[name] = takes.length;
  takes.forEach((layers, i) => {
    const parts = layers.map((l) => [read(l), Math.round(l[4] * RATE)]);
    const mix = new Float32Array(Math.max(...parts.map(([x, d]) => x.length + d)));
    for (const [x, d] of parts) x.forEach((v, j) => { mix[j + d] += v; });
    for (let j = 0; j < mix.length; j++) mix[j] = Math.tanh(mix[j] * 1.5); // glue, and never over the top
    const top = mix.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    const raw = `public/sounds/${name}-${i}.raw`;
    writeFileSync(raw, Buffer.from(mix.map((v) => (v / top) * 0.97).buffer));
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', raw, '-sample_fmt', 's16', `public/sounds/${name}-${i}.flac`]);
    unlinkSync(raw);
  });
}
console.log(list);
