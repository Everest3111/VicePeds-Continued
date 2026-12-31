// Eyes that look around and blink, for ViceDynamics. The game can't use a model's blend shapes, so the eyeballs and the lids
// hang on spare bones of the head: the eyeballs' turn, the lids' slide. How much of a point goes with the lids is read from
// the model's own "eyes closed" shape, and how they follow the look from its eyeLook shapes, if it has them.
import * as THREE from "three";

export const LIDS = { down: ["FB_Teeth_L_Canine01_Top", "F3C2"], up: ["FB_Teeth_R_Canine01_Top", "EA62"], along: ["FB_Teeth_L_Incisor11_Top", "04BA"] };
export const NO_BLINK = "none";
const LID = 0.6, LOOK = 0.4; // a point's shares add up to 1 at most, so the bones go further
const CLOSED = [["eyeclosedleft", "eyeclosedright"], ["eyeblinkleft", "eyeblinkright"], ["blinkleft", "blinkright"], ["blinkl", "blinkr"], ["eyesclosed"], ["eyeclosed"], ["eyesblink"], ["eyeblink"], ["vrcblink"], ["vrcvblink"], ["blink"], ["eyesclose"], ["eyeclose"], ["closeeyes"], ["fclalleyeclose"], ["fcleyeclose"]];
const LOOKS = [["eyelookoutleft", "eyelookinright"], ["eyelookinleft", "eyelookoutright"], ["eyelookupleft", "eyelookupright"], ["eyelookdownleft", "eyelookdownright"]]; // left, right, up, down
const plain = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, "");

export function shapeNames(src) {
  const all = new Set();
  for (const m of src.meshes) for (const n of Object.keys(m.morphTargetDictionary || {})) all.add(n);
  return [...all];
}
// A shape's name as it is, or without what an exporter put before it ("Face.blink", "blendShape1.blink").
function pick(names, want) {
  const at = (w) => names.find((n) => plain(n) === w) ?? names.find((n) => plain(n.split(".").pop()) === w);
  const found = want.map(at);
  return found.every((n) => n !== undefined) ? found : null;
}
// The shapes that shut both eyes. CHOICE: "" finds them by name, "none" is no blinking, or a shape's name.
export function blinkShapes(src, choice = "") {
  const names = shapeNames(src);
  if (choice === NO_BLINK) return [];
  if (choice) return names.includes(choice) ? [choice] : [];
  for (const want of CLOSED) {
    const found = pick(names, want);
    if (found) return found;
  }
  return [];
}

