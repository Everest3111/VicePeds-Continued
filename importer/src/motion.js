// A built-in test motion on the fitted game skeleton, to see how the model bends before exporting:
// arms up, elbows, marching, head and spine turns, fingers. Bends use the game bones' own axes.
import * as THREE from "three";
import { HALVES } from "./moving.js";
import { AddedChain, keepOff } from "./added.js";
import { TailChain, HairChain, smooth, hairShape, hairOf, tuneOf, normalSettings, math } from "./vicephysics.js";

const LOOP = 10;
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const LOCAL_Y = new THREE.Vector3(0, 1, 0);
const rad = THREE.MathUtils.degToRad;

// 0 outside [a, b], rising to 1 in the middle.
const bump = (t, a, b) => (t <= a || t >= b ? 0 : Math.sin((Math.PI * (t - a)) / (b - a)) ** 2);

// The plugin's axes are x to the side, y back, z up; here y is up and z forward.
const toObject = (v) => math.v3(v.x, -v.z, v.y), fromObject = (v) => new THREE.Vector3(v.x, v.z, -v.y);
const LIE = new THREE.Quaternion().setFromAxisAngle(X, Math.PI / 2), STAND = LIE.clone().invert();
const turnOf = (m) => { const q = new THREE.Quaternion(); m.decompose(new THREE.Vector3(), q, new THREE.Vector3()); q.premultiply(LIE); return math.q4(q.x, q.y, q.z, q.w); };
const fromTurn = (q) => new THREE.Quaternion(q.x, q.y, q.z, q.w).premultiply(STAND);
const PLAIN = { values: normalSettings("jason"), floaty: false };

