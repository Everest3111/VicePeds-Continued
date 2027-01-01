// Added parts: dynamics on any bone of the model, for what the tail, ears and hair in moving.js don't cover: a skirt, a second
// tail, a scarf. Each is a chain that ViceDynamics swings (its chain.h), on spare bones of the game's body. A VRM's own spring
// bones become added parts by themselves.
// An added part: { name, on, values: [stiffness, bounce, follow, gravity, bend], roots: [source bone index] }: one set of sliders for
// one chain or many. AROUND: what they stay out of: { bone, a, b, radius }, against that bone, in the model's own units.
import * as THREE from "three";
import { math } from "./vicephysics.js";

export const VALUES = [
  ["Stiffness", 1, 90, 1, 35, "%", "How strongly it is pulled back to its shape. Low: soft and slow."],
  ["Bounce", 0, 95, 5, 35, "%", "How much it keeps swinging. 0: none."],
  ["Follow the Body", 0, 100, 5, 20, "%", "How much it goes along with the body. 0: it is left behind, 100: only the body's own movements swing it."],
  ["Gravity", -100, 100, 5, 0, "%", "How much it hangs down. Below 0: it rises."],
  ["Maximum Bend", 5, 120, 5, 45, "°", "How far each joint may bend."],
].map(([label, low, high, step, normal, unit, what]) => ({ label, low, high, step, normal, unit, what }));
export const NORMAL = () => VALUES.map((v) => v.normal);
export const MOST_GROUPS = 16, MOST_JOINTS = 8, MOST_CHAINS = 48, MOST_AROUND = 16;
// Bones both bodies have, that nothing hangs on and no animation needs.
const SPARE = ["BM_L_Pelvis", "BM_L_ThighInner", "BM_L_Spine4", "BM_R_ThighInner", "BM_L_Spine3Pinch", "BM_L_AnkleCounter", "BM_R_AnkleCounter", "BM_L_BicepDefinition", "BM_L_Trap", "BM_R_BicepDefinition",
  "BM_L_Pectoralis", "BM_L_Metatarsals", "BM_R_Metatarsals", "BM_L_Sole", "BM_L_Brachioradialis", "BM_R_Brachioradialis", "BM_R_DeltoidFront", "BM_R_Sole", "BM_L_DeltoidBack", "BM_RearSpine2", "BM_L_Spine1",
  "MH_L_Hip", "BM_L_Mastoid0", "BM_Neck1", "MH_R_JawFlexIn", "BM_pelvisFront", "BM_L_Quadriceps", "BM_R_Quadriceps", "BM_L_PectoralisLo", "BM_R_Spine4", "MH_L_Knee", "MH_R_Knee", "BM_R_Spine3Pinch",
  "BM_R_DeltoidBack", "BM_R_Bicep", "BM_L_DeltoidDefinition", "BM_L_DeltoidFront", "BM_L_ToeCrease", "BM_R_ToeCrease", "BM_L_Toe", "BM_R_Toe", "MH_R_JawFlexOut", "BM_L_Mastoid1", "MH_L_Latissimus",
  "MH_R_Hip", "BM_R_Spine1", "MH_L_OuterElbow", "MH_R_OuterElbow"];
export const SPARES = SPARE.length;

// The number the game knows a bone by, from its name.
export function tagOf(name) {
  let h = 0;
  for (const c of name.toUpperCase()) {
    h = ((h << 4) >>> 0) + c.charCodeAt(0);
    const g = h & 0xf0000000;
    if (g) h ^= g >>> 24;
    h = (h & ~g) >>> 0;
  }
  return ((h % 0xfe8f) + 0x170).toString(16).toUpperCase().padStart(4, "0");
}
// As the plugin takes it: one line of the file, and a row in the game's menu.
export const cleanName = (name) => {
  let s = "";
  const size = (t) => new TextEncoder().encode(t).length;
  for (const c of String(name || "").replace(/[\x00-\x1f\x7f/=:]/g, " ").replace(/\s+/g, " ").trim()) if (size(s + c) <= 31) s += c;
    else break;
  return s.trim();
};
export function freeName(wanted, taken) {
  const base = cleanName(wanted) || "Part";
  for (let n = 1; ; n++) {
    const name = n === 1 ? base : `${cleanName(base.slice(0, 27))} ${n}`;
    if (!taken.includes(name)) return name;
  }
}

// ---- a VRM's spring bones ----

