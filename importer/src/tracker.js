// The ankle tracker Lucia wears early in the story, on the character's own shin. tools/zdd/anklet.py builds it into the game;
// this shows the same thing while the sliders move. The two do the same sums: test-tracker.mjs holds them against each other.
// What is shown is a model of our own, drawn here (ownTracker), about the size of the game's; no game file is read for it.
// In the game it is the game's own tracker that gets moved, on the player's PC. Axes of the sums: the game's, x right, y back, z up.
import * as THREE from "three";
import { bakeMesh } from "./fit.js";

export const SLIDERS = [
  ["up", "Height", -12, 20, 0.5, 0, " cm", 100, "Down to the foot, or up the leg. 0: the narrow part of the shin."],
  ["around", "Around the leg", -180, 180, 5, 0, "°", 1, "Where the box sits. 0: on the outside."],
  ["tilt", "Tilt", -45, 45, 1, 0, "°", 1, "Forward or back. 0: straight across the shin."],
  ["size", "Size", 50, 200, 5, 100, "%", 1, "How big the box is, and how wide and thick the band."],
  ["gap", "Room", -8, 25, 0.5, 1.5, " mm", 1, "How far it stands off the leg. More for thick fur, less to press it in."],
].map(([id, label, low, high, step, normal, unit, per, what]) => ({ id, label, low, high, step, normal, unit, per, what }));
export const START = { up: 0, around: 0, tilt: 0, size: 100, gap: 1.5, hide: false };
export function settings(given) {
  const out = { ...START };
  for (const s of SLIDERS) if (typeof given?.[s.id] === "number" && Number.isFinite(given[s.id])) out[s.id] = Math.min(s.high / s.per, Math.max(s.low / s.per, given[s.id]));
  out.hide = given?.hide === true;
  return out;
}
export const isStart = (want) => Object.keys(START).every((k) => want[k] === START[k]);