export class TestMotion {
  // KIND: bend (every joint once), stand, walk or run (on the spot).
  constructor(fitted, kind = "bend", pace = 0, physics = () => PLAIN) {
    this.pace = pace;
    this.physics = physics;
    this.fitted = fitted;
    this.kind = kind;
    this.ground = fitted.root.position.y;
    this.time = 0;
    this.touched = [...fitted.bones.keys()].filter((n) => /^SKEL_/.test(n));
    // The tail, ears and hair sway a little, to see that they bend well. In the game ViceDynamics moves them. Their bones are
    // spare ones that hang here and there on the body, so each is put where the one before it carries it.
    fitted.root.updateMatrixWorld(true);
    const inRoot = (fitted.root.parent ? fitted.root.parent.matrixWorld : new THREE.Matrix4()).clone().invert(), at = (b) => inRoot.clone().multiply(b.matrixWorld);
    const hips = at(fitted.bones.get("SKEL_Pelvis")), head = at(fitted.bones.get("SKEL_Head")), object = (m) => ({ t: toObject(new THREE.Vector3().setFromMatrixPosition(m)), q: turnOf(m) });
    const [pelvis, skull] = [object(hips), object(head)], feet = ["L", "R"].map((s) => fitted.bones.get(`SKEL_${s}_Foot`)).filter(Boolean).map((b) => object(at(b)).t.z), low = Math.min(...feet);
    this.sway = [...(fitted.parts || new Map()).values()].map(({ def, tip, skinGames }) => {
      const six = def.bones.map((n) => fitted.bones.get(n)), more = skinGames ? HALVES.map((n) => fitted.bones.get(n)) : [], bones = [...six, ...more], rest = six.map((b) => object(at(b))), tail = def.kind === "tail", on = tail ? pelvis : skull, back = math.conj(on.q);
      const joint = rest.map(({ t, q }) => ({ q: math.norm(math.mul(back, q)), t: math.rot(back, math.sub(t, on.t)) })), last = joint.length - 1;
      const half = more.map((b) => object(at(b))).map(({ t, q }) => ({ q: math.norm(math.mul(back, q)), t: math.rot(back, math.sub(t, on.t)) }));
      return { kind: def.kind, half, chain: tail ? new TailChain(pelvis.q) : new HairChain(), bones: bones.map((b) => ({ b, p: b.position.clone(), q: b.quaternion.clone() })), flickAt: 0,
        shape: tail ? { joint, tip: math.sub(math.mulS(joint[last].t, 2), joint[last - 1].t), ground: low < pelvis.t.z - 0.5 ? low - 0.05 : -100 }
          : hairShape({ kind: def.kind, place: rest.map(({ t }) => math.sub(t, skull.t)), tip: math.sub(toObject(tip), skull.t), down: def.down, side: def.side, turns: joint.map((j) => j.q) }, skull.q) };
    });
    // The added parts, each against the bone it hangs on (added.js).
    const spot = (n) => object(at(fitted.bones.get(n))), against = (on, p) => math.rot(math.conj(on.q), math.sub(p, on.t));
    const around = (fitted.extra?.around || []).map(({ anchor, a, b, radius }) => ({ anchor, a: toObject(a), b: toObject(b), radius }));
    this.around = around.map((o) => { const on = spot(o.anchor); return { anchor: o.anchor, a: against(on, o.a), b: against(on, o.b) }; });
    this.extra = (fitted.extra?.chains || []).map(({ group, anchor, bones, joints, tip }) => {
      const on = spot(anchor), mine = bones.map(([n]) => fitted.bones.get(n)), rest = mine.map((b) => object(at(b))), ends = [...joints.slice(1), tip].map(toObject);
      return { group, anchor, chain: new AddedChain(), bones: mine.map((b) => ({ b, p: b.position.clone(), q: b.quaternion.clone() })),
        shape: { joint: rest.map(({ t, q }) => ({ q: math.norm(math.mul(math.conj(on.q), q)), t: against(on, t) })), tip: against(on, toObject(tip)), keepOff: keepOff(ends, around) } };
    });
    this.skull = skull.q;
    // The eyes: each bone's place on the head, and how far it goes, as the head sees it.
    const headBack = head.clone().invert(), flat = new THREE.Matrix3().setFromMatrix4(headBack);
    this.eyes = (fitted.eyes || []).map(({ role, name, ways }) => {
      const b = fitted.bones.get(name);
      return { role, b, p: b.position.clone(), q: b.quaternion.clone(), on: headBack.clone().multiply(at(b)), ways: ways.map((w) => w.clone().applyMatrix3(flat)), up: new THREE.Vector3(0, 1, 0).applyMatrix3(flat).normalize(), side: new THREE.Vector3(1, 0, 0).applyMatrix3(flat).normalize() };
    });
    // The face: the jaw turns, the others slide (faces.js). show: { id, t }, an expression to try out.
    const deep = ({ name }) => { let n = 0; for (let b = fitted.bones.get(name); b; b = b.parent) n++; return n; }; // a bone before those that hang on it
    this.face = [...(fitted.face?.jaw ? [{ name: "FB_Jaw" }] : []), ...(fitted.face?.bones || [])].sort((a, b) => deep(a) - deep(b)).map(({ name, ways }) => {
      const b = fitted.bones.get(name);
      return { b, p: b.position.clone(), q: b.quaternion.clone(), on: headBack.clone().multiply(at(b)), ways: ways && new Map([...ways].map(([id, w]) => [id, w.clone().applyMatrix3(flat)])), side: new THREE.Vector3(1, 0, 0).applyMatrix3(flat).normalize() };
    });
    this.speed = 0;
    this.clock = 0;
  }

