// How ViceDynamics moves the tail, ears and hair in the game, for the test motion: the same workings as the plugin's
// tail.h and hair.h with its settings as they come, for somebody on foot and dry. Not here: water, vehicles and ragdoll. test-vicephysics.mjs holds it against the plugin's own code.
// Axes as in the plugin: x to the side, y back, z up; metres and seconds.
const v3 = (x, y, z) => ({ x, y, z });
const add = (a, b) => v3(a.x + b.x, a.y + b.y, a.z + b.z), sub = (a, b) => v3(a.x - b.x, a.y - b.y, a.z - b.z), mulS = (a, k) => v3(a.x * k, a.y * k, a.z * k);
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z, cross = (a, b) => v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x), len = (a) => Math.sqrt(dot(a, a));
const q4 = (x, y, z, w) => ({ x, y, z, w });
const mul = (a, b) => q4(a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y, a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x, a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w, a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z);
const conj = (q) => q4(-q.x, -q.y, -q.z, q.w);
const norm = (q) => { const l = Math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w); return l > 1e-9 ? q4(q.x / l, q.y / l, q.z / l, q.w / l) : q4(0, 0, 0, 1); };
const rot = (q, v) => { const u = v3(q.x, q.y, q.z), t = mulS(cross(u, v), 2); return add(add(v, mulS(t, q.w)), cross(u, t)); };
const arc = (a, b) => { // the turn that brings a's direction to b's
  if (len(a) < 1e-6 || len(b) < 1e-6) return q4(0, 0, 0, 1);
  a = mulS(a, 1 / len(a)); b = mulS(b, 1 / len(b));
  const c = cross(a, b), d = dot(a, b);
  return d < -0.9999 ? q4(1, 0, 0, 0) : norm(q4(c.x, c.y, c.z, 1 + d));
};
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), PI = 3.14159265, TWO = 6.2831853;
// The six bones in between, as the plugin's smooth() (tail.h) turns them. REST and HALF: the six joints and the six in between,
// against the hips; TIP: the tail's end; OUT: the six as step() made them. Returns all twelve, the six first.
export function smooth(rest, tip, half, out) {
  const n = rest.length, one = q4(0, 0, 0, 1), end = (i) => (i + 1 < n ? rest[i + 1].t : tip), turn = out.map((o, i) => norm(mul(o.q, conj(rest[i].q))));
  const between = (a, b, k) => {
    const s = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -1 : 1;
    return norm(q4(a.x + (b.x * s - a.x) * k, a.y + (b.y * s - a.y) * k, a.z + (b.z * s - a.z) * k, a.w + (b.w * s - a.w) * k));
  };
  const line = rest.map((r, i) => { const d = sub(end(i), r.t); return mulS(d, 1 / Math.max(len(d), 1e-5)); }), way = line.map((l, i) => rot(turn[i], l));
  const left = rest.map((_, i) => {
    let now = 0, was = 0;
    for (let e = Math.max(1, i); e <= i + 1 && e < n; e++) {
      const a = cross(line[e - 1], line[e]), b = rot(conj(turn[i]), cross(way[e - 1], way[e]));
      (now += dot(a, b)), (was += dot(a, a));
    }
    return was < 1e-3 ? 1 : Math.max(0, Math.min(1, now / was));
  });
  const straighten = (by, piece, along, keep) => { const bend = arc(along, piece); return norm(mul(by, mul(between(one, bend, keep), conj(bend)))); };
  const mean = (a, b) => add(mulS(a, 0.75), mulS(b, 0.25)), all = [];
  let at = out[0].t;
  for (let i = 0; i < n; i++) {
    const a = sub(half[i].t, rest[i].t), b = sub(end(i), half[i].t);
    const first = straighten(i ? between(turn[i], turn[i - 1], 0.25) : turn[0], a, i ? mean(line[i], line[i - 1]) : line[i], left[i]);
    const second = straighten(i + 1 < n ? between(turn[i], turn[i + 1], 0.25) : turn[i], b, i + 1 < n ? mean(line[i], line[i + 1]) : line[i], left[i]);
    all[i] = { q: norm(mul(first, rest[i].q)), t: at };
    at = add(at, rot(first, a));
    all[n + i] = { q: norm(mul(second, half[i].q)), t: at };
    at = add(at, rot(second, b));
  }
  return all;
}
export const math = { v3, q4, add, sub, mulS, dot, cross, len, mul, conj, norm, rot, arc };

