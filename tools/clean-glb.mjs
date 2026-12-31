/* Drops references to pictures that Blender left out of an exported GLB.  node tools/clean-glb.mjs file.glb */
import { readFileSync, writeFileSync } from 'node:fs';
const file = process.argv[2];
const d = readFileSync(file);
const n = d.readUInt32LE(12);
const j = JSON.parse(d.subarray(20, 20 + n).toString());
const has = (i) => { const t = j.textures[i]; return t.source !== undefined || Object.values(t.extensions ?? {}).some((e) => e.source !== undefined); };
for (const m of j.materials) {
  for (const o of [m, m.pbrMetallicRoughness ?? {}]) for (const [k, v] of Object.entries(o)) {
    if (/Texture$/.test(k) && !has(v.index)) { console.log(m.name, k, 'dropped'); delete o[k]; }
  }
}
const text = Buffer.from(JSON.stringify(j));
const padded = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)]);
const head = Buffer.from(d.subarray(0, 20));
const rest = d.subarray(20 + n);
head.writeUInt32LE(20 + padded.length + rest.length, 8);
head.writeUInt32LE(padded.length, 12);
writeFileSync(file, Buffer.concat([head, padded, rest]));
console.log(j.materials.map((m) => `${m.name}: ${m.alphaMode ?? 'OPAQUE'} ${JSON.stringify(m.pbrMetallicRoughness?.baseColorFactor ?? '')}`).join('\n'));