  // The tail, ears and hair as ViceDynamics moves them in the game (vicephysics.js), on a body that goes PACE metres a second.
  swing(dt, pace = 0) {
    this.eyeTime = (this.eyeTime || 0) + dt;
    this.act(dt); // before the eyes: two of the lids' bones hang on the face's
    this.look();
    if (!this.sway.length && !this.extra.length) return;
    const { values, floaty, world = false, level = 0 } = this.physics(), root = this.fitted.root, over = root.parent ? root.parent.matrixWorld : new THREE.Matrix4(), inside = over.clone().invert(), jobs = [];
    const now = (n) => { const m = inside.clone().multiply(this.fitted.bones.get(n).matrixWorld); return { t: toObject(new THREE.Vector3().setFromMatrixPosition(m)), q: turnOf(m) }; };
    const hips = now("SKEL_Pelvis"), head = now("SKEL_Head"), was = this.speed;
    this.speed += (pace - this.speed) * (1 - Math.exp(-dt * 5));
    this.clock += dt;
    // The body faces away from its tail: forward is -y.
    const step = { dt, turn: 0, pace: this.speed, speedUp: math.v3(0, was - this.speed, 0), speed: math.v3(0, -this.speed, 0) }, wind = 0.22 + 0.78 * Math.max(0, Math.min(1, (this.speed - 9) / 6));
    for (const part of this.sway) {
      let out;
      if (part.kind === "tail") out = part.chain.step(part.shape, { ...step, hips, tune: { ...tuneOf(values, floaty), world, level } });
      else {
        let flick = 0;
        const often = part.kind === "ear" ? values["Ear Flicks"] / 100 : 0;
        if (often > 0 && this.clock >= part.flickAt) (flick = part.flickAt ? 1 : 0), (part.flickAt = this.clock + (4 + Math.random() * 8) / often);
        out = part.chain.step(part.shape, { ...step, head, upright: this.skull, speed: math.mulS(step.speed, wind), flick, ...hairOf(values, part.kind, floaty) });
      }
      if (part.half.length) out = smooth(part.shape.joint, part.shape.tip, part.half, out);
      part.bones.forEach(({ b }, i) => jobs.push({ b, to: over.clone().multiply(new THREE.Matrix4().compose(fromObject(out[i].t), fromTurn(out[i].q), new THREE.Vector3(1, 1, 1))) }));
    }
    const body = this.around.map(({ anchor, a, b }) => { const on = now(anchor); return { a: math.add(on.t, math.rot(on.q, a)), b: math.add(on.t, math.rot(on.q, b)) }; });
    for (const part of this.extra) {
      const g = this.fitted.extra.groups[part.group], out = part.chain.step(part.shape, { anchor: now(part.anchor), dt, turn: 0, speed: step.speed, values: g.values, body });
      part.bones.forEach(({ b }, i) => jobs.push({ b, to: over.clone().multiply(new THREE.Matrix4().compose(fromObject(out[i].t), fromTurn(out[i].q), new THREE.Vector3(1, 1, 1))) }));
    }
    const depth = (b) => (b.parent ? 1 + depth(b.parent) : 0), m = new THREE.Matrix4();
    for (const { b, to } of jobs.sort((x, y) => depth(x.b) - depth(y.b))) {
      m.copy(b.parent.matrixWorld).invert().multiply(to).decompose(b.position, b.quaternion, new THREE.Vector3());
      b.updateMatrixWorld(true);
    }
  }

  // Tries an expression out for three seconds: in, held, out. Talking opens the jaw a few times, as far as the model's own shape does.
  act(dt) {
    if (!this.face.length) return;
    const s = this.show;
    if (s) (s.t += dt) > 3 && (this.show = null);
    const much = this.show ? THREE.MathUtils.smoothstep(s.t, 0, 0.4) * (1 - THREE.MathUtils.smoothstep(s.t, 2.5, 3)) : 0, head = this.fitted.bones.get("SKEL_Head").matrixWorld, m = new THREE.Matrix4();
    this.faceShut = much * (this.fitted.face.shut.get(s?.id) || 0);
    for (const f of this.face) {
      const p = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3(), way = f.ways && much ? f.ways.get(s.id) : null;
      f.on.decompose(p, turn, size);
      if (way) p.addScaledVector(way, much);
      if (!f.ways && much && s.id === "talk") turn.premultiply(new THREE.Quaternion().setFromAxisAngle(f.side, much * 0.5 * (this.fitted.face.turn || 0.25) * (1 - Math.cos(s.t * 14))));
      m.compose(p, turn, size).premultiply(head).premultiply(f.b.parent.matrixWorld.clone().invert()).decompose(f.b.position, f.b.quaternion, size);
      f.b.updateMatrixWorld(true);
    }
  }