const N = 6;
const kFirst = 16, kLast = 9, kDamp = 0.45, kHold = 0.45, kTurn = 0.9, kSide = 0.55, kSideHold = 0.08, kSideDamp = 0.42, kPush = 0.45, kCalm = 0.3, kRoot = 0.8, kSway = 0.05;
const kSpinLow = 1.2, kSpinHigh = 3.2, kSlackSide = 1.6, kSlackUp = 0.5, kSlackOff = 1.6, STEP = 1 / 240;
const kBeat = 1 / 60, kPull = 0.35, kKeep = 0.35, kAlong = 0.2, kWorldBend = 0.785, kWorldTip = 0.8; // a new character's tail
// The settings of the game's menu (F4, Addons, ViceDynamics): label, range and what they start with, as in the plugin
// (main.cpp, kSetting). idle: nothing to see of it in the test motion. Jason's hair is called his mane there.
export const SETTINGS = [
  ["tail", "Stiffness", 50, 200, 5, 100, "How strongly the tail is pulled back to its shape. Low: soft and heavy. High: firm and quick."],
  ["tail", "Side Swing", 50, 200, 5, 150, "How loosely it swings left and right when you turn."],
  ["tail", "Settle Speed", 60, 250, 5, 120, "How soon it stops swinging. Low: swings on for long. High: it only drifts back."],
  ["tail", "Idle Sway", 0, 300, 10, 100, "How much it sways by itself on land. 0: not at all."],
  ["tail", "Walking Sway", 0, 100, 5, 25, "How much of your hips' swaying in a walk is passed on to the tail."],
  ["tail", "Maximum Bend", 15, 60, 1, 60, "How far each of the six joints may bend.", " deg"],
  ["tail", "Turn Looseness", 0, 200, 10, 100, "How far it is left behind when you turn, and with Floaty Motion also when you run. 0: hardly."],
  ["tail", "Swimming Looseness", 50, 200, 5, 100, "How loose it is and how wide it sweeps in water. Only in the game."],
  ["tail", "Tail in the Wind", 0, 300, 10, 100, "How much the wind of a ride lifts it, on bikes and boats. Only in the game."],
  ["ear", "Ear Movement", 0, 200, 10, 100, "How loose the ears are. 0: they stand still."],
  ["ear", "Ear Stiffness", 50, 200, 5, 150, "How strongly they are pulled back upright. Low: floppy. High: firm."],
  ["ear", "Ear Settle Speed", 50, 250, 10, 100, "How soon the ears stop swinging."],
  ["ear", "Ear Maximum Bend", 30, 150, 5, 100, "How far they may swing out."],
  ["ear", "Ears in the Wind", 0, 300, 10, 100, "How much they blow back when you move fast. 0: not at all."],
  ["ear", "Ear Bounce", 0, 200, 10, 100, "How much they bob with every step. 0: hardly at all."],
  ["ear", "Ear Flicks", 0, 300, 25, 0, "How often an ear flicks by itself. 0: never."],
  ["hair", "Hair Movement", 0, 200, 10, 100, "How loose it is. 0: it stays still."],
  ["hair", "Front Hair Movement", 0, 200, 10, 100, "The same for the front hair alone. 0: it stays still."],
  ["hair", "Hair Stiffness", 50, 200, 5, 100, "How strongly it is pulled back to its shape. Low: soft. High: firm."],
  ["hair", "Hair Settle Speed", 50, 250, 10, 100, "How soon it stops swinging."],
  ["hair", "Hair Maximum Bend", 30, 100, 5, 100, "How far it may swing out."],
  ["hair", "Hair in the Wind", 0, 300, 10, 100, "How much it blows back when you move fast. 0: not at all."],
  ["hair", "Hair Bounce", 0, 200, 10, 50, "How much it bobs with every step. 0: hardly at all."],
].map(([part, label, low, high, step, normal, what, unit]) => ({ part, label, low, high, step, normal, what, unit: unit || "%" }));
export const normalOf = (who, s) => (who === "lucia" && s.label === "Hair Bounce" ? 30 : s.normal);
export const normalSettings = (who) => Object.fromEntries(SETTINGS.map((s) => [s.label, normalOf(who, s)]));
// The name a setting has in the mod's file: its page and its label there.
export function keyOf(who, s) {
  if (who === "custom") return `Custom Characters' ${s.part === "tail" ? "Tail" : "Ears, Hair and Mane"}/${s.label}`;
  const his = who === "jason", page = s.part === "tail" ? (his ? "Jason's Tail" : "Lucia's Tail") : his ? "Jason's Ears and Mane" : "Lucia's Ears and Hair";
  return `${page}/${his && s.part === "hair" && s.label !== "Front Hair Movement" ? s.label.replace("Hair", "Mane") : s.label}`;
}
export const FLOATY = "ViceDynamics/Floaty Motion";
// VALUES by label -> what the chains below take.
export function tuneOf(values, floaty) {
  const v = (label) => values[label] / 100;
  return { stiff: v("Stiffness"), swing: v("Side Swing"), settle: v("Settle Speed"), idle: v("Idle Sway"), hipSway: v("Walking Sway"), bend: values["Maximum Bend"] === 60 ? 0.75 : values["Maximum Bend"] / 57.29578, loosen: v("Turn Looseness"), floaty };
}
export function hairOf(values, kind, floaty) {
  const v = (label) => values[label] / 100, ear = kind === "ear";
  const of = ear ? { loose: v("Ear Movement"), settle: v("Ear Settle Speed"), bend: v("Ear Maximum Bend"), wind: v("Ears in the Wind"), bounce: v("Ear Bounce"), stiff: v("Ear Stiffness") }
    : { loose: v(kind === "lock" ? "Front Hair Movement" : "Hair Movement"), settle: v("Hair Settle Speed"), bend: v("Hair Maximum Bend"), wind: v("Hair in the Wind"), bounce: v("Hair Bounce"), stiff: v("Hair Stiffness") };
  return { ...of, floaty, bounce: of.bounce * (floaty ? 0.5 : 1) };
}