// SRC posed as it stands now. BALLS: { left, right }: source bones of the eyeballs or undefined. PLACE(i): where a source bone is.
// DELTAS(mesh, names): how far the named shapes move each point, as they stand now: Map point -> [Vector3 or undefined for each name].
// HOLDS(mesh, v, bone): how much of a point hangs on a source bone.
// Returns null, or { bones: [{ role, at, ways }], shares: Map mesh -> Map point -> { role: share } }.
export function layEyes({ src, balls, choice, place, deltas, holds, report }) {
  const names = shapeNames(src), shut = blinkShapes(src, choice), looks = LOOKS.map((w) => pick(names, w) || []);
  const bones = [], shares = new Map(), share = (mesh, v) => {
    if (!shares.has(mesh)) shares.set(mesh, new Map());
    const m = shares.get(mesh);
    if (!m.has(v)) m.set(v, {});
    return m.get(v);
  };
  const ball = new Map(); // mesh -> how much of each point is eyeball
  for (const role of ["left", "right"]) {
    if (balls[role] === undefined) continue;
    let held = 0;
    for (const mesh of src.meshes) {
      if (!mesh.isSkinnedMesh) continue;
      const n = mesh.geometry.attributes.position.count;
      for (let v = 0; v < n; v++) {
        const w = holds(mesh, v, balls[role]);
        if (!(w > 1e-3)) continue;
        if (!ball.has(mesh)) ball.set(mesh, new Float32Array(n));
        ball.get(mesh)[v] += w;
        share(mesh, v)[role] = w;
        held++;
      }
    }
    if (held) bones.push({ role, at: place(balls[role]).clone(), ways: [] });
    else report.push({ level: "warn", text: `${role === "left" ? "Left" : "Right"} eye: that bone holds no skin, so it doesn't turn` });
  }
  const points = [];
  const all = [...shut, ...(shut.length ? looks.flat() : [])];
  if (shut.length) for (const mesh of src.meshes) {
    if (!all.some((n) => mesh.morphTargetDictionary?.[n] !== undefined)) continue;
    const own = ball.get(mesh);
    for (const [v, d] of deltas(mesh, all)) {
      if (own && own[v] > 0) continue; // an eyeball only turns
      const sum = (list) => list.reduce((s, n) => { const x = d[all.indexOf(n)]; return x ? s.add(x) : s; }, new THREE.Vector3());
      points.push({ mesh, v, shut: sum(shut), looks: looks.map(sum) });
    }
  }
  // The one way that a group of points goes: every point gets the share of it that it makes.
  const line = (group) => {
    let u = group.reduce((s, p) => s.addScaledVector(p.shut, p.shut.length()), new THREE.Vector3());
    if (!group.length || u.length() < 1e-12) return null;
    for (let k = 0; k < 40; k++) (u.normalize()), (u = group.reduce((s, p) => s.addScaledVector(p.shut, p.shut.dot(u)), new THREE.Vector3()));
    u.normalize();
    const most = group.reduce((m, p) => Math.max(m, p.shut.dot(u)), 0);
    return { way: u.multiplyScalar(most), of: (p) => Math.max(0, p.shut.dot(u)) / (most * most) };
  };
  const moved = points.filter((p) => p.shut.length() > 2e-4), far = moved.reduce((m, p) => Math.max(m, p.shut.length()), 0);
  if (shut.length && !(far > 0.002 && far < 0.12)) report.push({ level: "warn", text: `Blinking: "${shut[0]}" ${far > 0.002 ? "moves more than eyelids" : "hardly moves anything"}, so the eyes stay open. Choose another shape on the right` });
  else if (shut.length) {
    const sides = { down: line(moved.filter((p) => p.shut.y < 0)), up: line(moved.filter((p) => p.shut.y >= 0)) };
    const middle = bones.length ? bones.reduce((s, b) => s.add(b.at), new THREE.Vector3()).divideScalar(bones.length) : place("head").clone();
    for (const [role, lift] of [["down", 0.02], ["up", -0.02]]) {
      const l = sides[role];
      if (!l || l.way.length() < 1e-3) continue;
      for (const p of moved) if (p.shut.y < 0 === (role === "down")) {
        const w = LID * Math.min(1, l.of(p));
        if (w > 1e-3) share(p.mesh, p.v)[role] = w;
      }
      bones.push({ role, at: middle.clone().add(new THREE.Vector3(0, lift, 0)), ways: [l.way.clone().divideScalar(LID)] });
    }
    // The lids going along with the look: one share for all four ways, and how far each way goes with it.
    const most = looks.map((_, k) => points.reduce((m, p) => Math.max(m, p.looks[k].length()), 0));
    if (bones.some((b) => b.role === "left" || b.role === "right") && most.every((m) => m > 1e-4 && m < 0.05)) {
      for (const p of points) p.go = p.looks.reduce((s, d, k) => s + d.length() / most[k], 0) / 4;
      const top = points.reduce((m, p) => Math.max(m, p.go), 0), sum = points.reduce((s, p) => s + (p.go /= top) ** 2, 0);
      for (const p of points) if (LOOK * p.go > 1e-3) share(p.mesh, p.v).along = LOOK * p.go;
      bones.push({ role: "along", at: middle, ways: looks.map((_, k) => points.reduce((s, p) => s.addScaledVector(p.looks[k], p.go), new THREE.Vector3()).divideScalar(sum * LOOK)) });
    }
  }
  if (!bones.length) return null;
  const has = (r) => bones.some((b) => b.role === r), turn = has("left") || has("right"), lids = has("down") || has("up");
  report.push({ level: "info", text: `Eyes: ${[turn && "look around", lids && `blink ("${shut[0]}")`].filter(Boolean).join(" and ")} with ViceDynamics` });
  if (!lids && choice !== NO_BLINK && !shut.length) report.push({ level: "info", text: "Blinking: no shape that shuts the eyes found by its name. Choose one on the right, if the model has one" });
  return { bones, shares };
}
