// Talking and expressions. The game can't use a model's blend shapes, so they are rebuilt with bones.
// Talking: the game turns its jaw bone. What goes with it is read from the model's own "mouth open" shape, as a turn about a hinge; this
// needs no plugin. A model with a jaw bone of its own has it put on the game's.
// Expressions: seventeen spare bones of the head slide (ViceDynamics moves them with the game's moods), and every point gets the share of each
// that comes nearest to where the shapes take it.
import * as THREE from "three";
import { shapeNames, LIDS } from "./eyes.js";
import { tagOf } from "./added.js";

export const NO_FACE = "none";
export const JAW = "FB_Jaw";
// The expressions, and how to find each: as the VRM says; by a name of its own; put together from parts of a face.
export const FACES = [
  { id: "talk", label: "Mouth opens", names: ["vrcvaa", "vaa", "visemeaa", "visaa", "fclmtha", "aa", "jawopen", "mouthopen", "あ", "a"], parts: [] },
  { id: "happy", label: "Happy", names: ["happy", "joy", "fclalljoy", "smile", "grin", "笑い", "にこり"], parts: [["smile", 1], ["cheeks", 1]] },
  { id: "angry", label: "Angry", names: ["angry", "anger", "mad", "fclallangry", "怒り"], parts: [["browdown", 1], ["frown", 0.5], ["nose", 0.7]] },
  { id: "sad", label: "Sad", names: ["sad", "sorrow", "fclallsorrow", "困る"], parts: [["browinner", 1], ["frown", 0.8]] },
  { id: "surprised", label: "Surprised", names: ["surprised", "surprise", "shocked", "fclallsurprised", "びっくり"], parts: [["browinner", 0.5], ["browouter", 0.8], ["wide", 1]] },
  { id: "relaxed", label: "Content", names: ["relaxed", "fun", "content", "fclallfun"], parts: [["smile", 0.45], ["cheeks", 0.3]] },
];
const PARTS = {
  browdown: [["browdownleft", "browdownright"], ["browlowererleft", "browlowererright"]], browinner: [["browinnerup"], ["browinnerupleft", "browinnerupright"]], browouter: [["browouterupleft", "browouterupright"]],
  smile: [["mouthsmileleft", "mouthsmileright"], ["mouthcornerpullleft", "mouthcornerpullright"]], frown: [["mouthfrownleft", "mouthfrownright"]], cheeks: [["cheeksquintleft", "cheeksquintright"]],
  nose: [["nosesneerleft", "nosesneerright"]], wide: [["eyewideleft", "eyewideright"], ["eyeswide"]],
};
const SPARE = ["FB_Teeth_R_Incisor11_Top", "FB_L_MouthBag", "FB_R_MouthBag", "FB_Teeth_L_Incisor10_Top", "FB_Teeth_R_Incisor10_Top", "FB_Teeth_L_Canine00_Top", "FB_Teeth_R_Canine00_Top", "BM_Chin", "BM_L_Cheek", "BM_R_Cheek",
  "BM_L_NeckBack2", "BM_R_NeckBack2", "BM_Occipitalis", "EarRig_L_Lobe", "EarRig_R_Lobe", "EarRig_L_Inner", "EarRig_R_Inner"];