  // A blink every three seconds; in between the eyes look left, ahead, right, ahead, up and down.
  look() {
    if (!this.eyes.length) return;
    const t = this.eyeTime, c = t % 3, shut = Math.max(this.faceShut || 0, c < 0.09 ? c / 0.09 : c < 0.14 ? 1 : c < 0.3 ? 1 - (c - 0.14) / 0.16 : 0);
    const spots = [[1, 0], [0, 0], [-1, 0], [0, 0], [0, 1], [0, -1]], n = Math.floor(t / 1.5), k = THREE.MathUtils.smoothstep(t % 1.5, 0, 0.12);
    const [a, b] = [spots[(n + 5) % 6], spots[n % 6]], x = a[0] + (b[0] - a[0]) * k, y = a[1] + (b[1] - a[1]) * k;
    const head = this.fitted.bones.get("SKEL_Head").matrixWorld, m = new THREE.Matrix4(), way = new THREE.Vector3(), q = new THREE.Quaternion();
    for (const e of this.eyes) {
      way.set(0, 0, 0), q.identity();
      if (e.role === "left" || e.role === "right") q.setFromAxisAngle(e.up, x * 0.314).multiply(new THREE.Quaternion().setFromAxisAngle(e.side, -y * 0.209));
      else if (e.role === "along") way.addScaledVector(e.ways[x > 0 ? 0 : 1], Math.abs(x)).addScaledVector(e.ways[y > 0 ? 2 : 3], Math.abs(y)).multiplyScalar(1 - shut);
      else way.copy(e.ways[0]).multiplyScalar(shut);
      const p = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3();
      e.on.decompose(p, turn, size);
      m.compose(p.add(way), q.multiply(turn), size).premultiply(head).premultiply(e.b.parent.matrixWorld.clone().invert()).decompose(e.b.position, e.b.quaternion, size);
      e.b.updateMatrixWorld(true);
    }
  }

  rest() {
    for (const { b, p, q } of [...this.eyes, ...this.face]) b.position.copy(p), b.quaternion.copy(q);
    for (const n of this.touched) this.fitted.bones.get(n).quaternion.copy(this.fitted.restLocal.get(n));
    for (const { bones } of [...this.sway, ...this.extra]) for (const { b, p, q } of bones) b.position.copy(p), b.quaternion.copy(q);
    this.fitted.root.position.y = this.ground;
    this.fitted.root.updateMatrixWorld(true);
  }

  turnWorld(name, axis, angle) {
    const b = this.fitted.bones.get(name);
    if (!b || !angle) return;
    const wq = b.getWorldQuaternion(new THREE.Quaternion());
    const pq = b.parent.getWorldQuaternion(new THREE.Quaternion());
    const q = new THREE.Quaternion().setFromAxisAngle(axis, angle).multiply(wq);
    b.quaternion.copy(pq.invert().multiply(q));
    b.updateMatrixWorld(true);
  }

