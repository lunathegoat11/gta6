/*
 * Packs the pictures for the iPhone: ASTC stays compressed on the graphics chip, where a JPEG or WebP unfolds to nine
 * times the size. Needs Xcode. Writes public/astc, which git leaves out, and only redoes what has changed.
 *   node tools/bake-phone.mjs
 */
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const from = new URL('../public/', import.meta.url).pathname;
const to = join(from, 'astc');
const temp = mkdtempSync(join(tmpdir(), 'astc-'));
const jobs = [];
const age = (file) => { try { return statSync(file).mtimeMs; } catch { return 0; } };

/** flip: three turns pictures it loads by itself upside down, and can't do that with packed ones. */
function plan(source, name, flip, made = age(source)) {
  const out = join(to, `${name}.ktx`);
  if (age(out) > Math.max(made, age(new URL(import.meta.url).pathname))) return;
  mkdirSync(dirname(out), { recursive: true });
  const color = !/normal|-arm|_nor_|_arm_/.test(name);
  const format = /-arm|_arm_/.test(name) ? 'ASTC8x8' : 'ASTC6x6';
  jobs.push(async () => {
    const png = join(temp, `${name.replaceAll('/', '_')}.png`);
    await run('sips', ['-s', 'format', 'png', source, '--out', png]);
    await run('xcrun', ['TextureConverter', `--compression_format=${format}`, ...(color ? ['--srgb_format'] : []), ...(flip ? ['--flip_y'] : []), `--output=${out}`, png]);
    if (!age(out)) throw new Error(`${name} was not written`);
  });
}

for (const f of readdirSync(join(from, 'textures'))) if (f.endsWith('.jpg')) plan(join(from, 'textures', f), basename(f, '.jpg'), true);
for (const f of readdirSync(join(from, 'textures/people'))) if (f.endsWith('.webp')) plan(join(from, 'textures/people', f), `people/${basename(f, '.webp')}`, true);

// The street kit carries its pictures inside. They come out, and one white pixel takes the place of each.
const kit = join(from, 'models/street-kit-lite.glb');
const glb = readFileSync(kit);
const length = glb.readUInt32LE(12);
const json = JSON.parse(glb.subarray(20, 20 + length).toString());
const bin = glb.subarray(28 + length);
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==', 'base64');
const pictures = new Set(json.images.map((i) => i.bufferView));
for (const image of json.images) {
  const view = json.bufferViews[image.bufferView];
  const file = join(temp, `${image.name}.webp`);
  writeFileSync(file, bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength));
  plan(file, `kit/${image.name}`, false, age(kit));
  image.mimeType = 'image/png';
}
for (const t of json.textures) {
  t.source ??= t.extensions.EXT_texture_webp.source;
  t.name = json.images[t.source].name;
  delete t.extensions;
}
for (const key of ['extensionsUsed', 'extensionsRequired']) {
  json[key] = (json[key] ?? []).filter((e) => e !== 'EXT_texture_webp');
  if (!json[key].length) delete json[key];
}
const parts = [];
let at = 0;
json.bufferViews.forEach((view, i) => {
  const data = pictures.has(i) ? pixel : bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
  const room = Math.ceil(data.length / 4) * 4;
  parts.push(data, Buffer.alloc(room - data.length));
  Object.assign(view, { byteOffset: at, byteLength: data.length });
  at += room;
});
json.buffers[0].byteLength = at;
const text = Buffer.from(JSON.stringify(json));
const head = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)]);
const numbers = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((v, i) => b.writeUInt32LE(v, i * 4)); return b; };
mkdirSync(to, { recursive: true });
writeFileSync(join(to, 'street-kit.glb'), Buffer.concat([numbers(0x46546c67, 2, 28 + head.length + at, head.length, 0x4e4f534a), head, numbers(at, 0x004e4942), ...parts]));

const count = jobs.length;
await Promise.all(Array.from({ length: Math.max(2, Math.floor(cpus().length / 2)) }, async () => { for (let job; (job = jobs.shift());) await job(); }));
rmSync(temp, { recursive: true });
console.log(`Pictures for the phone: ${count} packed, the rest were up to date.`);
