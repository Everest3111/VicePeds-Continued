// Checks eyes and blinking for ViceDynamics: node tools/test-eyes.mjs
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { describeSource } from "../src/source.js";
import { autoMap } from "../src/bonemap.js";
import { findMoving } from "../src/moving.js";
import { blinkShapes, LIDS, NO_BLINK } from "../src/eyes.js";
import { fit } from "../src/fit.js";
import { TestMotion } from "../src/motion.js";
import { TARGETS } from "../src/skeleton.js";
globalThis.self = globalThis;
let bad = 0;
const check = (ok, what) => (ok ? console.log("PASS", what) : (bad++, console.log("FAIL", what)));
const load = async (name) => {
  const bytes = readFileSync(`test-assets/${name}`), gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), "");
  return describeSource({ root: gltf.scene, animations: [], fileName: name, name: "furry" });
};
const names = (list) => ({ meshes: [{ morphTargetDictionary: Object.fromEntries(list.map((n, i) => [n, i])) }] });
for (const [list, want] of [[["EyeClosedRight", "EyeClosedLeft", "Eyes Blink"], "EyeClosedLeft,EyeClosedRight"], [["mouthOpen", "eyeBlinkLeft", "eyeBlinkRight"], "eyeBlinkLeft,eyeBlinkRight"], [["vrc.blink"], "vrc.blink"], [["Face.Fcl_ALL_Neutral", "Face.Fcl_EYE_Close"], "Face.Fcl_EYE_Close"], [["Smile", "MouthClosed"], ""]])
  check(blinkShapes(names(list)).join() === want, `the shape that shuts the eyes among ${list.join(", ")}: ${want || "none"}`);