const JAW_MOST = 0.8; // the chin also goes along with a smile, so the jaw leaves it some room
const plain = (s) => String(s).toLowerCase().replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff]/g, "");
// What a VRM says its expressions are made of: id -> [{ name, weight }]. JSON: the glTF's.
export function readExpressions(json) {
  const ext = json?.extensions || {}, out = {}, called = { a: "talk", aa: "talk", joy: "happy", happy: "happy", angry: "angry", sorrow: "sad", sad: "sad", fun: "relaxed", relaxed: "relaxed", surprised: "surprised", surprise: "surprised" };
  const put = (id, mesh, index, weight) => {
    const m = json.meshes?.[mesh], names = m?.extras?.targetNames || m?.primitives?.[0]?.extras?.targetNames;
    if (id && m && Number.isInteger(index) && weight > 0) (out[id] ||= []).push({ name: names?.[index] ?? String(index), weight: Math.min(1, weight) });
  };
  for (const g of ext.VRM?.blendShapeMaster?.blendShapeGroups || []) {
    const id = called[plain(g?.presetName)] || called[plain(g?.name)];
    if (id && !out[id]) for (const b of g.binds || []) put(id, b?.mesh, b?.index, b?.weight / 100);
  }
  const all = ext.VRMC_vrm?.expressions;
  for (const [name, e] of [...Object.entries(all?.preset || {}), ...Object.entries(all?.custom || {})]) {
    const id = called[plain(name)];
    if (id && !out[id]) for (const b of e?.morphTargetBinds || []) put(id, json.nodes?.[b?.node]?.mesh, b?.index, b?.weight);
  }
  return out;
}
// The shapes of one expression: [{ name, weight }]. CHOICE: "" finds them, "none" is none, or a shape's name.
export function faceShapes(src, id, choice = "") {
  const names = shapeNames(src), face = FACES.find((f) => f.id === id);
  if (choice === NO_FACE) return [];
  if (choice) return names.includes(choice) ? [{ name: choice, weight: 1 }] : [];
  const own = (src.expressions?.[id] || []).filter((s) => names.includes(s.name));
  if (own.length) return own;
  const at = (w) => names.find((n) => plain(n) === w) ?? names.find((n) => plain(String(n).split(".").pop()) === w);
  for (const w of face.names) if (at(w) !== undefined) return [{ name: at(w), weight: 1 }];
  const out = [];
  for (const [part, weight] of face.parts) {
    const found = PARTS[part].map((l) => l.map(at)).find((l) => l.every((n) => n !== undefined));
    if (found) out.push(...found.map((name) => ({ name, weight })));
  }
  return out;
}
const sumOf = (list, d, all) => list.reduce((s, { name, weight }) => { const x = d[all.indexOf(name)]; return x ? s.addScaledVector(x, weight) : s; }, new THREE.Vector3());

// The hinge of the lower jaw and how far the shape turns it. POINTS: [{ p, d }]; x is across. HEAD: the head joint; front is +z.
// What goes up with it (the upper lip) has no share.
export function hingeOf(points, head) {
  const low = points.filter(({ d }) => d.y < 0), far = low.reduce((m, { d }) => Math.max(m, -d.y), 0);
  const top = low.filter(({ d }) => -d.y > 0.35 * far);
  if (far < 1e-3 || top.length < 3) return null;
  const n = top.length, mean = (f) => top.reduce((s, q) => s + f(q), 0) / n, y0 = mean((q) => q.p.y), front = top.reduce((m, q) => Math.max(m, q.p.z), -Infinity), long = Math.max(0.04, front - head.z);
  // Halfway along its turn a point goes at right angles to the line to the hinge, however far it turns: d . h = d . (p + d / 2) for all of them.
  let yy = 0, yz = 0, zz = 0, y1 = 0, z1 = 0;
  for (const { p, d } of top) { const c = d.y * (p.y + d.y / 2) + d.z * (p.z + d.z / 2); (yy += d.y * d.y), (yz += d.y * d.z), (zz += d.z * d.z), (y1 += d.y * c), (z1 += d.z * c); }
  const det = yy * zz - yz * yz;
  let at = det > 1e-4 * yy * yy ? new THREE.Vector3(0, (y1 * zz - z1 * yz) / det, (yy * z1 - yz * y1) / det) : null;
  // A lip that only drops tells nothing about a hinge: then it is where a jaw has it, below the ear.
  if (!at || at.z > front - 0.45 * long || at.z < head.z - 0.3 * long || Math.abs(at.y - y0) > 0.6 * long) at = new THREE.Vector3(0, y0 + 0.15 * long, head.z + 0.1 * long);
  at.x = mean((q) => q.p.x);
  const share = ({ p, d }) => { const y = p.y + d.y / 2 - at.y, z = p.z + d.z / 2 - at.z, r = y * y + z * z; return r > 1e-6 ? (-d.y * z + d.z * y) / r : 0; };
  const turns = top.map(share).sort((a, b) => a - b), turn = turns[Math.floor(0.9 * (turns.length - 1))];
  return turn > 0.01 ? { at, turn, share: (q) => Math.max(0, Math.min(1, share(q) / turn)) } : null;
}