  turnLocal(name, axis, angle) {
    const b = this.fitted.bones.get(name);
    if (!b || !angle) return;
    b.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(axis, angle));
    b.updateMatrixWorld(true);
  }

  // Bends one leg so that its ankle comes to AT, the knee forward, and tips the foot by PITCH.
  leg(side, at, pitch) {
    const [thigh, calf, foot] = ["Thigh", "Calf", "Foot"].map((n) => this.fitted.bones.get(`SKEL_${side}_${n}`));
    const p = (b) => b.getWorldPosition(new THREE.Vector3()), flat = foot.getWorldQuaternion(new THREE.Quaternion());
    const hip = p(thigh), a = p(calf).distanceTo(hip), b = p(foot).distanceTo(p(calf)), way = at.clone().sub(hip), d = Math.min(way.length(), (a + b) * 0.998);
    way.normalize();
    const knee = way.clone().multiplyScalar((a * a - b * b + d * d) / (2 * d)), bend = Math.sqrt(Math.max(0, a * a - knee.lengthSq()));
    knee.add(hip).addScaledVector(new THREE.Vector3(0, 0, 1).addScaledVector(way, -way.z).normalize(), bend);
    const aim = (bone, from, to, goal) => {
      const q = new THREE.Quaternion().setFromUnitVectors(to.sub(from).normalize(), goal.clone().sub(from).normalize()).multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
      this.setWorld(bone, q);
    };
    aim(thigh, hip, p(calf), knee);
    aim(calf, p(calf), p(foot), hip.clone().addScaledVector(way, d));
    this.setWorld(foot, new THREE.Quaternion().setFromAxisAngle(X, pitch).multiply(flat));
  }

  setWorld(bone, q) {
    bone.quaternion.copy(bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q));
    bone.updateMatrixWorld(true);
  }

  // Standing, walking and running. How far things swing, in degrees; pace: steps of one leg a second.
  stride(t) {
    const run = this.kind === "run" || this.kind === "sprint", go = this.kind !== "stand", w = Math.PI * 2 * (this.kind === "sprint" ? 1.75 : run ? 1.45 : 0.95);
    const size = (this.fitted.bones.get("SKEL_Pelvis").getWorldPosition(new THREE.Vector3()).y - this.fitted.bones.get("SKEL_L_Foot").getWorldPosition(new THREE.Vector3()).y) / 0.96;
    const ankle = Object.fromEntries(["L", "R"].map((s) => [s, this.fitted.bones.get(`SKEL_${s}_Foot`).getWorldPosition(new THREE.Vector3())]));
    // The hips stay nearly level: a little lower than standing, and up and down by a few centimetres.
    if (go) this.fitted.root.position.y += (run ? -0.055 + 0.022 * Math.cos(2 * w * t - 2.4) : -0.032 + 0.011 * Math.cos(2 * w * t - 1.2)) * size;
    this.fitted.root.updateMatrixWorld(true);
    const breath = Math.sin(Math.PI * 2 * t * (run ? 0.9 : 0.28));
    // Running leans forward from the hips, walking hardly; the head keeps looking ahead.
    const lean = rad(this.kind === "sprint" ? 26 : run ? 19 : go ? 4 : 0);
    this.turnWorld("SKEL_Pelvis", X, lean * 0.45);
    this.turnWorld("SKEL_Spine0", X, lean * 0.6);
    this.turnWorld("SKEL_Spine1", X, lean * 0.4 + breath * rad(0.6));
    this.turnWorld("SKEL_Neck0", X, -lean * 0.35);
    this.turnWorld("SKEL_Head", X, -lean * 0.45);
    this.turnWorld("SKEL_Spine3", X, breath * rad(1.2));
    if (!go) this.turnWorld("SKEL_Head", Y, Math.sin(t * 0.9) * rad(9));
    for (const [side, sign, turn] of [["L", 1, 0], ["R", -1, Math.PI]]) {
      const p = w * t + turn;
      this.turnWorld(`SKEL_${side}_UpperArm`, Z, -sign * rad(run ? 30 : 36));
      if (go) {
        // The foot: on the ground it goes straight back under the body, then it is lifted forward again.
        const u = (p / (Math.PI * 2)) % 1, on = run ? 0.4 : 0.62, long = (run ? 0.5 : 0.52) * size, at = ankle[side].clone();
        at.z -= (run ? 0.07 : 0.01) * size;
        let pitch;
        if (u < on) {
          const k = u / on;
          at.z += long * (0.5 - k);
          pitch = Math.max(0, k - 0.7) * rad(run ? 70 : 60) - Math.max(0, 0.18 - k) * rad(run ? 30 : 75);
          at.y += Math.max(0, k - 0.7) * 0.2 * size;
        } else {
          const k = (u - on) / (1 - on), soft = k * k * (3 - 2 * k), up = Math.sin(Math.PI * k);
          at.z += long * (soft - 0.5) - (run ? 0.16 : 0.03) * size * Math.sin(Math.PI * Math.min(1, k * 1.7)) + (run ? 0.12 : 0.02) * size * Math.sin(Math.PI * Math.max(0, k * 1.7 - 0.7));
          at.y += (run ? 0.3 : 0.09) * size * up + 0.06 * size * (1 - k) ** 3;
          pitch = THREE.MathUtils.lerp(rad(run ? 21 : 18), -rad(run ? 5.4 : 13.5), soft) + up * rad(run ? 32 : 14);
        }
        this.leg(side, at, pitch);
        this.turnWorld(`SKEL_${side}_UpperArm`, X, Math.cos(p - 0.2) * rad(run ? 38 : 22));
      }
      this.turnLocal(`SKEL_${side}_Forearm`, LOCAL_Y, rad(run ? 62 : go ? 10 : 2) - (go ? Math.cos(p) * rad(8) : 0));
      for (let f = 1; f <= 4; f++) for (let j = 1; j <= 3; j++) this.turnLocal(`SKEL_${side}_Finger${f}${j}`, LOCAL_Y, -rad(run ? 38 : 10));
    }
    if (go) {
      const twist = Math.cos(w * t) * rad(run ? 9 : 5);
      this.turnWorld("SKEL_Spine3", Y, twist);
      this.turnWorld("SKEL_Neck0", Y, -twist);
    }
    this.fitted.root.updateMatrixWorld(true);
  }

  // Only the tail, ears and hair, over whatever else moves the body.
  overlay(dt) {
    this.fitted.root.updateMatrixWorld(true);
    this.swing(dt, this.pace);
  }

  update(dt) {
    this.time = this.kind === "bend" ? (this.time + dt) % LOOP : this.time + dt;
    const t = this.time;
    this.rest();
    if (this.kind !== "bend") {
      this.stride(t);
      return this.swing(dt, { stand: 0, walk: 1.4, run: 3.8, sprint: 6 }[this.kind]);
    }
    const raise = bump(t, 0, 2.5) * rad(75);
    this.turnWorld("SKEL_L_UpperArm", Z, raise);
    this.turnWorld("SKEL_R_UpperArm", Z, -raise);
    const elbow = bump(t, 2.5, 5) * rad(100);
    this.turnLocal("SKEL_L_Forearm", LOCAL_Y, elbow);
    this.turnLocal("SKEL_R_Forearm", LOCAL_Y, elbow);
    for (const [side, a, b] of [["L", 5, 6.25], ["R", 6.25, 7.5]]) {
      const lift = bump(t, a, b);
      this.turnWorld(`SKEL_${side}_Thigh`, X, -lift * rad(70));
      this.turnWorld(`SKEL_${side}_Calf`, X, lift * rad(95));
    }
    const look = Math.sin((Math.PI * 2 * (t - 7.5)) / 2.5) * bump(t, 7.5, 10);
    this.turnWorld("SKEL_Spine3", Y, look * rad(20));
    this.turnWorld("SKEL_Head", Y, look * rad(35));
    const curl = bump(t, 7.5, 10) * rad(60);
    for (const s of ["L", "R"]) {
      for (const n of ["01", "02"]) this.turnLocal(`SKEL_${s}_Finger${n}`, LOCAL_Y, -curl * 0.6);
      for (let f = 1; f <= 4; f++) for (let j = 1; j <= 3; j++) this.turnLocal(`SKEL_${s}_Finger${f}${j}`, LOCAL_Y, -curl);
    }
    this.swing(dt, 0);
  }
}
