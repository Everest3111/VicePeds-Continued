// Dynamics on any bone (src/added.js): node tools/test-added.mjs [chain.exe]. With the plugin's own code built as a program, the test
// motion is held against it.
import { spawnSync } from "node:child_process";
import * as THREE from "three";
import { AddedChain, addedText, cleanName, freeName, keepOff, layAdded, NORMAL, readSprings, SPARES, springParts, tagOf, VALUES } from "../src/added.js";
import { math } from "../src/vicephysics.js";
let bad = 0;
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) bad++; };
check(tagOf("SKEL_Pelvis") === "DB88" && tagOf("SKEL_Head") === "5226" && tagOf("SKEL_L_Thigh") === "FFC6" && tagOf("BM_L_Pelvis") === "1278" && tagOf("BM_L_ThighInner") === "0D94", "the game's numbers for its bones");
check(cleanName(" Skirt/=:\n front ") === "Skirt front" && freeName("A", ["A", "A 2"]) === "A 3" && cleanName("x".repeat(60)).length === 31 && new TextEncoder().encode(cleanName("é".repeat(40))).length <= 31, "names the plugin takes");

// A little skeleton: hips, spine, head, two thighs; a skirt ring with six strands of four, a scarf of twelve bones, one pendant.
function model(extra = 0) {
  const bones = [], parent = [], weight = [], add = (name, p, at, w) => { const b = new THREE.Bone(); b.name = name; b.position.set(...at); if (p >= 0) bones[p].add(b); bones.push(b); parent.push(p); weight.push(w); return bones.length - 1; };
  const hips = add("Hips", -1, [0, 1, 0], 10), spine = add("Spine", hips, [0, 0.2, 0], 10), head = add("Head", spine, [0, 0.4, 0], 10), thigh = add("ThighL", hips, [0.1, -0.05, 0], 10);
  const ring = add("Skirt", hips, [0, -0.02, 0], 0), skirt = [];
  for (let s = 0; s < 6 + extra; s++) { const a = (s / (6 + extra)) * 6.283; let p = add(`Skirt_${s}_0`, ring, [Math.cos(a) * 0.15, 0, Math.sin(a) * 0.15], 1); skirt.push(p); for (let j = 1; j < 4; j++) p = add(`Skirt_${s}_${j}`, p, [Math.cos(a) * 0.02, -0.1, Math.sin(a) * 0.02], 1); }
  let p = add("Scarf0", spine, [0, 0.1, -0.1], 1); const scarf = p; for (let j = 1; j < 12; j++) p = add(`Scarf${j}`, p, [0, -0.05, -0.01], 1);
  const end = add("Scarf_end", p, [0, -0.05, 0], 0), pendant = add("Pendant", thigh, [0.05, -0.1, 0.05], 1), empty = add("Empty", hips, [0, 0, 0.2], 0);
  bones[0].updateMatrixWorld(true);
  const depth = parent.map((_, i) => { let d = 0; for (let k = parent[i]; k >= 0; k = parent[k]) d++; return d; });
  return { src: { bones, parent, info: bones.map((b, i) => ({ name: b.name, depth: depth[i], weight: weight[i] })) }, hips, spine, head, thigh, ring, skirt, scarf, end, pendant, empty };
}
const placeOf = (m) => (i) => new THREE.Vector3().setFromMatrixPosition(m.src.bones[i].matrixWorld);
const lay = (m, added, { taken = [], pool = Infinity, around = [] } = {}) => {
  const report = [], body = new Set([m.hips, m.spine, m.head, m.thigh]); let n = 0;
  return { report, body, ...layAdded({ added, around, src: m.src, place: placeOf(m), report, stop: (i) => body.has(i) || taken.includes(i), free: () => (n < pool ? 100 + n++ : undefined),
    skin: [{ pos: new Float32Array(m.src.bones.flatMap((_, i) => { const p = placeOf(m)(i); return [p.x, p.y - 0.06, p.z]; })), holders: (v, put) => m.src.info[v].weight && put(v, 1) }],
    anchorOf: (i, self) => { for (let k = self ? i : m.src.parent[i]; k >= 0; k = m.src.parent[k]) if (body.has(k)) return { Hips: "SKEL_Pelvis", Spine: "SKEL_Spine2", Head: "SKEL_Head", ThighL: "SKEL_L_Thigh" }[m.src.bones[k].name]; } }) };
};
const part = (name, roots, values = NORMAL()) => ({ name, on: true, values, roots });
{
  const m = model(), got = lay(m, [part("Skirt", [m.ring]), part("Pendant", [m.pendant])]);
  check(got.chains.length === 7 && got.chains.filter((c) => c.group === 0).every((c) => c.n === 4 && c.anchor === "SKEL_Pelvis") && got.chains[6].anchor === "SKEL_L_Thigh" && got.chains[6].n === 1, "a ring of strands becomes one chain each, a pendant hangs on the thigh");
  check(new Set(got.chains.flatMap((c) => c.bones.map(([n]) => n))).size === 25 && !got.holds[m.ring] && !got.holds[m.hips], "every joint has a bone of its own, the body keeps its skin");
  check(m.skirt.every((b, k) => [0, 1, 2, 3].every((j) => got.holds[b + j].g === got.chains[k].bones[j][1])), "with enough bones every bone's skin goes over as it is");
  const text = addedText(got, () => new THREE.Vector3()), lines = text.trim().split("\n");
  check(lines.length === 9 && lines[0] === "group 35 35 20 0 45 Skirt" && lines.slice(2).every((l) => /^chain \d+ [0-9A-F]{4} \d( [0-9A-F]{4})+  (-?\d+\.\d{4} ){2}/.test(l)), "its lines for the plugin");
}
{
  const m = model(), got = lay(m, [part("Skirt", [m.ring]), part("Scarf", [m.scarf])]), scarf = got.chains[6], all = got.chains.reduce((a, c) => a + c.n, 0);
  check(all === 32 && scarf.n === 8 && got.holds[m.scarf].part, "a scarf of twelve bones gets eight joints and shares its skin out");
  check(scarf.tip.distanceTo(placeOf(m)(m.end)) < 1e-6, "an end bone without skin is the tip");
  const few = lay(model(), [part("Skirt", [m.ring]), part("Scarf", [m.scarf])], { pool: 14 });
  check(few.chains.length === 7 && few.chains.reduce((a, c) => a + c.n, 0) === 14 && few.chains.every((c) => c.n >= 1), "with fewer bones than joints every chain still moves");
  const big = model(); for (let j = 1; j <= 12; j++) big.src.bones[big.scarf + j].position.multiplyScalar(5);
  big.src.bones[0].updateMatrixWorld(true);
  const some = lay(big, [part("Skirt", [big.ring]), part("Tail", [big.scarf])], { pool: 26 });
  check(some.chains[6].n === 8 && some.chains.reduce((a, c) => a + c.n, 0) === 26, "a long tail keeps its joints, the short strands give theirs up");
  const none = lay(model(), [part("Skirt", [m.ring]), part("Scarf", [m.scarf])], { pool: 4 });
  check(none.chains.length === 4 && none.report.some((r) => r.level === "warn" && /3 smallest stay still/.test(r.text)), "with fewer bones than chains it says which stay still");
  const two = model(54), many = lay(two, [part("Skirt", [two.ring])]);
  check(many.chains.length === 48 && many.chains.reduce((a, c) => a + c.n, 0) <= SPARES, "sixty strands stay within the game's bones");
  check(lay(m, [part("Nothing", [m.empty])]).report[0].level === "warn" && lay(m, [part("Body", [m.hips])]).chains.length === 0 && lay(m, [{ ...part("Off", [m.ring]), on: false }]).chains.length === 0, "bones without skin, the body's own and a part switched off move nothing");
}
{
  const m = model(), node = (i) => m.src.bones[i], v0 = { extensions: { VRM: { secondaryAnimation: {
    boneGroups: [{ comment: "Skirt", stiffiness: 1, gravityPower: 0.5, gravityDir: { x: 0, y: -1, z: 0 }, dragForce: 0.4, hitRadius: 0.02, bones: m.skirt, colliderGroups: [0] }, { comment: "Scarf", stiffiness: 0.3, gravityPower: 0, dragForce: 0.7, bones: [m.scarf] }, { comment: "Body", bones: [m.hips] }],
    colliderGroups: [{ node: m.thigh, colliders: [{ offset: { x: 0, y: -0.1, z: 0.02 }, radius: 0.08 }] }] } } } };
  const v1 = { extensions: { VRMC_springBone: { colliders: [{ node: m.thigh, shape: { capsule: { offset: [0, 0, 0], tail: [0, -0.3, 0], radius: 0.08 } } }], colliderGroups: [{ colliders: [0] }],
    springs: m.skirt.map((b) => ({ name: "Skirt", joints: [0, 1, 2, 3].map((j) => ({ node: b + j, stiffness: 1, gravityPower: 0.5, gravityDir: [0, -1, 0], dragForce: 0.4 })), colliderGroups: [0] })) } } };
  for (const [name, json] of [["0", v0], ["1", v1]]) {
    m.src.springs = readSprings(json, node);
    const body = new Set([m.hips, m.spine, m.head, m.thigh]), got = springParts(m.src, body, () => false), [s] = got.added;
    check(got.added.length === (name === "0" ? 2 : 1) && s.name === "Skirt" && s.roots.length === 6 && s.values[1] === 60 && s.values[2] >= 60 && s.values[2] <= 95 && s.values[3] === 33 && s.values[0] > 10 && s.values[0] < 40, `VRM ${name}: its springs become parts (stiffness ${s.values[0]}, bounce ${s.values[1]}, gravity ${s.values[3]})`);
    const laid = lay(m, got.added, { around: got.around });
    check(got.around.length === 1 && laid.around.length === 1 && laid.around[0].anchor === "SKEL_L_Thigh" && Math.abs(laid.around[0].radius - 0.08) < 1e-6 && Math.abs(laid.around[0].a.z - (name === "0" ? -0.02 : 0)) < 1e-6, `VRM ${name}: and what they stay out of`);
  }
  m.src.springs = { springs: [{ name: "", roots: [m.src.bones[m.scarf]], stiffness: 1, gravity: 0, drag: 0.4 }], around: [] };
  m.src.info[m.scarf].name = "ear1_l";
  check(springParts(m.src, new Set([m.hips, m.spine, m.head, m.thigh]), () => false).added[0].name === "Ear left", "a spring without a name is called after its bone");
  m.src.springs = { springs: Array.from({ length: 24 }, (_, i) => ({ name: `S${i}`, roots: [m.src.bones[m.skirt[0] + i]], stiffness: 0.2 + i * 0.1, gravity: 0, drag: 0.4 })), around: [] };
  const all = springParts(m.src, new Set([m.hips, m.spine, m.head, m.thigh]), () => false);
  check(all.added.length === 16 && all.added.reduce((a, g) => a + g.roots.length, 0) === 24, "more springs than the menu takes are put together, none is lost");
  check(springParts({ ...m.src, springs: undefined }, new Set(), () => false).added.length === 0 && readSprings({}, node).springs.length === 0 && readSprings({ extensions: { VRM: { secondaryAnimation: { boneGroups: [null, { bones: [9999] }], colliderGroups: [null] } } } }, node).springs.length === 0, "files without springs, or with nonsense in them");
}
{ // the movement, against the plugin's own
  const { v3, q4, norm, mul, rot, conj, add, sub, len } = math, about = (x, y, z, a) => { const s = Math.sin(a / 2); return norm(q4(x * s, y * s, z * s, Math.cos(a / 2))); }, up = about(0.3, 0.8, 0.5, 1.9);
  const way = [[0, 0.1, 0], [0.02, 0.16, -0.15], [0.03, 0.18, -0.3], [0.03, 0.2, -0.45], [0.02, 0.22, -0.6]].map((a) => rot(conj(up), v3(...a))), ball = { a: v3(0.02, 0.05, -0.1), b: v3(0.02, 0.05, -0.5), radius: 0.12 };
  const shape = { joint: way.slice(0, 4).map((t, i) => ({ t, q: about(0.1 * i, 0.4, 0.3, 0.5 + i) })), tip: way[4] };
  shape.keepOff = keepOff(way.slice(1).map((p) => rot(up, p)), [ball]);
  const frames = []; let t = 0, speed = 0;
  for (let i = 0; i < 600; i++) {
    const dt = 0.012 + 0.009 * Math.abs(Math.sin(i * 1.7)); t += dt;
    speed += ((t < 1.5 ? 0 : t < 4 ? 1.5 : t < 7 ? 5.5 : 0) - speed) * Math.min(1, dt * 5);
    const w = speed > 3 ? 17 : 10, wide = Math.min(1, speed), q = norm(mul(about(0, 0, 1, 0.15 * wide * Math.sin(w * t)), up)), at = v3(0.02 * Math.sin(w * t), 0.01, 0.05 * wide * Math.sin(2 * w * t)), swing = (p) => add(p, v3(0, 0.25 * wide * Math.sin(w * t), 0));
    frames.push({ anchor: { q, t: at }, dt, turn: t > 3 && t < 3.6 ? dt * 5 : t > 5.5 && t < 5.7 ? -dt * 9 : 0, speed: v3(0, -speed, 0), body: [{ a: add(at, swing(ball.a)), b: add(at, swing(ball.b)) }] });
  }
  for (const [name, values] of [["as it comes", NORMAL()], ["a VRM's", [24, 60, 0, 33, 120]], ["stiff", [90, 0, 100, 0, 20]], ["floating", [5, 90, 0, -60, 90]]]) {
    const chain = new AddedChain(), mine = frames.map((f) => chain.step(shape, { ...f, values }));
    const whole = Math.max(...mine.map((o) => Math.max(...[1, 2, 3].map((i) => Math.abs(len(sub(o[i].t, o[i - 1].t)) - len(sub(way[i], way[i - 1]))))))), far = Math.max(...mine.map((o, i) => len(sub(o[3].t, add(frames[i].anchor.t, rot(frames[i].anchor.q, way[3]))))));
    check(whole < 1e-6 && far > 0.002 && far < 1, `${name}: it swings up to ${(far * 100).toFixed(0)} cm and keeps its length`);
    if (!process.argv[2]) continue;
    const Q = (q) => [q.x, q.y, q.z, q.w], V = (v) => [v.x, v.y, v.z];
    const input = [4, ...shape.joint.flatMap((j) => [...Q(j.q), ...V(j.t)]), ...V(shape.tip), 1, ...shape.keepOff.flat(), ...values, frames.length, ...frames.flatMap((f) => [...Q(f.anchor.q), ...V(f.anchor.t), f.dt, f.turn, ...V(f.speed), ...V(f.body[0].a), ...V(f.body[0].b)])];
    const r = spawnSync(process.argv[2], { input: input.map((x) => x.toFixed(9)).join(" "), encoding: "utf8", maxBuffer: 1 << 28 }), theirs = r.stdout.trim().split(/\r?\n/).map((l) => l.trim().split(" ").map(Number));
    const off = Math.max(...mine.map((o, n) => Math.max(...o.map((j, i) => Math.hypot(theirs[n][i * 7] - j.t.x, theirs[n][i * 7 + 1] - j.t.y, theirs[n][i * 7 + 2] - j.t.z)))));
    check(r.status === 0 && theirs.length === frames.length && off < 0.001, `${name}: at most ${(off * 1000).toFixed(3)} mm from the plugin's own`);
  }
  check(VALUES.length === 5, "five sliders");
}
console.log(bad ? `${bad} FAILED` : "ALL PASSED");
process.exit(bad ? 1 : 0);
