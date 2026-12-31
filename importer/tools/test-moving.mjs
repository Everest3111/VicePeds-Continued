// Checks the tail, ears and hair for ViceDynamics on a blocky test character: node tools/test-moving.mjs
import { readFileSync, writeFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { describeSource } from "../src/source.js";
import { autoMap } from "../src/bonemap.js";
import { findMoving, layParts, MOVING, HALVES } from "../src/moving.js";
import { fit, bakeMesh } from "../src/fit.js";
import { TARGETS, rest } from "../src/skeleton.js";
globalThis.self = globalThis;
let bad = 0;
const check = (ok, what) => (ok ? console.log("PASS", what) : (bad++, console.log("FAIL", what)));
const load = async (name) => {
  const bytes = readFileSync(`test-assets/${name}`);
  const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), "");
  return describeSource({ root: gltf.scene, animations: [], fileName: name, name: name.replace(/\.\w+$/, "") });
};
const wp = (b) => b.getWorldPosition(new THREE.Vector3());
for (const file of ["blocky_furry.glb", "blocky_furry_zup.glb"]) for (const kind of ["male", "female"]) {
  const src = await load(file), target = TARGETS[kind], map = autoMap(src.info, target), found = findMoving(src.info, map);
  console.log(`-- ${file}, ${kind}`);
  check([...found.keys()].sort().join() === "L.ear,R.ear,mane,tail", `found by name: ${[...found].map(([k, i]) => `${k}=${src.info[i].name}`).join(", ")}`);
  const plain = fit(src, map, target), f = fit(src, map, target, { moving: found });
  const spare = new Set(MOVING.filter((m) => found.has(m.id)).flatMap((m) => m.bones).concat(HALVES));
  let off = 0, turn = 0;
  for (const [n, b] of plain.bones) {
    if (!spare.has(n)) off = Math.max(off, wp(b).distanceTo(wp(f.bones.get(n))));
    turn = Math.max(turn, 1 - Math.abs(b.getWorldQuaternion(new THREE.Quaternion()).normalize().dot(f.bones.get(n).getWorldQuaternion(new THREE.Quaternion()).normalize())));
  }
  check(off < 1e-5, `every other bone stays where it was (${(off * 1000).toFixed(3)} mm)`);
  const mid = wp(f.bones.get("SKEL_Pelvis"));
  check(Math.abs(mid.x) < 1e-3 && Math.abs(mid.z - rest(target).pos[0].z) < 1e-3, "it stands over the middle, whichever way its file is turned");
  check(turn < 1e-5, "no bone is turned");
  const T = MOVING[0].bones.map((n) => wp(f.bones.get(n))), piece = T.slice(1).map((p, i) => p.distanceTo(T[i]));
  check(piece.every((p) => p > 0.1 && p < 0.25), `the tail's pieces: ${piece.map((p) => (p * 100).toFixed(0)).join(" ")} cm`);
  { // the bones in between, by the plugin's own rule; and a tail curled up tightly keeps to it too
    const rule = (J, H) => H.every((h, i) => { const e = J[i + 1] || J[i].clone().multiplyScalar(2).sub(J[i - 1]); return h.distanceTo(J[i].clone().add(e).multiplyScalar(0.5)) < J[i].distanceTo(e) * 0.45; });
    check(rule(T, HALVES.map((n) => wp(f.bones.get(n)))), "the six in between are where ViceDynamics takes them");
    const pts = [...Array(40).keys()].map((k) => new THREE.Vector3(0, Math.sin(k / 4) * (45 - k) / 100, -Math.cos(k / 4) * (45 - k) / 100)), pos = pts.flatMap((p) => p.toArray());
    const l = layParts({ moving: new Map([["tail", 0]]), parent: pts.map((_, k) => k - 1), place: (k) => pts[k], skin: [{ pos, holders: (v, add) => add(v, 1) }], body: new Set(), report: [] }).parts.get("tail");
    check(rule(l.joints, l.halves), "   and on a tightly curled tail");
  }
  check(T[5].z < T[0].z - 0.5, "it goes backwards");
  const ear = f.parts.get("L.ear");
  check(ear.joints[0].x > 0 && ear.tip.y > ear.joints[1].y && ear.joints[1].y > ear.joints[0].y, "the left ear is on the left and points up");
  // the skin: the same shape at rest, whole weights, tail points only on tail bones and hips
  let apart = 0, sum = 0, lost = 0, held = 0, body = 0;
  f.meshes.forEach((m, k) => {
    const a = bakeMesh(m, false).pos, b = bakeMesh(plain.meshes[k], false).pos;
    const { skinIndex: I, skinWeight: W } = m.geometry.attributes, names = m.skeleton.bones.map((x) => x.name);
    for (let v = 0; v < I.count; v++) {
      apart = Math.max(apart, Math.hypot(a[v * 3] - b[v * 3], a[v * 3 + 1] - b[v * 3 + 1], a[v * 3 + 2] - b[v * 3 + 2]));
      let w = 0, s = 0;
      for (let c = 0; c < 4; c++) { w += W.getComponent(v, c); if (spare.has(names[I.getComponent(v, c)])) s += W.getComponent(v, c); }
      sum = Math.max(sum, Math.abs(w - 1));
      if (a[v * 3 + 2] < -0.35) { s > 0.99 ? held++ : lost++; }
      if (Math.abs(a[v * 3]) > 0.25 && s > 0) body++;
    }
  });
  check(apart < 1e-4, `the shape at rest is the same (${(apart * 1000).toFixed(3)} mm)`);
  check(sum < 1e-4 && !lost && held > 40 && !body, `weights: ${held} tail points on the tail's bones, ${lost} not, ${body} arm points on them`);
  // bending the last joint moves the tip and nothing at the root
  const t5 = f.bones.get(MOVING[0].bones[5]), before = bakeMesh(f.meshes[0], false).pos;
  t5.rotateX(0.6); f.root.updateMatrixWorld(true);
  const after = bakeMesh(f.meshes[0], false).pos; let tip = 0, rootMove = 0;
  for (let v = 0; v < after.length / 3; v++) { const d = Math.hypot(after[v * 3] - before[v * 3], after[v * 3 + 1] - before[v * 3 + 1], after[v * 3 + 2] - before[v * 3 + 2]); if (before[v * 3 + 2] < -0.8) tip = Math.max(tip, d); if (before[v * 3 + 2] > -0.5) rootMove = Math.max(rootMove, d); }
  t5.rotateX(-0.6); f.root.updateMatrixWorld(true);
  check(tip > 0.02 && rootMove < 1e-5, `bending the last joint moves only the end (${(tip * 100).toFixed(1)} cm)`);
  console.log(f.physics);
  const L = f.physics.split("\n"), num = (l) => l.trim().split(/\s+/).slice(1).map(Number);
  const tail = num(L.find((l) => l.startsWith("tail"))), hip = rest(target).pos[rest(target).index.get("SKEL_Pelvis")];
  check(Math.abs(tail[0] - (T[0].x - hip.x)) < 1e-3 && Math.abs(tail[1] + T[0].z - hip.z) < 1e-3 && Math.abs(tail[2] - (T[0].y - hip.y)) < 1e-3, "the text file says where the tail starts");
  check(L.filter((l) => l.startsWith("part")).length === 3 && L.includes(`who ${kind === "male" ? "jason" : "lucia"}`), "   and has both ears and the hair");
  if (file === "blocky_furry.glb") writeFileSync(`test-assets/furry_${kind}.txt`, f.physics);
  check(plain.physics === "", "without them there is no text");
}
console.log(bad ? `${bad} FAILED` : "ALL PASSED");
process.exit(bad ? 1 : 0);