// K ways for many points: F[v] (numbers, 3 for each shape) is about the sum of W[v][b] * T[b], shares from 0 up. ROOM[v]: [how many bones
// the point can take, how much they can have of it in all]. SAY[v]: how much it counts.
export function slideFit(F, K, room = F.map(() => [3, 1]), say = F.map(() => 1)) {
  const S = F[0]?.length || 0, size = F.map((f) => Math.sqrt(f.reduce((s, x) => s + x * x, 0))), dot = (a, b) => { let s = 0; for (let i = 0; i < S; i++) s += a[i] * b[i]; return s; };
  // The points that count most, so that every part of the face is among them.
  const use = F.map((_, i) => i).sort((a, b) => say[b] - say[a] || a - b).slice(0, 3500);
  // Begin with the points that go the most different ways.
  const T = [], left = use.map((i) => size[i]);
  for (let k = 0; k < K; k++) {
    let at = 0;
    left.forEach((x, i) => x > left[at] && (at = i));
    if (!(left[at] > 1e-4)) break;
    const one = Float64Array.from(F[use[at]]), l2 = dot(one, one);
    T.push(one);
    use.forEach((i, n) => { const w = Math.max(0, dot(F[i], one) / l2); let s = 0; for (let c = 0; c < S; c++) s += (F[i][c] - w * one[c]) ** 2; left[n] = Math.min(left[n], Math.sqrt(s)); });
  }
  const gram = () => T.map((a) => T.map((b) => dot(a, b)));
  const shares = (f, G, most, best = true) => {
    const g = T.map((t) => dot(f, t)), w = new Float64Array(T.length);
    const go = (on, rounds) => { for (let r = 0; r < rounds; r++) for (const b of on) { let x = g[b]; for (const c of on) if (c !== b) x -= G[b][c] * w[c]; w[b] = G[b][b] > 1e-14 ? Math.max(0, x / G[b][b]) : 0; } };
    const all = T.map((_, b) => b);
    go(all, 12);
    const likely = all.filter((b) => w[b] > 0).sort((a, b) => w[b] * w[b] * G[b][b] - w[a] * w[a] * G[a][a]);
    let keep = likely.slice(0, most);
    if (best && most > 0 && likely.length > most) {
      // Of the seven likeliest, the few that come nearest together.
      const from = likely.slice(0, 7), pick = [];
      let least = Infinity;
      const tryAll = (at) => {
        if (pick.length === most) {
          for (const b of pick) w[b] = 0;
          go(pick, 10);
          let left = 0; // what stays of the miss, less the point's own size
          for (const b of pick) { left -= 2 * w[b] * g[b]; for (const c of pick) left += w[b] * w[c] * G[b][c]; }
          if (left < least) (least = left), (keep = [...pick]);
          return;
        }
        for (let i = at; i < from.length; i++) pick.push(from[i]), tryAll(i + 1), pick.pop();
      };
      tryAll(0);
      for (const b of keep) w[b] = 0;
    }
    all.forEach((b) => keep.includes(b) || (w[b] = 0));
    go(keep, 12);
    return w;
  };
  for (let round = 0; round < 30; round++) {
    const G = gram(), W = use.map((i) => shares(F[i], G, room[i][0], round > 21)), K2 = T.length, A = T.map((_, a) => T.map((_, b) => W.reduce((s, w, n) => s + say[use[n]] * w[a] * w[b], a === b ? 1e-7 : 0))), B = T.map((_, a) => { const r = new Float64Array(S); W.forEach((w, n) => { const k = w[a] * say[use[n]]; if (k) for (let c = 0; c < S; c++) r[c] += k * F[use[n]][c]; }); return r; });
    for (let a = 0; a < K2; a++) { // by elimination
      let p = a;
      for (let b = a + 1; b < K2; b++) if (Math.abs(A[b][a]) > Math.abs(A[p][a])) p = b;
      [A[a], A[p]] = [A[p], A[a]], ([B[a], B[p]] = [B[p], B[a]]);
      for (let b = 0; b < K2; b++) if (b !== a) { const q = A[b][a] / A[a][a]; if (q) { for (let c = a; c < K2; c++) A[b][c] -= q * A[a][c]; for (let c = 0; c < S; c++) B[b][c] -= q * B[a][c]; } }
    }
    for (let a = 0; a < K2; a++) for (let c = 0; c < S; c++) T[a][c] = B[a][c] / A[a][a];
  }
  const G = gram(), W = F.map((f, v) => shares(f, G, room[v][0])), top = T.map((_, b) => W.reduce((m, w) => Math.max(m, w[b]), 1e-9));
  W.forEach((w) => w.forEach((x, b) => (w[b] = x / top[b]))), T.forEach((t, b) => { for (let c = 0; c < S; c++) t[c] *= top[b]; });
  // The ways get longer until the shares fit in; the few points with hardly any room go less far.
  const full = W.map((w, v) => w.reduce((a, b) => a + b, 0) / room[v][1]).sort((a, b) => a - b), sum = Math.max(1e-9, full[Math.floor(0.98 * (full.length - 1))] || 0) / 0.95; // what is left is the head's
  W.forEach((w, v) => { w.forEach((x, b) => (w[b] = x / sum)); const all = w.reduce((a, b) => a + b, 0), k = room[v][1] / all; if (k < 1) w.forEach((x, b) => (w[b] = x * k)); }), T.forEach((t) => { for (let c = 0; c < S; c++) t[c] *= sum; });
  const miss = F.map((f, v) => { let s = 0; for (let c = 0; c < S; c++) { let x = f[c]; for (let b = 0; b < T.length; b++) x -= W[v][b] * T[b][c]; s += x * x; } return Math.sqrt(s); });
  return { T, W, miss, size };
}

