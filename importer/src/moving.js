// Tails, ears and hair for ViceDynamics, a plugin that moves them in the game. The game's body has spare bones that no
// animation uses: these are set along the model's own tail, ears and hair, and carry their skin. Only for a character
// with its own skeleton: a new one, or one in Jason's or Lucia's place with its own proportions.
import * as THREE from "three";
import { LIDS } from "./eyes.js";

// bones: the game's spare bones from root to tip. at: where along the part each one goes (0 root, 1 tip).
// down, side: how far the part may swing down and to its side, in degrees, before it would go into the body.
export const MOVING = [
  { id: "tail", label: "Tail", kind: "tail", under: "hips",
    bones: ["HH_R_WaistFront_Reverse_Root", "Tuck_L_Tgt", "Tuck_R_Tgt", "BM_Stomach_WeaponTuck", "PH_DuffleDrop_SM", "HH_R_WaistFront_Reverse"],
    at: [0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6] },
  { id: "L.ear", label: "Left ear", kind: "ear", under: "head", bones: ["EarJaw_L", "EarRig_L_Side"], tags: ["BCA3", "C068"], at: [0, 0.36], down: 45, side: 45 },
  { id: "R.ear", label: "Right ear", kind: "ear", under: "head", bones: ["EarJaw_R", "EarRig_R_Side"], tags: ["BCC9", "1C5B"], at: [0, 0.36], down: 45, side: 45 },
  { id: "mane", label: "Back hair or mane", kind: "mane", under: "head", bones: ["Ponytail_Root", "BM_Throat2"], tags: ["3F59", "1182"], at: [0, 0.5], down: 20, side: 30 },
  { id: "L.hair", label: "Left side hair", kind: "side", under: "head", bones: ["BM_L_Mastoid2"], tags: ["9EE1"], at: [0], down: 18, side: 15 },
  { id: "R.hair", label: "Right side hair", kind: "side", under: "head", bones: ["BM_R_Mastoid2"], tags: ["4052"], at: [0], down: 18, side: 15 },
  { id: "front", label: "Front hair", kind: "lock", under: "head", bones: ["EarRig_L_Top", "EarRig_R_Top"], tags: ["5766", "7CE0"], at: [0, 0.5], down: 20, side: 30 },
  // The eyeballs turn; what the lids do is in eyes.js.
  { id: "L.eye", label: "Left eye", kind: "eye", role: "left", under: "head", bones: ["FB_Teeth_L_Incisor01_Top"], tags: ["EC39"] },
  { id: "R.eye", label: "Right eye", kind: "eye", role: "right", under: "head", bones: ["FB_Teeth_R_Incisor01_Top"], tags: ["77AA"] },
];
// Six more for the tail, one in the middle of each piece: a curved tail bends smoothly with them.
export const HALVES = ["BM_L_NeckBack0", "BM_L_Top_Breast", "BM_R_Top_Breast", "PH_L_Breast", "PH_R_Breast", "BM_pelvisRearLo"];
export const PART = new Map(MOVING.map((m) => [m.id, m]));

const words = (name) => String(name).split(/[:|]/).pop().replace(/^mixamorig\d*_?/i, "").replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().replace(/[^a-z]+/g, " ").trim().split(" ");
function guess(name) {
  const all = words(name);
  const side = all.some((w) => w === "l" || w === "left") ? "L" : all.some((w) => w === "r" || w === "right") ? "R" : null;
  const w = all.filter((x) => !["l", "r", "left", "right", "bone", "def", "root", "base", "main", "upper", "lower", "j", "sec", "c"].includes(x)).join("");
  if (/^tails?$/.test(w)) return "tail";
  if (/^ears?$/.test(w)) return side ? `${side}.ear` : null;
  if (/^(adj)?(face)?eye(ball)?s?$/.test(w)) return side ? `${side}.eye` : null;
  if (!side && /^(mane|manehead|headmane|hairs?|headhair|hairhead|ponytail|backhair|hairback|maneback)$/.test(w)) return "mane";
  if (side && /^(hairs?|sidehair|hairside|pigtail|twintail)$/.test(w)) return `${side}.hair`;
  if (/^(fronthair|hairfront|bangs?|fringe|forelock)$/.test(w)) return "front";
  return null;
}
const below = (bones, i, top) => {
  for (let k = i; k >= 0; k = bones[k].parent) if (k === top) return true;
  return false;
};
// The model's tail, ears and hair by their names. map: the body's mapped bones. Returns Map part id -> the part's first bone.
export function findMoving(bones, map) {
  const out = new Map(), body = new Set(map.values());
  const order = bones.map((_, i) => i).sort((a, b) => bones[a].depth - bones[b].depth);
  for (const i of order) {
    const id = guess(bones[i].name), top = id && map.get(PART.get(id).under);
    if (!id || out.has(id) || body.has(i) || top === undefined || !below(bones, i, top)) continue;
    // A bone that carries nothing, not even through the bones on it, moves nothing.
    if (!bones.some((b, k) => b.weight > 1e-6 && below(bones, k, i))) continue;
    out.set(id, i);
  }
  return out;
}