const SECT = 72, TAU = 2 * Math.PI;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const unit = (a) => { const l = Math.sqrt(dot(a, a)); return a.map((x) => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const box = (l) => { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (const p of l) for (let k = 0; k < 3; k++) (lo[k] = Math.min(lo[k], p[k])), (hi[k] = Math.max(hi[k], p[k])); return [lo, hi]; };
const frame = (axis) => { const e1 = unit([1 - axis[0] * axis[0], -axis[0] * axis[1], -axis[0] * axis[2]]); return [axis, e1, cross(axis, e1)]; };
const cyl = (p, c, f) => { const d = sub(p, c), x = dot(d, f[1]), y = dot(d, f[2]); return [Math.atan2(y, x), Math.hypot(x, y), dot(d, f[0])]; };
const roundEven = (x) => { const r = Math.round(x); return Math.abs(x % 1) === 0.5 && r % 2 ? r - 1 : r; }; // as Python rounds

function smooth(values, waves) {
  const n = values.length, known = values.flatMap((v, i) => (v === null ? [] : [i])), mod = (a) => ((a % n) + n) % n;
  const nearest = (f) => known.reduce((best, k) => (f(k) < f(best) ? k : best), known[0]);
  const full = values.map((v, i) => {
    if (v !== null) return v;
    const a = nearest((k) => mod(i - k)), b = nearest((k) => mod(k - i)), da = mod(i - a), db = mod(b - i);
    return (values[a] * db + values[b] * da) / (da + db);
  });
  const co = [...Array(waves + 1)].map((_, w) => [full.reduce((s, x, i) => s + x * Math.cos((TAU * w * i) / n), 0) * (w ? 2 : 1) / n, (full.reduce((s, x, i) => s + x * Math.sin((TAU * w * i) / n), 0) * 2) / n]);
  return (a) => co.reduce((s, [c, d], w) => s + c * Math.cos(w * a) + d * Math.sin(w * a), 0);
}
function ring(points, c, f, high, pick) {
  const out = Array(SECT).fill(null);
  for (const p of points) {
    const [a, r, h] = cyl(p, c, f);
    if (Math.abs(h) >= high) continue;
    const i = ((roundEven((a / TAU) * SECT) % SECT) + SECT) % SECT;
    out[i] = out[i] === null ? r : pick(out[i], r);
  }
  return out;
}

export function legOf(positions, triangles, knee, foot) {
  const lo = Math.min(foot[2], knee[2]) - 0.02, hi = knee[2] + 0.02, mid = (knee[1] + foot[1]) / 2, x = (knee[0] + foot[0]) / 2, out = [];
  const inside = (p) => Math.abs(p[0] - x) < 0.12 && p[0] * knee[0] > 0 && lo < p[2] && p[2] < hi && Math.abs(p[1] - mid) < 0.25;
  for (const t of triangles) {
    const P = t.map((i) => positions[i]);
    if (!P.every(inside)) continue;
    const n = Math.min(6, 1 + Math.trunc(Math.max(dist(P[0], P[1]), dist(P[1], P[2]), dist(P[2], P[0])) / 0.008));
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) out.push([0, 1, 2].map((k) => (P[0][k] * (n - i - j) + P[1][k] * i + P[2][k] * j) / n));
  }
  return out;
}
// The leg once for every outfit of a character that wears one of several: each hangs on a spare bone of its own.
export function layersOf(positions, triangles, influences, knee, foot) {
  const by = new Map(), order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  for (const t of triangles) {
    const has = new Map();
    for (const i of t) for (const [b, w] of influences[i]) has.set(b, (has.get(b) || 0) + w);
    const names = [...has.keys()].sort(order), top = names.reduce((m, b) => (has.get(b) > has.get(m) ? b : m), names[0]);
    if (top && !top.startsWith("SKEL_")) by.has(top) ? by.get(top).push(t) : by.set(top, [t]);
  }
  return [...by.keys()].sort(order).map((b) => legOf(positions, by.get(b), knee, foot)).filter((l) => l.length);
}
// Several outfits on each other, one worn: the narrowest one, and half of what the widest one mostly has more.
function closest(layers, raw, reach) {
  const rings = layers.map(reach).filter((r) => r.filter((x) => x !== null).length >= SECT * 0.6);
  if (rings.length < 2) return raw;
  const mean = (r) => { const l = r.filter((x) => x !== null); return l.reduce((s, x) => s + x, 0) / l.length; };
  rings.sort((a, b) => mean(a) - mean(b));
  const wide = rings[rings.length - 1], more = rings[0].flatMap((x, i) => (x === null || wide[i] === null ? [] : [wide[i] - x])).sort((a, b) => a - b), half = more.length ? Math.max(0, more[Math.trunc(more.length / 2)]) / 2 : 0;
  return rings[0].map((x) => (x === null ? null : x + half));
}
function shin(leg, knee, foot, up) {
  const down = unit(sub(foot, knee)), long = dist(knee, foot);
  const cut = (t) => {
    const z = knee[2] + (foot[2] - knee[2]) * t, pts = leg.filter((p) => Math.abs(p[2] - z) < 0.014);
    if (pts.length < 12) return null;
    const [lo, hi] = box(pts);
    return [[(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, z], hi[0] - lo[0] + (hi[1] - lo[1])];
  };
  const cuts = new Map();
  for (let t = 4; t < 53; t++) { const c = cut(t / 50); if (c) cuts.set(t, c); }
  const all = [...cuts.keys()], low = all.filter((t) => t >= 28 && t < 47), least = (l, f) => l.reduce((best, t) => (f(t) < f(best) ? t : best), l[0]);
  if (!low.length) return null;
  const best = least(low, (t) => cuts.get(t)[1] - 0.0004 * t), at = Math.min(Math.max(best / 50 - up / long, Math.min(...all) / 50), Math.max(...all) / 50);
  const middle = cut(at) || cuts.get(least(all, (t) => Math.abs(t / 50 - at))), near = all.filter((t) => Math.abs(t / 50 - at) * long < 0.05);
  const [a, b] = near.length ? [cuts.get(near[0])[0], cuts.get(near[near.length - 1])[0]] : [middle[0], middle[0]];
  return [middle[0], dist(a, b) > 0.03 ? unit(sub(b, a)) : down];
}
// How a point and a direction of the game's tracker come to the character's shin; null when it has none.
export function fitTracker(points, was, leg, knee, foot, given, layers = []) {
  const want = settings(given), gap = want.gap / 1000, size = want.size / 100, spin = (want.around * Math.PI) / 180, f0 = frame(unit(sub(was[1], was[0]))), [lo, hi] = box(points);
  let c0 = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2);
  for (let n = 0; n < 12; n++) {
    const have = ring(points, c0, f0, 9, Math.min).flatMap((x, i) => (x === null ? [] : [[(TAU * i) / SECT, x]])), [dx, dy] = [Math.cos, Math.sin].map((g) => (have.reduce((s, [a, x]) => s + x * g(a), 0) * 2) / have.length);
    c0 = c0.map((x, k) => x + 0.5 * (dx * f0[1][k] + dy * f0[2][k]));
  }
  const inside = smooth(ring(points, c0, f0, 9, Math.min), 2), place = shin(leg, knee, foot, want.up);
  if (!place) return null;
  const [c1, axis] = place, e1 = frame(axis)[1], lean = (want.tilt * Math.PI) / 180, side = cross(e1, axis), f1 = frame(unit(axis.map((x, k) => x * Math.cos(lean) + side[k] * Math.sin(lean))));
  const high = Math.max(...points.map((p) => Math.abs(cyl(p, c0, f0)[2]))) * 0.62, reach = (l) => ring(l.filter((p) => dist(p, c1) < 0.2), c1, f1, high, Math.max), raw = closest(layers, reach(leg), reach);
  if (raw.every((x) => x === null)) return null;
  const outside = smooth(raw, 4), more = Math.min(raw.reduce((m, x, i) => (x === null ? m : Math.max(m, x - outside((TAU * i) / SECT))), 0), 0.006);
  const far = points.flatMap((p) => { const [a, r] = cyl(p, c0, f0); return r - inside(a) > 0.01 ? [a] : []; }), mid = far.length ? Math.atan2(far.reduce((s, a) => s + Math.sin(a), 0), far.reduce((s, a) => s + Math.cos(a), 0)) : 0;
  return {
    move(p) {
      const [a, r, h] = cyl(p, c0, f0), t = Math.max(0, r - inside(a)) * size, d = Math.atan2(Math.sin(a - mid), Math.cos(a - mid)), share = far.length ? Math.min(1, Math.max(0, (0.9 - Math.abs(d)) / 0.4)) : 0;
      const first = (share === 1 ? outside(mid + spin) : outside(a + spin)) + more + gap + t, b = mid + spin + d * (1 - share + share * Math.min(1.5, (r * size) / Math.max(first, 1e-6)));
      const r1 = outside(b) * (1 - share) + (outside(mid + spin) + outside(b)) * 0.5 * share + more + gap + t;
      return [0, 1, 2].map((k) => c1[k] + f1[0][k] * h * size + r1 * (Math.cos(b) * f1[1][k] + Math.sin(b) * f1[2][k]));
    },
  };
}

// Our own ankle tracker, on an upright leg of its own: a band, a box on the outside with a lid and a light, a clasp across from it.
export function ownTracker() {
  const points = [], triangles = [], parts = [], R = 0.037, DARK = 0, GREY = 1, LIGHT = 2;
  // A bent slab round the leg, middle and half width in degrees, from r0 outward, with bevelled edges and rounded ends.
  const slab = (middle, half, r0, thick, high, bevel, colour, at = 0) => {
    const first = triangles.length, round = half >= 180, steps = Math.max(4, Math.round(half / 3.75)), from = points.length, rows = round ? steps : steps + 1;
    for (let i = 0; i < rows; i++) {
      const u = (2 * i) / steps - 1, a = ((middle + half * u) * Math.PI) / 180, near = round ? 1 : Math.min(1, ((1 - Math.abs(u)) * half * Math.PI * r0) / 180 / bevel), k = 1 - (1 - near) ** 2, h = high - bevel * (1 - k), t = thick - bevel * (1 - k);
      for (const [r, z] of [[0, -h], [0, h], [t - bevel, h], [t, h - bevel], [t, bevel - h], [t - bevel, -h]]) points.push([(r0 + r) * Math.cos(a), -(r0 + r) * Math.sin(a), 0.06 + at + z]);
    }
    for (let i = 0; i < (round ? rows : rows - 1); i++) for (let k = 0; k < 6; k++) { const a = from + i * 6 + k, b = from + i * 6 + ((k + 1) % 6), c = from + ((i + 1) % rows) * 6 + k, d = from + ((i + 1) % rows) * 6 + ((k + 1) % 6); triangles.push([a, b, d], [a, d, c]); }
    if (!round) for (const e of [from, from + (rows - 1) * 6]) for (let k = 1; k < 5; k++) triangles.push([e, e + k, e + k + 1]);
    parts.push([first, triangles.length - first, colour]);
  };
  slab(0, 180, R, 0.004, 0.0135, 0.001, DARK);
  slab(180, 42, R, 0.019, 0.036, 0.005, GREY);
  slab(180, 27, R + 0.018, 0.005, 0.024, 0.0025, DARK);
  slab(180, 5, R + 0.0225, 0.0015, 0.0035, 0.0005, LIGHT, 0.012);
  slab(0, 25, R + 0.001, 0.008, 0.02, 0.0025, GREY);
  return { points, triangles, parts, was: [[0, 0, 0.4], [0, 0, 0]] };
}

const toGame = (x, y, z) => [x, -z, y], BONE = "SKEL_R_Calf", FOOT = "SKEL_R_Foot";
// The tracker on a fitted character, riding on its shin. Made while the character is at rest.
export class TrackerView {
  constructor(fitted) {
    this.model = ownTracker();
    this.bone = fitted.bones.get(BONE);
    fitted.root.updateMatrixWorld(true);
    const inRoot = fitted.root.matrixWorld.clone().invert(), v = new THREE.Vector3(), at = (n) => { v.setFromMatrixPosition(fitted.bones.get(n).matrixWorld).applyMatrix4(inRoot); return toGame(v.x, v.y, v.z); };
    this.knee = at(BONE);
    this.foot = at(FOOT);
    const P = [], T = [], W = [], names = new Map([...fitted.bones].map(([n, b]) => [b, n]));
    for (const m of fitted.meshes) {
      const { pos } = bakeMesh(m, false), from = P.length, index = m.geometry.index, n = index ? index.count : pos.length / 3;
      for (let i = 0; i < pos.length; i += 3) v.set(pos[i], pos[i + 1], pos[i + 2]).applyMatrix4(inRoot), P.push(toGame(v.x, v.y, v.z));
      const { skinIndex: at4, skinWeight: w4 } = m.geometry.attributes, own = m.skeleton?.bones.map((b) => names.get(b) || b.name);
      for (let i = 0; i < pos.length / 3; i++) W.push(own && at4 ? [0, 1, 2, 3].flatMap((k) => { const w = w4.getComponent(i, k); return w > 0 ? [[own[at4.getComponent(i, k)], w]] : []; }) : []);
      for (let i = 0; i + 2 < n; i += 3) T.push([0, 1, 2].map((k) => from + (index ? index.getX(i + k) : i + k)));
    }
    this.leg = legOf(P, T, this.knee, this.foot);
    this.layers = layersOf(P, T, W, this.knee, this.foot);
    this.toBone = this.bone.matrixWorld.clone().invert().multiply(fitted.root.matrixWorld);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.model.points.length * 3), 3));
    g.setIndex(this.model.triangles.flat());
    for (const [from, count, colour] of this.model.parts) g.addGroup(from * 3, count * 3, colour);
    this.mesh = new THREE.Mesh(g, [0x2a3138, 0x46515a, 0x35d0ff].map((color, i) => new THREE.MeshStandardMaterial({ color, emissive: i === 2 ? 0x1a90c0 : 0, flatShading: true, roughness: 0.5, metalness: 0.1, side: THREE.DoubleSide })));
    this.mesh.frustumCulled = false;
    this.mesh.name = "ankle tracker";
    this.bone.add(this.mesh);
  }
  // False: no shin to put it on.
  update(want) {
    const how = want.hide ? null : fitTracker(this.model.points, this.model.was, this.leg, this.knee, this.foot, want, this.layers);
    this.mesh.visible = !!how;
    if (!how) return !!want.hide;
    const at = this.mesh.geometry.attributes.position, v = new THREE.Vector3();
    this.model.points.forEach((p, i) => { const q = how.move(p); v.set(q[0], q[2], -q[1]).applyMatrix4(this.toBone); at.setXYZ(i, v.x, v.y, v.z); });
    at.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
    return true;
  }
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.forEach((m) => m.dispose());
  }
}