// shape: { joint: [{q, t} x 6], tip, ground } against the hips, at rest. in: { hips: {q, t}, turn, speedUp, dt, pace }.
export class TailChain {
  constructor(upright) {
    Object.assign(this, { upright, p: [], v: [], live: false, calm: q4(0, 0, 0, 1), yawMean: 0, phase: 0, drift: 0, sway: 0, yawWas: 0, spin: 0, slack: 0 });
  }
  step(s, input) {
    const { dt: time } = input, tune = input.tune, airy = !!tune.floaty, real = input.hips.q, late = !this.live || time > 0.3, piece = (i) => sub(i < N ? s.joint[i].t : s.tip, s.joint[i - 1].t);
    if (late) this.calm = real;
    else {
      let c = this.calm;
      if (c.x * real.x + c.y * real.y + c.z * real.z + c.w * real.w < 0) c = q4(-c.x, -c.y, -c.z, -c.w);
      const k = 1 - Math.exp(-time / (airy ? 0.15 : kCalm));
      c = norm(q4(c.x + (real.x - c.x) * k, c.y + (real.y - c.y) * k, c.z + (real.z - c.z) * k, c.w + (real.w - c.w) * k));
      const gap = mul(real, conj(c)), gl = Math.sqrt(gap.z * gap.z + gap.w * gap.w);
      if (gl > 0.1) c = norm(mul(q4(0, 0, gap.z / gl, gap.w / gl), c));
      const off = mul(c, conj(real)), half = Math.acos(Math.min(1, Math.abs(off.w)));
      if (half > kRoot / 2) {
        const m = (Math.sin(kRoot / 2) / Math.sin(half)) * (off.w < 0 ? -1 : 1);
        c = norm(mul(q4(off.x * m, off.y * m, off.z * m, Math.cos(kRoot / 2)), real));
      }
      this.calm = c;
    }
    const ahead = rot(mul(this.calm, conj(this.upright)), v3(0, 1, 0)), yaw = Math.atan2(-ahead.x, ahead.y);
    if (late) (this.yawMean = this.yawWas = yaw), (this.spin = this.slack = 0);
    let own = yaw - this.yawWas;
    while (own > PI) own -= TWO;
    while (own < -PI) own += TWO;
    this.yawWas = yaw;
    if (time > 0.0005 && time <= 0.3) {
      this.spin += ((input.turn + own) / time - this.spin) * (1 - Math.exp(-time / 0.12));
      const x = clamp((Math.abs(this.spin) - kSpinLow) / (kSpinHigh - kSpinLow), 0, 1);
      this.slack += (x - this.slack) * (1 - Math.exp(-time / (x > this.slack ? 0.06 : kSlackOff / tune.settle)));
    }
    const free = (this.slack * tune.loosen * (airy ? 0 : 1)) / (Math.max(0.5, tune.stiff) * Math.max(1, tune.settle)), softSide = 1 / (1 + kSlackSide * free), softUp = 1 / (1 + kSlackUp * free), light = 1 - 0.7 * Math.min(1, free);
    const brake = (soft, share) => (soft >= 1 ? 1 : Math.max(1, Math.min(soft ** -0.42, 1 / (tune.settle * share)))), brakeSide = brake(softSide, kSideDamp), brakeUp = brake(softUp, kDamp);
    let turned = yaw - this.yawMean;
    while (turned > PI) turned -= TWO;
    while (turned < -PI) turned += TWO;
    this.yawMean += turned * (1 - Math.exp(-time / 0.8));
    const more = clamp(turned * (tune.hipSway - 1), -0.35, 0.35), dir = norm(mul(q4(0, 0, Math.sin(more / 2), Math.cos(more / 2)), this.calm));
    this.sway += (1 / (1 + 0.6 * Math.min(input.pace, 6)) - this.sway) * (1 - Math.exp(-time / 0.5));
    this.phase += time * TWO * (0.33 + 0.09 * Math.min(input.pace, 6));
    this.drift += time * 0.7;
    this.swayBy = tune.idle * (airy ? 1 : 0.7 / Math.max(0.7, tune.swing)); // loose springs swing along with it
    if (this.phase > TWO) this.phase -= TWO;
    if (this.drift > TWO) this.drift -= TWO;
    const goal = [add(input.hips.t, rot(real, s.joint[0].t))];
    for (let i = 1; i <= N; i++) goal.push(add(goal[0], rot(dir, sub(i < N ? s.joint[i].t : s.tip, s.joint[0].t))));
    if (this.live && (time > 0.3 || len(sub(goal[0], this.p[0])) > 0.6)) this.live = false;
    if (!this.live) (this.p = goal.map((g) => ({ ...g }))), (this.v = goal.map(() => v3(0, 0, 0))), (this.live = true);
    const { p, v } = this, dt = Math.min(time, 1 / 12), world = !!tune.world && !airy, steps = !world && dt > 0.0005 ? Math.ceil(dt / STEP) : 0;
    if (world) this.trail(s, input, dir, goal[0], piece);
    else this.worldLive = false;
    if (steps) {
      const h = dt / steps, down = v3(0, 0, -9.8), lean = mul(this.calm, conj(this.upright)), weight = mulS(sub(down, rot(lean, down)), 0.5 * light);
      const a = (clamp(input.turn, -0.6, 0.6) * kTurn) / steps, ca = Math.cos(-a), sa = Math.sin(-a);
      let kick = mulS(input.speedUp, -(airy ? 1 : kPush) / steps);
      const most = 1.6 / steps, k0 = len(kick);
      if (k0 > most) kick = mulS(kick, most / k0);
      const from = p[0], way = sub(goal[0], from), sideShare = (airy ? 1.5 : kSide) / tune.swing;
      // Floaty: every joint gives way in every direction, and the air holds the tail back wherever the body goes.
      const drag = ((1.25 * 1.2) / tune.settle) * (0.4 + 0.6 * tune.loosen), air = airy ? mulS(input.speed, 0.9) : v3(0, 0, 0), holdSide = airy ? 0.05 : kSideHold, holdUp = airy ? 0.05 : kHold;
      for (let n = 1; n <= steps; n++) {
        p[0] = add(from, mulS(way, n / steps));
        let frame = dir;
        for (let i = 1; i <= N; i++) {
          const r = piece(i), long = len(r), bend = kSway * this.swayBy * this.sway * (0.75 + 0.25 * Math.sin(this.drift)) * Math.sin(this.phase - 0.75 * i);
          const angle = rot(q4(0, 0, Math.sin(bend / 2), Math.cos(bend / 2)), rot(frame, r));
          if (tune.level > 0) angle.z += (rot(dir, r).z - angle.z) * tune.level;
          const straight = sub(add(p[0], sub(goal[i], goal[0])), p[i - 1]);
          let aim = v3(angle.x + (straight.x - angle.x) * holdSide, angle.y + (straight.y - angle.y) * holdSide, angle.z + (straight.z - angle.z) * holdUp);
          aim = mulS(aim, long / Math.max(len(aim), 1e-5));
          const want = add(p[i - 1], aim), w = airy ? (tune.stiff * 30 * tune.settle) / 1.2 : tune.stiff * (kFirst + ((kLast - kFirst) * (i - 1)) / (N - 1)), bendMost = airy ? (i === 1 ? 1.2 : 1.4) * Math.min(1, tune.bend / 0.75) : tune.bend;
          let q = p[i], u = v[i];
          q = v3(ca * q.x - sa * q.y, sa * q.x + ca * q.y, q.z);
          const ws = w * softSide * sideShare, wu = w * softUp, ks = ws * ws * h, ku = wu * wu * h, ds = Math.exp(-2 * tune.settle * (airy ? drag : kSideDamp) * ws * brakeSide * h), du = Math.exp(-2 * tune.settle * (airy ? drag : kDamp) * wu * brakeUp * h);
          u = add(add(add(u, kick), mulS(weight, h)), v3((want.x - q.x) * ks, (want.y - q.y) * ks, (want.z - q.z) * ku));
          u = v3((u.x + air.x) * ds - air.x, (u.y + air.y) * ds - air.y, (u.z + air.z) * du - air.z);
          let nq = add(q, mulS(u, h));
          if (want.z > s.ground + 0.05) nq.z = Math.max(nq.z, s.ground);
          let d = sub(nq, p[i - 1]);
          const dw = sub(want, p[i - 1]), ld = len(d);
          if (ld < 1e-5) d = dw;
          const atLimit = dot(d, dw) / (Math.max(ld, 1e-5) * long) < Math.cos(bendMost);
          if (atLimit) {
            const full = arc(dw, d), half = Math.acos(Math.min(1, Math.abs(full.w))), sh = Math.sin(half);
            if (sh > 1e-5) {
              const k = Math.sin(bendMost / 2) / sh;
              d = rot(q4(full.x * k, full.y * k, full.z * k, Math.cos(bendMost / 2)), dw);
            } else d = dw;
          }
          d = mulS(d, long / Math.max(len(d), 1e-5));
          nq = add(p[i - 1], d);
          v[i] = mulS(sub(nq, q), 1 / h);
          if (atLimit) v[i] = add(v[i], mulS(sub(u, v[i]), 0.2 * Math.min(1, free)));
          const sp = len(v[i]);
          if (sp > 12) v[i] = mulS(v[i], 12 / sp);
          p[i] = nq;
          frame = norm(mul(arc(rot(frame, r), d), frame));
        }
      }
    }
    const shift = sub(goal[0], p[0]), out = [];
    let frame = dir;
    for (let i = 0; i < N; i++) {
      const r = piece(i + 1);
      frame = norm(mul(arc(rot(frame, r), sub(p[i + 1], p[i])), frame));
      out.push({ q: norm(mul(frame, s.joint[i].q)), t: add(p[i], shift) });
    }
    return out;
  }
  // A tail out of a new character's own file (tail.h, trailBehind): it is left where it was in the world while the body goes on,
  // and is drawn back to its shape a share of the way at every beat.
  trail(s, input, dir, root, piece) {
    const tune = input.tune;
    if (!this.worldLive) Object.assign(this, { at: [...this.p], was: [...this.p], shown: [...this.p], worldLive: true, wait: 0, owed: 0 });
    this.owed += input.turn;
    this.wait += Math.min(input.dt, 1 / 12);
    const beats = Math.floor(this.wait / kBeat);
    this.wait -= beats * kBeat;
    const pull = Math.min(0.9, kPull * tune.stiff), pullSide = Math.min(0.9, (pull * 1.5) / tune.swing), keep = Math.min(0.92, (kKeep * 1.2) / tune.settle);
    const left = 1 - kAlong, most = kWorldBend * Math.min(1, tune.bend / 0.75), quick = len(input.speed), back = mulS(input.speed, -kBeat * left * (quick > 9 ? 9 / quick : 1));
    const { at, was } = this;
    for (let n = 0; n < beats; n++) {
      const a = this.owed / (beats - n), by = -clamp(a, -0.5, 0.5) * left * tune.loosen, ca = Math.cos(by), sa = Math.sin(by);
      this.owed -= a;
      const stay = (o) => add(v3(ca * o.x - sa * o.y, sa * o.x + ca * o.y, o.z), back); // where it is when it doesn't go along
      this.shown = [...at];
      at[0] = add(at[0], mulS(sub(root, at[0]), 1 / (beats - n)));
      let frame = dir;
      for (let i = 1; i <= N; i++) {
        const r = piece(i), here = stay(at[i]), before = stay(was[i]), bend = kSway * this.swayBy * this.sway * (0.75 + 0.25 * Math.sin(this.drift)) * Math.sin(this.phase - 0.75 * i);
        const aim = rot(q4(0, 0, Math.sin(bend / 2), Math.cos(bend / 2)), rot(frame, r)), want = add(at[i - 1], aim);
        let q = add(here, mulS(sub(here, before), keep));
        q = v3(q.x + (want.x - q.x) * pullSide, q.y + (want.y - q.y) * pullSide, q.z + (want.z - q.z) * pull);
        if (want.z > s.ground + 0.05) q.z = Math.max(q.z, s.ground);
        let d = sub(q, at[i - 1]);
        if (len(d) < 1e-5) d = aim;
        const full = arc(aim, d), half = Math.acos(Math.min(1, Math.abs(full.w))), limit = (most * (1 - ((1 - kWorldTip) * (i - 1)) / (N - 1))) / 2;
        if (half > limit) {
          const k = Math.sin(limit) / Math.sin(half);
          d = rot(q4(full.x * k, full.y * k, full.z * k, Math.cos(limit)), aim);
        }
        d = mulS(d, len(r) / Math.max(len(d), 1e-5));
        was[i] = here;
        at[i] = add(at[i - 1], d);
        frame = norm(mul(arc(rot(frame, r), d), frame));
      }
    }
    const share = this.wait / kBeat; // between two beats
    this.p[0] = root;
    for (let i = 1; i <= N; i++) {
      const one = sub(this.shown[i], this.shown[i - 1]), two = sub(at[i], at[i - 1]), d = add(one, mulS(sub(two, one), share));
      this.p[i] = add(this.p[i - 1], mulS(d, len(piece(i)) / Math.max(len(d), 1e-5)));
      this.v[i] = v3(0, 0, 0);
    }
  }
}