const along = (pts, L, s) => {
  for (let i = 1; i < pts.length; i++) if (s <= L[i] || i === pts.length - 1) return pts[i - 1].clone().lerp(pts[i], THREE.MathUtils.clamp((s - L[i - 1]) / Math.max(1e-9, L[i] - L[i - 1]), 0, 1));
  return pts[0].clone();
};
// ViceDynamics takes a bone in between only within 45 % of its piece's length from the middle, and all six or none.
const near = (p, a, b) => {
  const middle = a.clone().add(b).multiplyScalar(0.5);
  return middle.clone().add(p.sub(middle).clampLength(0, a.distanceTo(b) * 0.4));
};
const lengths = (pts) => pts.reduce((L, p, i) => (i ? [...L, L[i - 1] + p.distanceTo(pts[i - 1])] : [0]), []);

// Lays each part's line through the model's own bones, posed as they stand now, on to the end of its skin.
// parent: each source bone's parent. place(i): where bone i is. skin: [{ pos, bones(v, add) }], every mesh's points and what holds them.
// Returns { parts, partOf } with partOf[i] = the part that source bone i belongs to, or null.
export function layParts({ moving: chosen, parent, place, skin, body, report }) {
  const moving = new Map([...chosen].filter(([id]) => PART.get(id).kind !== "eye"));
  const root = new Map([...moving].map(([id, i]) => [i, id]));
  const partId = parent.map((_, i) => {
    for (let k = i; k >= 0; k = parent[k]) {
      if (root.has(k)) return root.get(k);
      if (body.has(k)) return null; // a mapped bone on it (nobody's arm grows on a tail, but a wrong pick can say so)
    }
    return null;
  });
  const points = new Map([...moving.keys()].map((id) => [id, []]));
  for (const { pos, holders } of skin)
    for (let v = 0; v < pos.length / 3; v++) {
      const sum = new Map();
      holders(v, (i, w) => partId[i] && sum.set(partId[i], (sum.get(partId[i]) || 0) + w));
      for (const [id, w] of sum) if (w > 0.5) points.get(id).push(new THREE.Vector3().fromArray(pos, v * 3));
    }
  const parts = new Map();
  for (const [id, first] of moving) {
    const def = PART.get(id), P = points.get(id), start = place(first);
    if (!P.length) {
      report.push({ level: "warn", text: `${def.label}: that bone holds no skin, so nothing moves` });
      continue;
    }
    // The line of bones that reaches furthest; side branches (fluff, fins) ride along on it.
    let end = first, far = 0;
    partId.forEach((p, i) => {
      if (p !== id) return;
      const d = place(i).distanceTo(start);
      if (d > far) (far = d), (end = i);
    });
    const chain = [];
    for (let k = end; k !== first; k = parent[k]) chain.unshift(k);
    // A bone that carries many strands (a whole mane): straight through the middle of them.
    const ends = def.kind === "tail" || def.kind === "ear" ? [] : partId.flatMap((p, i) => (p === id && !parent.includes(i) && place(i).distanceTo(start) > 0.6 * far ? [place(i)] : []));
    const middle = ends.length > 2 && ends.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(ends.length);
    const pts = [start, ...(middle && middle.distanceTo(start) > 0.3 * far ? [middle] : chain.map(place))].filter((p, i, a) => !i || p.distanceTo(a[i - 1]) > 1e-4);
    // On past the last bone to where its skin ends.
    const last = pts[pts.length - 1];
    if (pts.length > 1) {
      const dir = last.clone().sub(pts[pts.length - 2]).normalize();
      const beyond = P.map((p) => { const d = p.clone().sub(last), t = d.dot(dir); return [p, d.addScaledVector(dir, -t).length() < Math.max(0.05, t) ? t : 0]; });
      const reach = beyond.reduce((most, [, t]) => Math.max(most, t), 0);
      // The tip is the middle of the skin that lies furthest, so a tail that curves at its end keeps its curve.
      const end = beyond.filter(([, t]) => t > 0.93 * reach);
      if (reach > 0.01) pts.push(end.reduce((sum, [p]) => sum.add(p), new THREE.Vector3()).divideScalar(end.length));
    } else pts.push(P.reduce((a, b) => (b.distanceToSquared(start) > a.distanceToSquared(start) ? b : a)).clone());
    const L = lengths(pts), whole = L[L.length - 1];
    const least = def.kind === "tail" ? 0.2 : 0.05, most = def.kind === "tail" ? 3.5 : 1.5;
    if (!(whole > least && whole < most)) {
      report.push({ level: "warn", text: `${def.label}: ${(whole * 100).toFixed(0)} cm long, too ${whole < most ? "short" : "long"} to move` });
      continue;
    }
    const at = def.at.map((a) => a * whole), joints = at.map((s) => along(pts, L, s));
    parts.set(id, { def, pts, L, whole, at, joints, tip: along(pts, L, whole), from: place(first), halves: def.kind === "tail" ? HALVES.map((_, i) => near(along(pts, L, ((i + 0.5) / 6) * whole), joints[i], joints[i + 1] || joints[i].clone().multiplyScalar(2).sub(joints[i - 1]))) : null });
    report.push({ level: "info", text: `${def.label}: ${(whole * 100).toFixed(0)} cm, moves with ViceDynamics` });
  }
  return { parts, partOf: partId.map((id) => (id && parts.get(id)) || null) };
}

