// Talking and expressions (src/faces.js): node tools/test-faces.mjs
import * as THREE from "three";
import { faceShapes, faceText, findJaw, hingeOf, layFace, NO_FACE, readExpressions, slideFit } from "../src/faces.js";
let bad = 0;
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) bad++; };
const V = (x, y, z) => new THREE.Vector3(x, y, z), with_ = (names, more = {}) => ({ meshes: [{ morphTargetDictionary: Object.fromEntries(names.map((n, i) => [n, i])) }], ...more });
{
  const meshes = [{ extras: { targetNames: ["m_a", "m_joy1", "m_joy2"] }, primitives: [{}] }];
  const v0 = readExpressions({ meshes, extensions: { VRM: { blendShapeMaster: { blendShapeGroups: [{ presetName: "a", binds: [{ mesh: 0, index: 0, weight: 100 }] }, { presetName: "joy", binds: [{ mesh: 0, index: 1, weight: 100 }, { mesh: 0, index: 2, weight: 50 }] }, { presetName: "angry", binds: [] }, null] } } } });
  const v1 = readExpressions({ meshes, nodes: [{ mesh: 0 }], extensions: { VRMC_vrm: { expressions: { preset: { aa: { morphTargetBinds: [{ node: 0, index: 0, weight: 1 }] }, happy: { morphTargetBinds: [{ node: 0, index: 1, weight: 1 }, { node: 9, index: 1, weight: 1 }] } } } } } });
  check(v0.talk[0].name === "m_a" && v0.happy.length === 2 && v0.happy[1].weight === 0.5 && !v0.angry && v1.talk[0].name === "m_a" && v1.happy.length === 1, "what a VRM 0 and a VRM 1 say their expressions are");
  const src = with_(["m_a", "m_joy1", "m_joy2", "Sad"], { expressions: v0 });
  check(faceShapes(src, "happy").length === 2 && faceShapes(src, "sad")[0].name === "Sad" && !faceShapes(src, "angry").length && !faceShapes(src, "happy", NO_FACE).length && faceShapes(src, "happy", "Sad")[0].name === "Sad", "the VRM's first, then by name; the user's choice before both");
  const ar = with_(["browDownLeft", "browDownRight", "mouthSmileLeft", "mouthSmileRight", "cheekSquintLeft", "cheekSquintRight", "jawOpen", "mouthFrownLeft", "mouthFrownRight"]);
  check(faceShapes(ar, "talk")[0].name === "jawOpen" && faceShapes(ar, "happy").length === 4 && faceShapes(ar, "angry").length === 4 && !faceShapes(ar, "surprised").length, "face tracking shapes are put together");
  check(faceShapes(with_(["breasts", "blink", "v_sil"]), "talk").length === 0, "nothing where there is nothing");
}
{ // a jaw that turns by 15 degrees about a hinge, its tip fully, less towards the cheeks; an upper lip that goes up a little
  const hinge = V(0, 1.6, 0.02), head = V(0, 1.62, 0), points = [];
  for (let x = -3; x <= 3; x++) for (let z = 1; z <= 12; z++) {
    const p = V(x * 0.01, 1.57 - z * 0.002, 0.03 + z * 0.01), w = Math.min(1, z / 8), turned = p.clone().sub(hinge).applyAxisAngle(V(1, 0, 0), 0.262 * w).add(hinge);
    points.push({ p, d: turned.sub(p), w });
    points.push({ p: p.clone().setY(1.6), d: V(0, 0.003, 0), w: 0 });
  }
  const h = hingeOf(points, head), off = Math.max(...points.map((q) => Math.abs(h.share(q) - q.w)));
  check(h && Math.abs(h.turn - 0.262) < 0.05 && off < 0.2 && points.filter((q) => !q.w).every((q) => h.share(q) === 0), `the jaw: ${(h.turn * 57.3).toFixed(0)} degrees, shares at most ${off.toFixed(2)} off`);
  const drop = points.map(({ p, w }) => ({ p, d: V(0, -0.02 * w, 0) })), g = hingeOf(drop, head);
  check(g && g.at.z < 0.06 && g.share(drop[drop.length - 2]) > 0.5, "a lip that only drops still gets a hinge by the ear");
  check(!hingeOf(points.map(({ p }) => ({ p, d: V(0, 0.01, 0) })), head) && !hingeOf([], head), "a shape that opens nothing isn't taken for a mouth");
}
{ // two corners, two brows: what the bones make of it
  const spots = [V(0.03, 0, 0), V(-0.03, 0, 0), V(0.03, 0.08, 0), V(-0.03, 0.08, 0)], F = [], ways = [[0.004, 0.012, 0, 0, 0, 0], [-0.004, 0.012, 0, 0, 0, 0], [0, 0, 0, -0.004, -0.01, 0], [0, 0, 0, 0.004, -0.01, 0]];
  for (let i = 0; i < 2400; i++) { const s = i % 4, w = ((i * 37) % 100) / 100; F.push(ways[s].map((x) => x * w)); }
  const t = Date.now(), fit = slideFit(F, 10), miss = Math.max(...fit.miss), sum = Math.max(...fit.W.map((w) => w.reduce((a, b) => a + b, 0)));
  check(fit.T.length >= 4 && miss < 2e-4 && sum <= 0.951 && fit.W.every((w) => w.every((x) => x >= 0) && w.filter((x) => x > 0).length <= 3), `four kinds of points: at most ${(miss * 1000).toFixed(2)} mm off, ${fit.T.length} bones, ${Date.now() - t} ms`);
  const tight = slideFit(F, 10, F.map((_, v) => (v % 5 ? [3, 1] : [1, 0.3])));
  check(tight.W.every((w, v) => w.filter((x) => x > 0).length <= (v % 5 ? 3 : 1) && w.reduce((a, b) => a + b, 0) <= (v % 5 ? 1 : 0.3) + 1e-6) && Math.max(...tight.miss) < 1e-3, "points with little room keep to it");
  check(spots.length === 4 && slideFit([new Float64Array(6)], 10).T.length === 0, "points that stay need no bone");
}
{
  const mesh = { morphTargetDictionary: { happy: 0, aa: 1 } }, pos = new Float32Array([0.03, 1.6, 0.1, -0.03, 1.6, 0.1, 0, 1.55, 0.12, 0, 1.56, 0.11, 0, 1.55, 0.1]), moved = new Map([[0, [V(0.002, 0.01, 0)]], [1, [V(-0.002, 0.01, 0)]], [2, [undefined, V(0, -0.02, -0.004)]], [3, [undefined, V(0, -0.018, -0.004)]], [4, [undefined, V(0, -0.016, -0.004)]]]), report = [];
  const order = (names) => ({ pos, moved: new Map([...moved].map(([v, d]) => [v, names.map((n) => d[mesh.morphTargetDictionary[n]])])) });
  const lay = (more) => layFace({ src: { meshes: [mesh] }, moods: true, jawAt: null, head: V(0, 1.6, 0), spot: V(0, 1.65, 0.08), height: 1.8, report, seen: () => null, jawHolds: () => 0, baked: (m, names) => order(names), ...more });
  const f = lay({}), text = faceText(f, () => V(0, 1.6, 0));
  check(f.jaw && f.shares.get(mesh).get(2).FB_Jaw > 0.7 && !f.shares.get(mesh).get(0).FB_Jaw && f.bones.length >= 2, "a mouth that talks and corners that smile");
  check(text.trim().split("\n").every((l) => /^face happy [0-9A-F]{4}  0\.00000 -0\.08000 0\.05000  (-?\d\.\d{5} ?){3}$/.test(l)), "its lines for the plugin");
  const s = lay({ seen: (m, v) => (v === 0 ? { down: 0.6 } : null), lids: { down: V(0, 0.01, 0) } });
  check(Math.abs(s.shut.get("happy") - 1) < 1e-6 && /^shut happy 1\.000$/m.test(faceText(s, () => V(0, 1.6, 0))) && !f.shut.size, "an expression that shuts the eyes shuts the lids");
  check(lay({ moods: false }).bones.length === 0 && lay({ moods: false }).jaw && lay({ jawAt: V(0, 1.58, 0.02) }).turn === 0, "without the plugin it only talks; a jaw bone of its own is used as it is");
  check(findJaw([{ name: "Head", parent: -1 }, { name: "Jaw", parent: 0 }, { name: "jaw_end", parent: 1 }], 0, () => 50) === 1 && findJaw([{ name: "Head", parent: -1 }, { name: "Hair", parent: 0 }], 0, () => 50) === -1, "finds a jaw bone");
}
console.log(bad ? `${bad} FAILED` : "ALL PASSED");
process.exit(bad ? 1 : 0);