const memo = new WeakMap(); // the shares of a model's points: they stay the same at any height
// CHOICES: { id: choice }. MOODS: with the expressions, or talking only. JAWBONE: the source bone that is a jaw, with its place. SEEN(mesh, v):
// what the eyes have of a point. DELTAS: as for layEyes, and .pos beside .moved. Returns null or { jaw, bones: [{ name, at, ways }], shares }.
export function layFace({ src, choices = {}, moods, jawAt, jawHolds, head, spot, baked, seen, lids, freeLids, height, report }) {
  const list = FACES.map((f) => ({ ...f, shapes: f.id === "talk" && jawAt ? [] : f.id !== "talk" && !moods ? [] : faceShapes(src, f.id, choices[f.id]) })).filter((f) => f.shapes.length), all = [...new Set(list.flatMap((f) => f.shapes.map((s) => s.name)))];
  const shares = new Map(), bones = [], points = [], share = (mesh, v) => { if (!shares.has(mesh)) shares.set(mesh, new Map()); const m = shares.get(mesh); if (!m.has(v)) m.set(v, {}); return m.get(v); };
  if (all.length) for (const mesh of src.meshes) {
    if (!all.some((n) => mesh.morphTargetDictionary?.[n] !== undefined)) continue;
    const { pos, moved } = baked(mesh, all);
    for (const [v, d] of moved) points.push({ mesh, v, p: new THREE.Vector3().fromArray(pos, v * 3), to: new Map(list.map((f) => [f.id, sumOf(f.shapes, d, all)])) });
  }
  let jaw = jawAt ? { at: jawAt.clone() } : null, turn = 0;
  const talk = list.find((f) => f.id === "talk");
  if (talk) {
    const q = points.map((x) => ({ x, p: x.p, d: x.to.get("talk") })).filter(({ d }) => d.length() > 1e-4), h = hingeOf(q, head);
    if (h) {
      for (const one of q) { const w = (moods && list.length > 1 ? JAW_MOST : 1) * h.share(one); if (w > 0.01) share(one.x.mesh, one.x.v)[JAW] = w; }
      jaw = { at: h.at }, turn = h.turn;
    } else report.push({ level: "warn", text: `Talking: "${talk.shapes[0].name}" doesn't open a mouth, so it stays shut. Choose another shape on the right, under Face` });
  }
  const faces = list.filter((f) => f.id !== "talk"), shut = new Map();
  // A point takes four bones at most: with expressions the lids need theirs for their shape, so they no longer go along with the look.
  const spare = faces.length && freeLids?.() ? [...SPARE, LIDS.along[0]] : SPARE;
  // How far each expression shuts the eyes: that part is the lids' (their bones also blink), the slides do what is left.
  const lidOf = (x) => { const s = seen(x.mesh, x.v), to = new THREE.Vector3(); for (const r of ["down", "up"]) if (s?.[r] && lids?.[r]) to.addScaledVector(lids[r], s[r]); return to; };
  if (lids) for (const f of faces) {
    let both = 0, own = 0;
    for (const x of points) { const l = lidOf(x); (both += l.dot(x.to.get(f.id))), (own += l.lengthSq()); }
    let much = own > 0 ? Math.max(0, Math.min(1, both / own)) : 0;
    if (much < 0.04) continue;
    if (much > 0.8) much = 1; // shut is shut: no slit stays open
    shut.set(f.id, much);
    for (const x of points) x.to.get(f.id).addScaledVector(lidOf(x), -much);
  }
  if (faces.length) {
    // An eyeball only turns.
    const of = (x) => { const s = seen(x.mesh, x.v); return s && (s.left || s.right) ? 0 : 1; };
    const on = points.map((x) => ({ x, k: of(x) })).filter(({ x, k }) => k > 0 && faces.some((f) => x.to.get(f.id).length() > 2.5e-4 * height));
    const room = on.map(({ x }) => {
      const s = seen(x.mesh, x.v), taken = s ? Object.values(s).reduce((a, b) => a + b, 0) : 0, own = jawAt ? jawHolds(x.mesh, x.v) : 0;
      if (own > 0.01) share(x.mesh, x.v)[JAW] = own;
      const jawed = shares.get(x.mesh)?.get(x.v)?.[JAW] || 0;
      return [Math.max(0, 3 - (s ? Object.keys(s).length : 0) - (jawed ? 1 : 0)), Math.max(0.1, 1 - taken - jawed)];
    });
    // A mouth's inside has thousands of points, a brow a few: where they are dense each counts less. The lids count double.
    const cell = ({ x }) => [x.p.x, x.p.y, x.p.z].map((a) => Math.round((a * 180) / height)).join(), many = new Map();
    for (const o of on) many.set(cell(o), (many.get(cell(o)) || 0) + 1);
    const say = on.map((o) => { const s = seen(o.x.mesh, o.x.v); return (s?.down || s?.up ? 2 : 1) / Math.sqrt(many.get(cell(o))); });
    const same = (f) => JSON.stringify(f.shapes), own = faces.filter((f, i) => faces.findIndex((g) => same(g) === same(f)) === i); // one shape for two expressions counts once
    const F = on.map(({ x, k }) => Float64Array.from(own.flatMap((f) => x.to.get(f.id).clone().multiplyScalar(k / height).toArray()))), key = JSON.stringify([faces.map((f) => [f.id, f.shapes]), F.length, +on.reduce((s, { k }) => s + k, 0).toFixed(2)]);
    if (F.length) {
      let fit = memo.get(src);
      if (fit?.key !== key) memo.set(src, (fit = { key, ...slideFit(F, spare.length, room, say) }));
      fit.T.forEach((t, b) => bones.push({ name: spare[b], at: spot.clone(), ways: new Map(faces.map((f) => { const n = own.findIndex((g) => same(g) === same(f)); return [f.id, new THREE.Vector3(t[n * 3], t[n * 3 + 1], t[n * 3 + 2]).multiplyScalar(height)]; })) }));
      on.forEach(({ x }, v) => fit.W[v].forEach((w, b) => w > 0.002 && (share(x.mesh, x.v)[spare[b]] = w)));
      const miss = [...fit.miss].sort((a, b) => a - b)[Math.floor(0.95 * (F.length - 1))] * height, most = fit.size.reduce((a, b) => Math.max(a, b), 0) * height;
      bones.miss = miss, bones.most = most;
    }
  }
  if (!jaw && !bones.length && !shut.size) return null;
  report.push({ level: "info", text: `Face: ${[jaw && (jawAt ? "the mouth talks (the model's own jaw bone)" : `the mouth talks ("${talk.shapes[0].name}")`), bones.length && `${faces.map((f) => f.label.toLowerCase()).join(", ")} with ViceDynamics`].filter(Boolean).join("; ")}` });
  return { jaw, turn, bones, shares, shut };
}
// Its lines in the character's file.
export function faceText(face, at) {
  const num = (x) => (Math.abs(x) < 5e-6 ? 0 : x).toFixed(5), axes = (v) => [v.x, -v.z, v.y].map(num).join(" "), out = [], head = at("SKEL_Head");
  for (const b of face?.bones || []) for (const [id, way] of b.ways) if (way.length() > 5e-5) out.push(`face ${id} ${tagOf(b.name)}  ${axes(b.at.clone().sub(head))}  ${axes(way.clone().clampLength(0, 0.19))}`);
  if (out.length) for (const [id, much] of face.shut) out.push(`shut ${id} ${much.toFixed(3)}`);
  return out.length ? out.join("\n") + "\n" : "";
}
// A source bone that is a jaw: below the head, with skin on it.
export function findJaw(info, head, heavy) {
  const under = (i) => { for (let k = info[i].parent; k >= 0; k = info[k].parent) if (k === head) return true; return false; };
  return info.findIndex((b, i) => /^(lower)?jaw(bone|lower|root|main|master)?\d*$|^(mouth|chin)?jaw$/.test(plain(String(b.name).split(/[:|]/).pop()).replace(/^(def|bone|fb)/, "")) && head >= 0 && under(i) && heavy(i) > 1);
}
