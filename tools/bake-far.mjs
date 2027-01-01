// Plain versions of everything in the kits, for when it is far away. Only shapes: materials come from the real ones.
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { simplifyPrimitive, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const M = new URL('../public/models/', import.meta.url).pathname; // needs @gltf-transform/core, extensions, functions and meshoptimizer
const out = new Document(); const buffer = out.createBuffer(); const scene = out.createScene();
let a = 0, b = 0;
for (const kit of ['street-kit-lite', 'trees-lite', 'shop', 'rooms', 'newyork']) {
  const doc = await io.read(`${M}${kit}.glb`); await doc.transform(weld());
  for (const node of doc.getRoot().getDefaultScene()?.listChildren() ?? doc.getRoot().listScenes()[0].listChildren()) {
    let i = 0;
    node.traverse((n) => { for (const p of n.getMesh()?.listPrimitives() ?? []) {
      const index = i++; const before = p.getIndices().getCount() / 3;
      if (before < 90 || p.getAttribute('JOINTS_0')) continue;
      const q = p.clone();
      for (const s of q.listSemantics()) q.setAttribute(s, q.getAttribute(s).clone());
      q.setIndices(q.getIndices().clone());
      {
        const at = q.getAttribute('POSITION'); const pos = new Float32Array(at.getCount() * 3);
        for (let v = 0, e = []; v < at.getCount(); v++) { at.getElement(v, e); pos.set(e, v * 3); }
        const idx = new Uint32Array(q.getIndices().getArray()); const target = Math.max(12, Math.floor(before * 0.16)) * 3;
        let [to] = MeshoptSimplifier.simplify(idx, pos, 3, target, 0.06, ['Permissive', 'Prune']);
        if (to.length > idx.length * 0.35 && before > 200) { const [rough] = MeshoptSimplifier.simplifySloppy(idx, pos, 3, null, Math.floor(before * 0.25) * 3, 0.08); if (rough.length > 36) to = rough; }
        q.setIndices(q.getIndices().setArray(to));
        // Only the corners still in use.
        const [map, n] = MeshoptSimplifier.compactMesh(to);
        for (const s of q.listSemantics()) { const x = q.getAttribute(s), k = x.getElementSize(), from = x.getArray(), fresh = new from.constructor(n * k); for (let v = 0; v < map.length; v++) if (map[v] !== 0xffffffff) for (let c = 0; c < k; c++) fresh[map[v] * k + c] = from[v * k + c]; x.setArray(fresh); }
      }
      const after = q.getIndices().getCount() / 3;
      if (after > before * 0.7 || after < 4) { console.log('kept', node.getName(), index, before, after); continue; }
      a += before; b += after;
      const r = out.createPrimitive();
      const copy = (x) => out.createAccessor().setType(x.getType()).setArray(x.getArray()).setNormalized(x.getNormalized()).setBuffer(buffer);
      for (const s of q.listSemantics()) r.setAttribute(s, copy(q.getAttribute(s)));
      r.setIndices(copy(q.getIndices()));
      scene.addChild(out.createNode(`${node.getName()}|${index}`).setMesh(out.createMesh().addPrimitive(r)).setExtras({ of: node.getName(), part: index }));
    } });
  }
}
await io.write(`${M}far.glb`, out); console.log(a, '->', b);