const FEEL = { ear: [24, 0.32, 0.436, 0.45, 0.4, 0, 1.5], mane: [15, 0.36, 0.523, 0.55, 0.55, 0.6, 1], side: [15, 0.36, 0.523, 0.55, 0.55, 0.6, 1], lock: [14, 0.34, 0.61, 0.55, 0.6, 0.6, 1] };
const KINDS = ["ear", "mane", "side", "lock"];
// What the plugin works out of a part's line in the character's file: place, tip in object axes against the head's rest.
export function hairShape({ kind, place, tip, down, side, turns }, skull) {
  const back = conj(skull), n = place.length, middle = mulS(add(place[0], tip), 0.5), inwards = v3(-middle.x, -middle.y, 0), way = sub(tip, place[0]);
  return { kind, n, own: kind === "ear" || kind === "side" ? (tip.x > 0 ? 1 : -1) : 0, tip: rot(back, tip), joint: place.map((t, i) => ({ t: rot(back, t), q: turns[i] })),
    inward: rot(back, mulS(inwards, 1 / Math.max(len(inwards), 0.01))), below: rot(back, v3(0, 0, -1)), aside: rot(back, v3(way.x < 0 ? -1 : 1, 0, 0)), down: down / 57.29578, side: side / 57.29578 };
}
// in: { head: {q, t}, upright, turn, dt, speedUp, speed, ...HAIR.ear or HAIR.hair }.
export class HairChain {
  constructor() {
    Object.assign(this, { p: [], v: [], live: false, was: q4(0, 0, 0, 1), gust: 0, waver: 0 });
  }
  step(s, input) {
    let [spring, damp, bendMost, turnShare, push, heavy, windShare] = FEEL[s.kind];
    if (input.floaty) (spring = (s.kind === "ear" ? 17 / 1.5 : 12) * input.settle), (damp = 1.1 / Math.max(0.1, input.settle));
    const n = s.n, rest = [s.joint[0].t, n > 1 ? s.joint[1].t : s.tip, s.tip], head = input.head, root = add(head.t, rot(head.q, rest[0]));
    if (input.loose <= 0.01) {
      this.live = false;
      return s.joint.map((j) => ({ q: norm(mul(head.q, j.q)), t: add(head.t, rot(head.q, j.t)) }));
    }
    if (this.live && (input.dt > 0.3 || len(sub(root, this.p[0])) > 0.6)) this.live = false;
    if (!this.live) {
      this.p = []; this.v = [];
      for (let i = 0; i <= n; i++) this.p.push(add(head.t, rot(head.q, rest[i]))), this.v.push(v3(0, 0, 0));
      this.gust = KINDS.indexOf(s.kind) + 40 * rest[0].x; this.waver = 0; this.was = head.q; this.live = true;
    }
    const { p, v } = this, dt = Math.min(input.dt, 1 / 12), most = bendMost * (n > 1 ? 0.75 : 1) * input.bend * Math.min(1, input.loose), w = (spring * (1 + 0.07 * s.own) * input.stiff) / Math.sqrt(input.loose), steps = dt > 0.0005 ? Math.ceil(dt * 240) : 0;
    if (steps) {
      const h = dt / steps, a = (clamp(input.turn, -0.6, 0.6) * turnShare) / steps, ca = Math.cos(-a), sa = Math.sin(-a), down = v3(0, 0, -9.8), lean = mul(head.q, conj(input.upright)), force = mulS(sub(down, rot(lean, down)), heavy);
      const fast = len(input.speed), blow = fast / (1 + fast / 25);
      let air = v3(0, 0, 0), across = v3(0, 0, 0);
      if (fast > 0.1) {
        this.gust += dt * TWO * (1.6 + 0.12 * blow);
        if (this.gust > 62.831853) this.gust -= 62.831853;
        const flutter = clamp((blow - 2) / 6, 0, 1);
        air = mulS(input.speed, (-1 / fast) * (blow * windShare * input.wind)); across = mulS(cross(v3(0, 0, 1), air), 0.3 * flutter); this.waver = 0.35 * flutter;
      }
      let kick = mulS(input.speedUp, (-push * (0.4 + 0.6 * Math.min(1, input.bounce))) / steps);
      const l0 = len(kick), top = 1.2 / steps;
      if (l0 > top) kick = mulS(kick, top / l0);
      const calm = 1 - Math.min(1, input.bounce), from = p[0], way = sub(root, from), inward = rot(head.q, s.inward), below = rot(head.q, s.below), aside = rot(head.q, s.aside);
      const inMost = s.kind === "ear" ? 0.42 : 0.14, downMost = Math.sin(s.down / n), sideMost = Math.sin(s.side / n), keep = Math.exp(-2 * damp * (1 - 0.1 * s.own) * (1 + 0.8 * calm - 0.3 * Math.max(0, input.bounce - 1)) * input.settle * w * h);
      if (s.kind === "ear" && calm > 0.001) {
        let d = mul(head.q, conj(this.was));
        if (d.w < 0) d = q4(-d.x, -d.y, -d.z, -d.w);
        const part = norm(q4(d.x * calm, d.y * calm, d.z * calm, 1 - calm + d.w * calm));
        for (let i = n; i >= 1; i--) p[i] = add(p[0], rot(part, sub(p[i], p[0])));
      }
      this.was = head.q;
      const along = [], windOn = [];
      for (let i = 1; i <= n; i++) {
        const at = this.gust - 0.9 * i, size = Math.min(2, len(sub(rest[i], rest[i - 1])) / 0.15), feels = s.kind === "ear" ? 1 : Math.min(1, size);
        along[i] = mulS(sub(root, p[0]), (1 - Math.min(1, input.bounce) * feels) / steps);
        windOn[i] = mulS(add(mulS(air, 1 + this.waver * Math.sin(at)), mulS(across, Math.sin(0.7 * at + 1))), size);
      }
      for (let k = 1; k <= steps; k++) {
        p[0] = add(from, mulS(way, k / steps));
        let frame = head.q;
        for (let i = 1; i <= n; i++) {
          const r = sub(rest[i], rest[i - 1]), aim = rot(frame, r), want = add(p[i - 1], aim), long = len(r), q = add(v3(ca * p[i].x - sa * p[i].y, sa * p[i].x + ca * p[i].y, p[i].z), along[i]);
          let u = add(add(add(v[i], kick), mulS(add(force, windOn[i]), h)), mulS(sub(want, q), w * w * h));
          if (k === 1 && input.flick) u = add(u, mulS(inward, -input.flick));
          u = mulS(u, keep);
          let d = sub(add(q, mulS(u, h)), p[i - 1]);
          if (len(d) < 1e-5) d = aim;
          const inside = (dot(d, inward) / Math.max(len(d), 1e-5)) * long - dot(aim, inward);
          if (inside > inMost * long) d = sub(d, mulS(inward, inside - inMost * long));
          let l = len(d), off = (dot(d, below) / l) * long - dot(aim, below);
          if (off > downMost * long) d = sub(d, mulS(below, ((off - downMost * long) * l) / long));
          l = len(d); off = (dot(d, aside) / l) * long - dot(aim, aside);
          if (off > sideMost * long) d = sub(d, mulS(aside, ((off - sideMost * long) * l) / long));
          if (dot(d, aim) / (Math.max(len(d), 1e-5) * long) < Math.cos(most)) {
            const full = arc(aim, d), half = Math.acos(Math.min(1, Math.abs(full.w))), sh = Math.sin(half), m = sh > 1e-5 ? Math.sin(most / 2) / sh : 0;
            d = sh > 1e-5 ? rot(q4(full.x * m, full.y * m, full.z * m, Math.cos(most / 2)), aim) : aim;
          }
          d = mulS(d, long / Math.max(len(d), 1e-5));
          const nq = add(p[i - 1], d);
          v[i] = mulS(sub(nq, q), 1 / h);
          const sp = len(v[i]);
          if (sp > 6) v[i] = mulS(v[i], 6 / sp);
          p[i] = nq;
          frame = norm(mul(arc(aim, d), frame));
        }
      }
    }
    const shift = sub(root, p[0]), out = [];
    let frame = head.q;
    for (let i = 0; i < n; i++) {
      const aim = rot(frame, sub(rest[i + 1], rest[i])), d = sub(p[i + 1], p[i]);
      frame = norm(mul(arc(aim, d), frame));
      out.push({ q: norm(mul(frame, s.joint[i].q)), t: add(p[i], shift) });
    }
    return out;
  }
}