// What the file says, with the model's own objects in place of node numbers. JSON: the glTF's; NODE(i): the object of a node.
export function readSprings(json, node) {
  const ext = json?.extensions || {}, one = ext.VRMC_springBone, zero = ext.VRM?.secondaryAnimation, num = (x, or) => (Number.isFinite(x) ? x : or), vec = (a) => [num(a?.[0], 0), num(a?.[1], 0), num(a?.[2], 0)];
  const springs = [], around = [];
  if (one) {
    for (const c of one.colliders || []) {
      const s = c?.shape?.capsule || c?.shape?.sphere, at = s && node(c.node);
      around.push(at && num(s.radius, 0) > 0 ? { node: at, a: vec(s.offset), b: vec(c.shape.capsule ? s.tail : s.offset), radius: s.radius } : null);
    }
    for (const s of one.springs || []) {
      const joints = (s?.joints || []).map((j) => ({ ...j, node: node(j?.node) })).filter((j) => j.node), moving = joints.slice(0, -1);
      if (!moving.length) continue;
      const mean = (k, or) => moving.reduce((a, j) => a + num(j[k], or), 0) / moving.length;
      springs.push({ name: s.name || "", roots: [joints[0].node], path: joints.map((j) => j.node), stiffness: mean("stiffness", 1), gravity: mean("gravityPower", 0) * -num(moving[0].gravityDir?.[1], -1), drag: mean("dragForce", 0.5) });
    }
  } else if (zero) {
    // Version 0 writes places with z the other way round.
    for (const g of zero.colliderGroups || []) for (const c of g?.colliders || []) {
      const at = node(g.node), o = c?.offset || {}, p = [num(o.x, 0), num(o.y, 0), -num(o.z, 0)];
      around.push(at && num(c.radius, 0) > 0 ? { node: at, a: p, b: p, radius: c.radius } : null);
    }
    for (const g of zero.boneGroups || []) {
      const roots = (g?.bones || []).map(node).filter(Boolean);
      if (roots.length) springs.push({ name: g.comment || "", roots, stiffness: num(g.stiffiness, 1), gravity: num(g.gravityPower, 0) * -num(g.gravityDir?.y, -1), drag: num(g.dragForce, 0.4) });
    }
  }
  return { springs, around: around.filter(Boolean) };
}
// Theirs turned into ours. A VRM pulls a bone towards its rest by stiffness metres a second and down by gravity; ours is the share
// of the way back in a sixtieth of a second, for a piece as long as these are on average.
// Its numbers are made for somebody who hardly moves about: a run would throw every piece flat. So it goes along with the body as far
// as it takes for a run (5.5 m/s) to lift a piece by no more than about 35 degrees. Something long, such as a tail, hangs free: it may stream.
function valuesOf(spring, long, whole) {
  const stiff = Math.max(0, spring.stiffness), down = spring.gravity, all = stiff + Math.abs(down), within = (x, v) => Math.round(Math.max(v.low, Math.min(v.high, x)));
  const pull = within((all / 60 / Math.max(0.01, long)) * 100, VALUES[0]), left = whole > 0.8 ? 1 : (0.7 * long * pull) / (100 - pull) / (5.5 / 60);
  return [pull, within((1 - spring.drag) * 100, VALUES[1]), within(Math.ceil((1 - Math.min(1, left)) * 20) * 5, VALUES[2]), within(all > 1e-6 ? (down / all) * 100 : 0, VALUES[3]), VALUES[4].normal];
}
// SRC: what describeSource() gave, with the springs found in its file. TAKEN(i): a bone that has its own place already (tail, ears).
// BODY: the mapped bones. Springs that move alike share their sliders; there are at most 16 sets of them.
// A spring without a name is called after its bone: "ear1_l" and "ear1_r" make "Ear", "tail1" makes "Tail".
function calledAfter(names) {
  const sides = new Set(names.map((n) => (n.match(/[._ -]([lr]|left|right)$/i) || [])[1]?.toLowerCase())), side = /[._ -]([lr]|left|right)$/i;
  const both = sides.size > 1, part = names[0].match(side), left = part && !both ? (/^l/i.test(part[1]) ? " left" : " right") : "";
  const bare = names[0].replace(side, "").replace(/[._ -]*\d+$/, "").replace(/[._-]+/g, " ").trim() || names[0];
  return bare[0].toUpperCase() + bare.slice(1) + left;
}
export function springParts(src, body, taken) {
  const found = src.springs;
  if (!found?.springs.length) return { added: [], around: [] };
  const index = new Map(src.bones.map((b, i) => [b, i])), a = new THREE.Vector3(), b = new THREE.Vector3(), used = new Set(), groups = [];
  const underBody = (i) => { for (let k = src.parent[i]; k >= 0; k = src.parent[k]) if (body.has(k)) return true; return false; };
  for (const s of found.springs) {
    const roots = s.roots.map((r) => index.get(r)).filter((i) => i !== undefined && !body.has(i) && !taken(i) && !used.has(i) && underBody(i) && heavy(src, i) > 1e-6);
    if (!roots.length) continue;
    roots.forEach((i) => used.add(i));
    let sum = 0, n = 0;
    const walk = (i) => src.parent.forEach((p, k) => { if (p === i) (sum += src.bones[i].getWorldPosition(a).distanceTo(src.bones[k].getWorldPosition(b))), n++, walk(k); });
    roots.forEach(walk);
    const values = valuesOf(s, n ? sum / n : 0.07, sum / roots.length), title = s.name || calledAfter(roots.map((i) => src.info[i].name)), same = groups.find((g) => cleanName(g.name) === cleanName(title) && g.values.every((v, i) => v === values[i]));
    if (same) same.roots.push(...roots);
    else groups.push({ name: title, values, roots });
  }
  // Too many for the menu: those that move most alike go together.
  while (groups.length > MOST_GROUPS) {
    let best = [Infinity, 0, 1];
    for (let i = 0; i < groups.length; i++) for (let k = i + 1; k < groups.length; k++) {
      const d = groups[i].values.reduce((x, v, n) => x + Math.abs(v - groups[k].values[n]), 0) + 0.01 * (groups[i].roots.length + groups[k].roots.length);
      if (d < best[0]) best = [d, i, k];
    }
    const [, i, k] = best, all = groups[i].roots.length + groups[k].roots.length;
    groups[i].values = groups[i].values.map((v, n) => Math.round((v * groups[i].roots.length + groups[k].values[n] * groups[k].roots.length) / all));
    groups[i].roots.push(...groups[k].roots);
    groups.splice(k, 1);
  }
  const names = [], added = groups.map((g) => { const name = freeName(g.name, names); names.push(name); return { ...g, name, on: true }; });
  const around = found.around.map((c) => ({ bone: index.get(c.node), a: c.a, b: c.b, radius: c.radius })).filter((c) => c.bone !== undefined).slice(0, 64);
  return { added, around };
}

