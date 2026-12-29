// Project files and autosaves. An autosave is a small list of the choices; the model beside it is written once and shared by all
// autosaves of it, as long as it stays the same.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const NAME = /^\d{8}-\d{9}\.json$/; // day and time to the thousandth, so the names sort by age

function put(file, bytes) { // all of it or nothing: a power cut in between leaves the older file
  const f = fs.openSync(`${file}.new`, "w");
  try {
    fs.writeSync(f, bytes);
    fs.fsyncSync(f);
  } finally {
    fs.closeSync(f);
  }
  fs.renameSync(`${file}.new`, file);
}
const read = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };

function list(folder) {
  let files = [];
  try {
    files = fs.readdirSync(folder).filter((f) => NAME.test(f));
  } catch {
    return [];
  }
  return files.sort().reverse().flatMap((id) => {
    const a = read(path.join(folder, id));
    return a && a.model && fs.existsSync(path.join(folder, `${a.model}.glb`)) ? [{ id, name: a.choices?.name || "Character", time: a.time, model: a.model }] : [];
  });
}
// Keeps the newest KEEP, and only the models they need.
function prune(folder, keep) {
  const all = list(folder), stay = all.slice(0, keep), models = new Set(stay.map((a) => `${a.model}.glb`));
  for (const a of all.slice(keep)) fs.rmSync(path.join(folder, a.id), { force: true });
  for (const f of fs.readdirSync(folder)) if (/^[0-9a-f]{40}\.glb$/.test(f) && !models.has(f)) fs.rmSync(path.join(folder, f), { force: true });
}
// bytes: the model, when it changed since the last autosave; else MODEL is the one written before.
function save(folder, { choices, bytes, model }, keep, now = new Date()) {
  fs.mkdirSync(folder, { recursive: true });
  if (bytes) {
    model = crypto.createHash("sha1").update(bytes).digest("hex");
    if (!fs.existsSync(path.join(folder, `${model}.glb`))) put(path.join(folder, `${model}.glb`), bytes);
  } else if (!/^[0-9a-f]{40}$/.test(model || "") || !fs.existsSync(path.join(folder, `${model}.glb`))) return { need: true };
  const two = (n, w = 2) => String(n).padStart(w, "0"), idOf = (t) => `${t.getFullYear()}${two(t.getMonth() + 1)}${two(t.getDate())}-${two(t.getHours())}${two(t.getMinutes())}${two(t.getSeconds())}${two(t.getMilliseconds(), 3)}.json`;
  while (fs.existsSync(path.join(folder, idOf(now)))) now = new Date(now.getTime() + 1);
  const id = idOf(now);
  put(path.join(folder, id), Buffer.from(JSON.stringify({ time: now.getTime(), model, choices })));
  prune(folder, Math.max(1, Math.min(100, Math.round(keep) || 10)));
  return { id, model };
}
function load(folder, id) {
  if (!NAME.test(String(id))) throw new Error("There is no such autosave.");
  const a = read(path.join(folder, id));
  if (!a || !/^[0-9a-f]{40}$/.test(a.model)) throw new Error("That autosave is gone or damaged.");
  const bytes = fs.readFileSync(path.join(folder, `${a.model}.glb`));
  if (crypto.createHash("sha1").update(bytes).digest("hex") !== a.model) throw new Error("The model in that autosave is damaged.");
  return { choices: a.choices, model: bytes, time: a.time };
}
module.exports = { put, list, save, load, prune };