const bone = (name, parent, weight = 1, depth = 1) => ({ name, parent, weight, depth, children: [] });
for (const [l, r] of [["Left_eye", "Right_eye"], ["LeftEye", "RightEye"], ["eye.L", "eye.R"], ["J_Adj_L_FaceEye", "J_Adj_R_FaceEye"]]) {
  const f = findMoving([bone("Hips", -1, 1, 0), bone("Head", 0), bone(l, 1, 1, 2), bone(r, 1, 1, 2), bone("EyebrowLeft", 1, 1, 2)], new Map([["hips", 0], ["head", 1]]));
  check(f.get("L.eye") === 2 && f.get("R.eye") === 3 && f.size === 2, `eye bones by name: ${l}, ${r}`);
}
for (const kind of ["male", "female"]) {
  const src = await load("blocky_furry.glb"), target = TARGETS[kind], map = autoMap(src.info, target), found = findMoving(src.info, map), ears = [found.get("L.ear"), found.get("R.ear")];
  console.log(`-- ${kind}`);
  // The test model has no eyes: its ears stand in for the eyeballs, and points of its head for the lids.
  const moving = new Map([["tail", found.get("tail")], ["L.eye", ears[0]], ["R.eye", ears[1]]]), mesh = src.meshes.find((m) => m.isSkinnedMesh && [...Array(m.geometry.attributes.position.count).keys()].some((v) => holds(m, v, map.get("head")) > 0.99));
  function holds(m, v, b) { let s = 0; for (let c = 0; c < 4; c++) if (m.skeleton.bones[m.geometry.attributes.skinIndex.getComponent(v, c)] === src.bones[b]) s += m.geometry.attributes.skinWeight.getComponent(v, c); return s; }
  const g = mesh.geometry, n = g.attributes.position.count, on = [...Array(n).keys()].filter((v) => holds(mesh, v, map.get("head")) > 0.99), down = on.filter((_, i) => i % 3 === 0), up = on.filter((_, i) => i % 3 === 1);
  const shape = (f) => { // the test model is in centimetres
    const a = new Float32Array(n * 3); f((v, y, x = 0) => ((a[v * 3 + 1] = y * 100), (a[v * 3] = x * 100))); return new THREE.BufferAttribute(a, 3); };
  const put = (list) => { g.morphTargetsRelative = true; g.morphAttributes.position = list.map(([, a]) => a); mesh.morphTargetDictionary = Object.fromEntries(list.map(([k], i) => [k, i])); };
  const shut = shape((s) => (down.forEach((v, i) => s(v, i % 2 ? -0.03 : -0.015)), up.forEach((v) => s(v, 0.01))));
  put([["Blink", shut]]);
  const f = fit(src, map, target, { moving }), eyes = new Map(f.eyes.map((e) => [e.role, e]));
  check([...eyes.keys()].sort().join() === "down,left,right,up", `bones: ${[...eyes.keys()].join(", ")}`);
  check(f.physics.split("\n").filter((l) => /^eye (left EC39|right 77AA)  /.test(l)).length === 2 && f.physics.split("\n").filter((l) => /^lids (down F3C2|up EA62)  /.test(l)).length === 2, "the text for ViceDynamics has them");
  const out = f.meshes[src.meshes.indexOf(mesh)], { skinIndex: I, skinWeight: W } = out.geometry.attributes, name = out.skeleton.bones.map((b) => b.name);
  const share = (v, b) => { let s = 0; for (let c = 0; c < 4; c++) if (name[I.getComponent(v, c)] === b) s += W.getComponent(v, c); return s; };
  const size = f.height ? eyes.get("down").ways[0].length() * 0.6 : 0, slides = (v, role) => share(v, LIDS[role][0]) * eyes.get(role).ways[0].length();
  check(down.every((v, i) => Math.abs(slides(v, "down") - (i % 2 ? size : size / 2)) < 1e-4) && eyes.get("down").ways[0].y < 0, `every point goes as far as in the shape (${(size * 1000).toFixed(0)} mm at most)`);
  check(on.every((v) => { let s = 0; for (let c = 0; c < 4; c++) s += W.getComponent(v, c); return Math.abs(s - 1) < 1e-5; }), "whole weights");
  const others = on.filter((v) => !down.includes(v) && !up.includes(v));
  check(others.every((v) => share(v, "SKEL_Head") > 0.99), "the rest of the head stays on the head");
  // In the test motion: shut at 0.1 s, open a second later, and back at rest when it stops.
  const lid = f.bones.get(LIDS.down[0]), at = () => lid.getWorldPosition(new THREE.Vector3()), was = at(), t = new TestMotion(f, "stand");
  t.eyeTime = 0.09; t.swing(0.01); const low = at(); t.eyeTime = 1; t.swing(0.01); const open = at(); t.rest(); f.root.updateMatrixWorld(true);
  check(Math.abs(was.y - low.y - eyes.get("down").ways[0].length()) < 1e-3 && open.distanceTo(was) < 1e-3 && at().distanceTo(was) < 1e-6, "the test motion blinks");
  check(fit(src, map, target, { moving, blink: NO_BLINK }).eyes.every((e) => e.role === "left" || e.role === "right"), "no blinking: only the eyeballs");
  const still = fit(src, map, target, { moving: new Map(), blink: NO_BLINK });
  check(!still.eyes && still.physics === "" && still.meshes.every((m) => { const { skinIndex: a, skinWeight: b } = m.geometry.attributes, spare = new Set([...m.skeleton.bones.keys()].filter((i) => /^(FB_Teeth|Tuck_|BM_Stomach_WeaponTuck|PH_DuffleDrop|HH_R_WaistFront)/.test(m.skeleton.bones[i].name))); for (let k = 0; k < a.count * 4; k++) if (b.array[k] > 0 && spare.has(a.array[k])) return false; return true; }), "without ViceDynamics: nothing hangs on a spare bone, and there is no text");
  put([["Blink", shape((s) => on.forEach((v) => s(v, -0.4)))]]);
  const wild = fit(src, map, target, { moving: new Map() });
  check(!wild.eyes && wild.report.some((r) => r.level === "warn" && /Blinking/.test(r.text)), "a shape that moves the whole head is refused, and says so");
}
console.log(bad ? `${bad} FAILED` : "ALL PASSED");
process.exit(bad ? 1 : 0);