// ---- laying them on the game's bones ----

const weightMemo = new WeakMap();
export function heavy(src, i) { // the skin a bone carries, with everything on it
  let all = weightMemo.get(src);
  if (!all) {
    all = src.info.map((b) => b.weight);
    const order = src.info.map((_, k) => k).sort((x, y) => src.info[y].depth - src.info[x].depth);
    for (const k of order) if (src.parent[k] >= 0) all[src.parent[k]] += all[k];
    weightMemo.set(src, all);
  }
  return all[i];
}
const kidsOf = (src, i) => src.parent.reduce((out, p, k) => (p === i && heavy(src, k) > 1e-6 && out.push(k), out), []);
// A bone that only carries others (a skirt's ring) is not a chain: each of its branches is one.
function chainsFrom(src, i, stop) {
  const kids = kidsOf(src, i).filter((k) => !stop(k));
  if (kids.length > 1 && src.info[i].weight < 0.02 * heavy(src, i)) return kids.flatMap((k) => chainsFrom(src, k, stop));
  const path = [i];
  for (let next = kids; next.length; next = kidsOf(src, path[path.length - 1]).filter((k) => !stop(k))) path.push(next.reduce((a, b) => (heavy(src, b) > heavy(src, a) ? b : a)));
  return [path];
}
// added, around: as above. place(i): where a source bone is now. skin: as for layParts. stop(i): a bone that isn't part of any (the body's, a
// tail's). anchorOf(i): the game bone a chain starting at source bone i hangs on. free(name): the game's index of a spare bone, or undefined.
// Returns the chains, and for every source bone in one what carries its skin: { g } or { part } (moving.js, partWeights).
export function layAdded({ added, around, src, place, skin, stop, anchorOf, free, report }) {
  const chains = [], holds = [], roots = new Set(added.filter((g) => g.on).flatMap((g) => g.roots)), halt = (i) => stop(i) || roots.has(i), groups = [];
  for (const g of added) {
    if (!g.on) continue;
    const paths = g.roots.filter((i) => !stop(i)).flatMap((i) => chainsFrom(src, i, halt)).filter((p) => heavy(src, p[0]) > 1e-6);
    if (!paths.length) { report.push({ level: "warn", text: `${g.name}: its bones hold no skin, so nothing moves` }); continue; }
    if (groups.length === MOST_GROUPS) { report.push({ level: "warn", text: `${g.name}: more than ${MOST_GROUPS} added parts, so this one stays still` }); continue; }
    for (const path of paths) chains.push({ group: groups.length, name: g.name, path });
    groups.push(g);
  }
  if (!chains.length) return { groups: [], chains: [], around: [], holds };
  // Which chain a source bone belongs to, and the farthest skin of its last bone.
  const ofBone = new Map(chains.flatMap((c) => c.path.map((b) => [b, c])));
  const chainOf = src.parent.map((_, i) => { for (let k = i; k >= 0; k = src.parent[k]) { if (ofBone.has(k)) return ofBone.get(k); if (halt(k)) return null; } return null; });
  const points = new Map(chains.map((c) => [c, []])), v3 = new THREE.Vector3();
  const lastOf = src.parent.map((_, i) => { const c = chainOf[i]; if (!c) return null; const end = c.path[c.path.length - 1]; for (let k = i; k >= 0; k = src.parent[k]) if (k === end) return c; return null; });
  for (const { pos, holders } of skin) for (let v = 0; v < pos.length / 3; v++) {
    const sum = new Map();
    holders(v, (i, w) => lastOf[i] && sum.set(lastOf[i], (sum.get(lastOf[i]) || 0) + w));
    for (const [c, w] of sum) if (w > 0.4) points.get(c).push(new THREE.Vector3().fromArray(pos, v * 3));
  }
  for (const c of chains) {
    c.pts = c.path.map((i) => place(i).clone());
    const last = c.pts[c.pts.length - 1], mine = points.get(c), way = new THREE.Vector3(), end = c.path[c.path.length - 1];
    if (c.pts.length > 1) way.subVectors(last, c.pts[c.pts.length - 2]);
    else if (mine.length) mine.reduce((s, p) => s.add(p), way).divideScalar(mine.length).sub(last);
    const bare = src.parent.findIndex((p, k) => p === end && !(heavy(src, k) > 1e-6)); // an end bone without skin says where the tip is
    if (bare >= 0 && place(bare).distanceTo(last) > 0.015) c.tip = place(bare).clone();
    else {
      if (way.length() < 1e-4) way.set(0, -1, 0);
      way.normalize();
      const far = mine.reduce((m, p) => Math.max(m, v3.subVectors(p, last).dot(way)), 0);
      c.tip = last.clone().addScaledVector(way, Math.min(1.5, Math.max(far, 0.04)));
    }
    // Joints closer than the plugin takes are left out.
    c.keep = [0];
    for (let i = 1; i < c.pts.length; i++) if (c.pts[i].distanceTo(c.pts[c.keep[c.keep.length - 1]]) > 0.015) c.keep.push(i);
    while (c.keep.length > 1 && c.pts[c.keep[c.keep.length - 1]].distanceTo(c.tip) < 0.015) c.keep.pop();
    c.n = Math.min(MOST_JOINTS, c.keep.length);
  }
  // Only so many spare bones. Joints go first where they stand closest together, so that a long tail keeps its curve; then the chains
  // with the least skin stay still.
  const closest = (c) => { let long = 0; for (let i = 1; i < c.pts.length; i++) long += c.pts[i].distanceTo(c.pts[i - 1]); return c.n > 1 ? (long + c.pts[c.pts.length - 1].distanceTo(c.tip)) / (c.n - 1) : Infinity; };
  const pool = SPARE.map((name) => [name, free(name)]).filter(([, g]) => g !== undefined), wanted = chains.reduce((a, c) => a + c.n, 0);
  let live = [...chains].sort((a, b) => heavy(src, b.path[0]) - heavy(src, a.path[0])).slice(0, Math.min(MOST_CHAINS, pool.length));
  if (live.length < chains.length) report.push({ level: "warn", text: `Added parts: ${chains.length} chains, but the game has bones for ${live.length}. The ${chains.length - live.length} smallest stay still` });
  for (let need = live.reduce((a, c) => a + c.n, 0); need > pool.length; need--) live.reduce((a, c) => (closest(c) < closest(a) ? c : a)).n--;
  const used = live.reduce((a, c) => a + c.n, 0);
  if (live.length === chains.length && used < wanted) report.push({ level: "info", text: `Added parts: ${wanted} joints on the ${used} bones the game has to spare, so the shortest ones bend in fewer places` });
  live = chains.filter((c) => live.includes(c));
  for (const c of live) {
    const pick = Array.from({ length: c.n }, (_, k) => c.keep[c.n === c.keep.length ? k : Math.round((k * c.keep.length) / c.n)]);
    c.joints = pick.map((k) => c.pts[k]);
    c.bones = pick.map(() => pool.shift());
    c.anchor = anchorOf(c.path[0]);
    let L = [0];
    const line = [...c.pts, c.tip];
    for (let i = 1; i < line.length; i++) L.push(L[i - 1] + line[i].distanceTo(line[i - 1]));
    c.part = { pts: line, L, whole: L[L.length - 1], at: pick.map((k) => L[k]) };
    if (c.n < c.path.length) c.part.skinAt = c.part.at; // fewer joints than the model has: softer steps between them (partWeights)
    const exact = c.n === c.keep.length, games = c.bones.map(([, g]) => g);
    c.part.games = games;
    src.parent.forEach((_, i) => {
      if (chainOf[i] !== c) return;
      let k = i;
      while (!c.path.includes(k)) k = src.parent[k];
      const at = c.path.indexOf(k);
      // Every bone kept: its skin goes over as it is. Fewer: it is shared out along the chain.
      holds[i] = exact ? { g: games[pick.reduce((b, p, n) => (p <= at ? n : b), 0)] } : { part: c.part };
    });
  }
  const sum = new Map();
  for (const c of live) sum.set(c.name, (sum.get(c.name) || 0) + c.n);
  for (const [name, n] of sum) report.push({ level: "info", text: `${name}: ${live.filter((c) => c.name === name).length} chain${live.filter((c) => c.name === name).length === 1 ? "" : "s"}, ${n} joint${n === 1 ? "" : "s"}, moves with ViceDynamics` });
  // What they stay out of, in the places of now. Only on bones the body has, the widest first.
  const body = [];
  for (const { bone, a, b, radius } of around) {
    const o = src.bones[bone], m = o.matrixWorld, size = new THREE.Vector3().setFromMatrixScale(m);
    body.push({ anchor: anchorOf(bone, true), a: new THREE.Vector3(...a).applyMatrix4(m), b: new THREE.Vector3(...b).applyMatrix4(m), radius: Math.min(0.6, radius * size.x) });
  }
  body.sort((x, y) => y.radius - x.radius);
  return { groups, chains: live, around: body.filter((x) => x.radius > 0.002).slice(0, MOST_AROUND), holds };
}
// Its lines in the character's file. at(name): where a game bone is now.
export function addedText({ groups, chains, around }, at) {
  const rel = (p, from) => [p.x - from.x, -(p.z - from.z), p.y - from.y].map((x) => (Math.abs(x) < 5e-5 ? 0 : x).toFixed(4)).join(" "), out = [];
  for (const g of groups) out.push(`group ${g.values.join(" ")} ${g.name}`);
  for (const c of chains) out.push(`chain ${c.group} ${tagOf(c.anchor)} ${c.n} ${c.bones.map(([name]) => tagOf(name)).join(" ")}  ${[...c.joints, c.tip].map((p) => rel(p, at(c.anchor))).join("  ")}`);
  for (const b of around) out.push(`around ${tagOf(b.anchor)}  ${rel(b.a, at(b.anchor))}  ${rel(b.b, at(b.anchor))}  ${b.radius.toFixed(4)}`);
  return out.length ? out.join("\n") + "\n" : "";
}