// Which of the part's joints hold a point: a soft step a third of the shorter piece either side of every joint.
export function partWeights(p, part, games, out, weight) {
  const spots = part.skinAt || part.at, soft = part.skinAt ? 2 : 3; // with the bones in between: a step over the whole half piece
  let best = Infinity, s = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i = 1; i < part.pts.length; i++) {
    a.subVectors(part.pts[i], part.pts[i - 1]);
    const t = THREE.MathUtils.clamp(b.subVectors(p, part.pts[i - 1]).dot(a) / Math.max(1e-12, a.lengthSq()), 0, 1);
    const d = b.addScaledVector(a, -t).lengthSq();
    if (d < best) (best = d), (s = part.L[i - 1] + t * (part.L[i] - part.L[i - 1]));
  }
  let w = spots.map((_, i) => (i ? 0 : 1));
  for (let i = 1; i < spots.length; i++) {
    const r = Math.min(spots[i] - spots[i - 1], (spots[i + 1] ?? part.whole) - spots[i]) / soft;
    const x = THREE.MathUtils.smoothstep(s, spots[i] - r, spots[i] + r);
    w = w.map((q) => q * (1 - x));
    w[i] += x;
  }
  w.forEach((q, i) => q > 1e-3 && out.push([games[i], weight * q]));
}

// What ViceDynamics has to know about this character, as the text file it reads. at: where the game's bones are now.
// Its axes are the skeleton file's: x to the character's left, y backwards, z up; metres.
export function settingsText({ parts, eyes, at, target, name, added }) {
  const more = added ? added(at) : "";
  if (!parts.size && !eyes && !more) return "";
  const rel = (p, from) => [p.x - from.x, -(p.z - from.z), p.y - from.y].map((x) => (Math.abs(x) < 5e-5 ? 0 : x).toFixed(4)).join(" ");
  const out = ["# Where this character's tail, ears, hair and eyes are, for ViceDynamics. Written by the importer when it was installed.",
    "# Lengths in metres: x to the character's left, y backwards, z up.",
    "version 1", `who ${target === "female" ? "lucia" : "jason"}`, `name ${String(name).replace(/[\r\n]+/g, " ").slice(0, 80)}`];
  for (const { def, joints, tip } of parts.values()) {
    if (def.kind !== "tail") {
      const head = at("SKEL_Head");
      out.push(`part ${def.kind} ${def.bones.length} ${def.tags.join(" ")}  ${[...joints, tip].map((p) => rel(p, head)).join("  ")}  ${def.down} ${def.side}`);
      continue;
    }
    // Hidden, it goes to a point in the hips.
    const hips = at("SKEL_Pelvis"), ahead = Math.hypot(joints[0].x - hips.x, joints[0].z - hips.z);
    out.push(`tail ${rel(joints[0], hips)}  ${rel(joints[5], hips)}  ${ahead.toFixed(4)} ${(hips.y - joints[0].y).toFixed(4)}`);
  }
  const way = (v) => [v.x, -v.z, v.y].map((x) => (Math.abs(x) < 5e-5 ? 0 : x).toFixed(4)).join(" ");
  for (const { role, at: spot, ways } of eyes ? eyes.bones : []) {
    const ball = MOVING.find((m) => m.role === role);
    out.push([ball ? `eye ${role} ${ball.tags[0]}` : `lids ${role} ${LIDS[role][1]}`, rel(spot, at("SKEL_Head")), ...ways.map(way)].join("  "));
  }
  return out.join("\n") + "\n" + more;
}
