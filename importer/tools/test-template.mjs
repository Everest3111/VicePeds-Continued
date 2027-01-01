// Checks the template skeletons as somebody would use them: read the FBX, match its bones, fit. node tools/test-template.mjs
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { checkSource, describeSource, oneOfEach } from "../src/source.js";
import { autoMap, SLOTS } from "../src/bonemap.js";
import { findMoving, MOVING as ALL, HALVES } from "../src/moving.js";
const MOVING = ALL.filter((m) => m.kind !== "eye"); // the template has no eyes
import { fit, bakeMesh } from "../src/fit.js";
import { TestMotion } from "../src/motion.js";
import { TARGETS, rest } from "../src/skeleton.js";
globalThis.self = globalThis; globalThis.window = globalThis;
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) }; // the picture itself is not needed here
let bad = 0;
const check = (ok, what) => (ok ? console.log("PASS", what) : (bad++, console.log("FAIL", what)));
const load = (kind) => {
  const bytes = readFileSync(`template/Template_${kind}.fbx`);
  const root = new FBXLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), "");
  const shape = () => { root.updateMatrixWorld(true); const all = []; root.traverse((o) => o.isSkinnedMesh && all.push(bakeMesh(o, false).pos)); return all.flatMap((a) => Array.from(a)); };
  const was = shape(), twins = oneOfEach(root), now = shape();
  check(twins === (kind === "Male" ? 76 : 73) && now.length === was.length && now.every((x, i) => Math.abs(x - was[i]) < 1e-5), `${twins} doubled bones put together, the shape is the same`);
  return describeSource({ root, animations: [], fileName: `Template_${kind}.fbx`, name: "Template" });
};
const wp = (b) => b.getWorldPosition(new THREE.Vector3());
for (const [file, kind] of [["Male", "male"], ["Female", "female"]]) {
  const src = load(file), target = TARGETS[kind], map = autoMap(src.info, target), found = findMoving(src.info, map);
  console.log(`-- Template_${file}.fbx: ${src.bones.length} bones`);
  const none = SLOTS.filter((s) => !map.has(s.id)).map((s) => s.id);
  check(!none.length, `all ${SLOTS.length} bones are matched by name${none.length ? ", not: " + none.join(" ") : ""}`);
  check(new Set(map.values()).size === map.size, "no bone is used twice");
  const wrong = [...map].filter(([id, i]) => { const n = src.info[i].name, side = id[1] === "." ? id[0] : ""; return side && !n.endsWith(side); });
  check(!wrong.length, "left is left and right is right");
  check([...found.keys()].sort().join() === MOVING.map((m) => m.id).sort().join(), `parts that move: ${[...found].map(([k, i]) => `${k}=${src.info[i].name}`).join(", ")}`);
  const f = fit(src, map, target, { moving: found }), R = rest(target), spare = new Set(MOVING.flatMap((m) => m.bones).concat(HALVES));
  const off = SLOTS.map((s) => [s.game, wp(f.bones.get(s.game)).distanceTo(R.pos[R.index.get(s.game)])]).sort((a, b) => b[1] - a[1]);
  check(off[0][1] < 0.004, `the fitted joints lie on the game's: at most ${(off[0][1] * 1000).toFixed(1)} mm off (${off[0][0]})`);
  const spine = ["SKEL_Spine1", "SKEL_Spine3", "SKEL_Spine5"].map((n) => wp(f.bones.get(n)).distanceTo(R.pos[R.index.get(n)]));
  check(Math.max(...spine) < 0.03, `spine at most ${(Math.max(...spine) * 1000).toFixed(1)} mm off`);
  check(f.parts.size === MOVING.length, `${f.parts.size} parts laid`);
  const long = f.parts.get("tail").whole; check(kind === "male" ? long > 1.7 && long < 2.4 : long > 0.35 && long < 0.55, `the tail is ${(long * 100).toFixed(0)} cm long`);
  check(kind === "male" || [...found].length === 7 && src.info.filter((b) => /^Tail/.test(b.name)).length === 3, "   and any number of bones will do");
  let sum = 0, low = Infinity, high = -Infinity;
  for (const m of f.meshes) {
    const W = m.geometry.attributes.skinWeight, { pos } = bakeMesh(m, false);
    for (let v = 0; v < W.count; v++) { sum = Math.max(sum, Math.abs(1 - W.getX(v) - W.getY(v) - W.getZ(v) - W.getW(v))); low = Math.min(low, pos[v * 3 + 1]); high = Math.max(high, pos[v * 3 + 1]); }
  }
  check(sum < 1e-4, "whole weights"); check(Math.abs(low - target.feetY) < 0.005, "the soles stand on the ground");
  { // the test motion: the tail bends along its length, nothing tears, and everything goes back
    const all = [...f.bones.values()], was = all.map((b) => [wp(b), b.quaternion.clone()]), T = MOVING[0].bones.flatMap((n, i) => [n, HALVES[i]]).map((n) => f.bones.get(n)), piece = () => T.slice(1).map((b, i) => wp(b).distanceTo(wp(T[i])));
    const long = piece(), root = wp(T[0]), tip = wp(T[10]), m = new TestMotion(f); let away = 0, torn = 0, hold = 0;
    for (let i = 0; i < 100; i++) {
      m.update(0.1); piece().forEach((d, k) => (torn = Math.max(torn, Math.abs(d - long[k])))); away = Math.max(away, wp(T[10]).distanceTo(tip)); hold = Math.max(hold, wp(T[0]).distanceTo(root));
    }
    check(away > (kind === "male" ? 0.07 : 0.02) && torn < 1e-4 && hold < 1e-4, `test motion: the tail's tip swings ${(away * 100).toFixed(0)} cm, its pieces keep their length (${(torn * 1000).toFixed(3)} mm), its root stays`);
    m.rest(); check(all.every((b, i) => wp(b).distanceTo(was[i][0]) < 1e-5 && Math.abs(b.quaternion.dot(was[i][1])) > 1 - 1e-6), "   and all of it goes back");
  }
  for (const how of ["stand", "walk", "run"]) { // on the spot: feet neither in the ground nor floating, knees never backwards
    const m = new TestMotion(f, how), y0 = Math.min(wp(f.bones.get("SKEL_L_Toe0")).y, wp(f.bones.get("SKEL_R_Toe0")).y), foot = ["L", "R"].map((s) => f.bones.get(`SKEL_${s}_Toe0`)); const hips = f.bones.get("SKEL_Pelvis"); let deep = 0, high = 0, step = 0, back = 0, top = -9, bottom = 9, fore = 0, arm = 0;
    for (let i = 0; i < 120; i++) {
      m.update(1 / 30); const h = wp(hips).y; top = Math.max(top, h); bottom = Math.min(bottom, h); { const d = (n) => wp(f.bones.get(`SKEL_L_${n}`)).z; if (how !== "stand") arm += (d("Hand") - d("UpperArm")) * (d("Foot") - d("Thigh")) < 0 ? 0 : 1; if (i === 0) arm = 0; } const y = Math.min(...foot.map((b) => wp(b).y)) - y0; deep = Math.min(deep, y); high = Math.max(high, y); step = Math.max(step, Math.abs(wp(foot[0]).z - wp(foot[1]).z));
      for (const s of ["L", "R"]) { const [a, b, c] = ["Thigh", "Calf", "Foot"].map((n) => wp(f.bones.get(`SKEL_${s}_${n}`))), u = b.clone().sub(a).normalize(), v = c.clone().sub(b).normalize(); back = Math.max(back, u.z * v.y - u.y * v.z); }
    }
    const tilt = Math.atan2(wp(f.bones.get("SKEL_Neck0")).z - wp(hips).z + 0.025, wp(f.bones.get("SKEL_Neck0")).y - wp(hips).y) * 57.3;
    m.rest(); check((how === "run" ? tilt > 12 && tilt < 24 : tilt > -3 && tilt < 9) && deep > -0.035 && high < (how === "run" ? 0.16 : 0.09) && (how === "stand" ? step < 0.02 : step > 0.3) && back < 0.12 && top - bottom < 0.05 && arm < 45, `${how}: leans ${tilt.toFixed(0)} degrees forward, hips go up and down ${((top - bottom) * 100).toFixed(1)} cm, feet ${(deep * 100).toFixed(1)} to ${(high * 100).toFixed(1)} cm over the ground, steps of ${(step * 100).toFixed(0)} cm, arm and leg of one side together in ${arm} of 120, knee at most ${back.toFixed(2)} over straight`);
  }
  { // the tail's joints (and the bars drawn on them) lie in the middle of its skin, at rest and while it swings
    const part = f.parts.get("tail"), J = part.def.bones.map((n) => f.bones.get(n)), last = J[J.length - 1], tip = part.tip.clone().applyMatrix4(last.matrixWorld.clone().invert());
    const mesh = f.meshes.reduce((a, b) => { const far = (m) => { const { pos } = bakeMesh(m, false); let z = 9; for (let i = 2; i < pos.length; i += 3) z = Math.min(z, pos[i]); return z; }; return far(a) < far(b) ? a : b; });
    const mids = () => [...J.slice(1).map(wp), tip.clone().applyMatrix4(last.matrixWorld)], was = bakeMesh(mesh, false).pos, m = new TestMotion(f), P = mids(), root = wp(J[0]);
    const near = P.map((p, k) => { const o = [], d = p.clone().sub(k ? P[k - 1] : root).normalize(); for (let i = 0; i < was.length; i += 3) { const q = new THREE.Vector3(was[i], was[i + 1], was[i + 2]).sub(p); if (Math.abs(q.dot(d)) < 0.03 && q.length() < 0.25) o.push(i); } return o; });
    const off = () => { const { pos } = bakeMesh(mesh, false); return mids().map((p, k) => (near[k].length < 8 ? null : p.distanceTo(near[k].reduce((a, i) => a.add(new THREE.Vector3(pos[i], pos[i + 1], pos[i + 2])), new THREE.Vector3()).divideScalar(near[k].length)))); };
    const cm = (l) => l.map((x) => (x === null ? "-" : (x * 100).toFixed(1))).join(" "), still = off(); let most = still;
    for (let i = 0; i < 30; i++) { m.update(0.3); const o = off(); if (Math.max(...o) > Math.max(...most)) most = o; }
    m.rest(); check(Math.max(...most) < 0.05, `the tail's joints lie in the middle of its skin, cm off: at rest ${cm(still)}, at most ${cm(most)}`);
  }
  { // the tail has weight: after the hips turn, the tip follows later than the root, swings past, and nothing runs away
    const T = f.parts.get("tail").def.bones.map((n) => f.bones.get(n)), hips = f.bones.get("SKEL_Pelvis"), m = new TestMotion(f, "sway"), side = (b) => { const v = hips.worldToLocal(wp(b)); return v; };
    let far = 0, lateral = [], late = [];
    for (let i = 0; i < 900; i++) { m.overlay(1 / 60); const p = wp(T.at(-1)); far = Math.max(far, p.distanceTo(wp(hips))); if (i > 300) { lateral.push(wp(T[2]).x); late.push(p.x); } }
    const best = (() => { let k = 0, top = -Infinity; for (let d = 0; d < 60; d++) { let c = 0; for (let i = 60; i < lateral.length; i++) c += lateral[i - d] * late[i]; if (c > top) (top = c), (k = d); } return k; })();
    check(Number.isFinite(far) && far < 3 && (kind === "female" || best >= 4), `the tail has weight: its tip follows ${(best / 60).toFixed(2)} s after its root`); m.rest();
  }
  { // over a game animation only the tail, ears and hair move, and they stay on the body
    const arm = f.bones.get("SKEL_L_UpperArm"), T = f.parts.get("tail").def.bones.map((n) => f.bones.get(n)), q = arm.quaternion.clone(), hips = f.bones.get("SKEL_Pelvis"), m = new TestMotion(f, "sway"), root = hips.worldToLocal(wp(T[0])), tip = wp(T[T.length - 1]); let swung = 0;
    hips.rotateY(0.4);
    for (let i = 0; i < 20; i++) { m.overlay(0.1); swung = Math.max(swung, wp(T[T.length - 1]).distanceTo(tip)); }
    f.root.updateMatrixWorld(true); check(hips.worldToLocal(wp(T[0])).distanceTo(root) < 1e-4 && swung > 0.02 && arm.quaternion.angleTo(q) < 0.005, "over a game animation only the tail, ears and hair sway, and the tail stays on the hips"); hips.rotateY(-0.4); m.rest();
  }
  const loud = f.report.filter((r) => r.level === "warn" || r.level === "error");
  check(!loud.length, `no warnings${loud.length ? ": " + loud.map((r) => r.text).join(" | ") : ""}`);
  console.log(f.report.map((r) => `     ${r.level}: ${r.text}`).join("\n"));
}
{ // the doll forgotten beside a model of one's own
  const src = load("Male"), said = () => checkSource({ ...src, format: "FBX", size: 1, missing: [], animations: [] }, TARGETS.male).some((r) => /DELETE_ME/.test(r.text));
  check(!said(), "the template alone: no word about its doll");
  src.meshes[0].name = "My_Body"; if (src.meshes[0].parent) src.meshes[0].parent.name = "x";
  check(said(), "the doll left beside a model: a warning");
}
console.log(bad ? `${bad} FAILED` : "ALL PASSED");
process.exit(bad ? 1 : 0);