// ---- the plugin's own movement (chain.h), for the test motion ----

const { v3: V, q4, norm, rot, mul, arc, add, sub, mulS, len, dot } = math, kBeat = 1 / 60;
// shape: { joint: [{ q, t }], tip, keepOff: [[...]] } against the anchor. input: { anchor: { q, t }, dt, turn, speed, values, body: [{ a, b }] }.
export class AddedChain {
  step(s, input) {
    const n = s.joint.length, end = (i) => (i < n ? s.joint[i].t : s.tip), { q: turn, t: from } = input.anchor, root = add(from, rot(turn, s.joint[0].t)), rest = (i) => add(from, rot(turn, end(i)));
    if (this.live && (input.dt > 0.3 || len(sub(root, this.at[0])) > 0.6)) this.live = false;
    if (!this.live) {
      this.at = Array.from({ length: n + 1 }, (_, i) => rest(i));
      Object.assign(this, { was: [...this.at], shown: [...this.at], live: true, wait: 0, owed: 0 });
    }
    this.owed += input.turn;
    this.wait += Math.min(input.dt, 1 / 12);
    const beats = Math.floor(this.wait / kBeat), [stiff, bounce, follow, gravity, bend] = input.values, { at, was } = this;
    this.wait -= beats * kBeat;
    const pull = stiff / 100, keep = Math.min(0.95, bounce / 100), left = 1 - follow / 100, hang = gravity / 100, most = bend / 57.29578 / 2, quick = len(input.speed), back = mulS(input.speed, -kBeat * left * (quick > 9 ? 9 / quick : 1));
    for (let b = 0; b < beats; b++) {
      const a = this.owed / (beats - b), by = -Math.max(-0.5, Math.min(0.5, a)) * left, ca = Math.cos(by), sa = Math.sin(by);
      this.owed -= a;
      const stay = (o) => add(V(ca * o.x - sa * o.y, sa * o.x + ca * o.y, o.z), back);
      this.shown = [...at];
      at[0] = add(at[0], mulS(sub(root, at[0]), 1 / (beats - b)));
      let frame = turn;
      for (let i = 1; i <= n; i++) {
        const r = sub(end(i), end(i - 1)), here = stay(at[i]), before = stay(was[i]), long = len(r);
        let aim = rot(frame, r);
        if (hang) {
          const w = add(mulS(aim, 1 - Math.abs(hang)), V(0, 0, (hang > 0 ? -long : long) * Math.abs(hang)));
          if (len(w) > 1e-5) aim = mulS(w, long / len(w));
        }
        let q = add(here, mulS(sub(here, before), keep));
        q = add(q, mulS(sub(add(at[i - 1], aim), q), pull));
        let d = sub(q, at[i - 1]);
        if (len(d) < 1e-5) d = aim;
        const full = arc(aim, d), half = Math.acos(Math.min(1, Math.abs(full.w)));
        if (half > most) {
          const k = Math.sin(most) / Math.sin(half);
          d = rot(q4(full.x * k, full.y * k, full.z * k, Math.cos(most)), aim);
        }
        d = mulS(d, long / Math.max(len(d), 1e-5));
        input.body.forEach((o, k) => {
          const off = s.keepOff[i - 1][k];
          if (!(off > 0)) return;
          const e = add(at[i - 1], d), line = sub(o.b, o.a), l2 = dot(line, line), t = l2 > 1e-8 ? Math.max(0, Math.min(1, dot(sub(e, o.a), line) / l2)) : 0, gap = sub(e, add(o.a, mulS(line, t))), far = len(gap);
          if (far >= off || far < 1e-5) return;
          d = sub(add(e, mulS(gap, (off - far) / far)), at[i - 1]);
          d = mulS(d, long / Math.max(len(d), 1e-5));
        });
        was[i] = here;
        at[i] = add(at[i - 1], d);
        frame = norm(mul(arc(rot(frame, r), d), frame));
      }
    }
    const part = this.wait / kBeat, out = [];
    let p = root, frame = turn;
    for (let i = 0; i < n; i++) {
      const one = sub(this.shown[i + 1], this.shown[i]), two = sub(at[i + 1], at[i]), r = sub(end(i + 1), end(i));
      let d = add(one, mulS(sub(two, one), part));
      d = mulS(d, len(r) / Math.max(len(d), 1e-5));
      frame = norm(mul(arc(rot(frame, r), d), frame));
      out.push({ q: norm(mul(frame, s.joint[i].q)), t: p });
      p = add(p, d);
    }
    return out;
  }
}
// How far the end of each piece stays from each part of the body: never more than it is at rest. All in one frame.
export const keepOff = (ends, body) => ends.map((e) => body.map(({ a, b, radius }) => {
  const line = sub(b, a), l2 = dot(line, line), t = l2 > 1e-8 ? Math.max(0, Math.min(1, dot(sub(e, a), line) / l2)) : 0;
  return Math.min(radius, 0.98 * len(sub(e, add(a, mulS(line, t)))));
}));
