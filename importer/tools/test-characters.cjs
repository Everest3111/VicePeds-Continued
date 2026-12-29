// Checks renaming saved characters: node tools/test-characters.cjs [a real .character file ...]
const fs = require("fs"), os = require("os"), path = require("path"), crypto = require("crypto");
const { list, rename, label, clean } = require("../electron/characters.cjs");
let bad = 0; const check = (ok, what) => (ok ? console.log("PASS", what) : (bad++, console.log("FAIL", what))), fails = (f) => { try { f(); return ""; } catch (e) { return e.message; } };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "chars-")), sha = (b) => crypto.createHash("sha1").update(b).digest("hex"), read = (f) => fs.readFileSync(path.join(dir, f));
const make = (file, text, tail) => { const w = Buffer.from(text), h = Buffer.alloc(16); h.write("GTA6CHAR", "latin1"); h.writeUInt32LE(2, 8); h.writeUInt32LE(w.length, 12); const top = Buffer.concat([h, w]); fs.writeFileSync(path.join(dir, file), Buffer.concat([top, Buffer.alloc((16 - (top.length % 16)) % 16), tail])); };
const tail = crypto.randomBytes(5000);
make("Old Fox.character", '{"id": "old_fox", "name": "Old Fox", "height": 2.0, "body": "female", "parts": {"name": [0, 5, "x"]}}', tail);
make("Wolf.character", '{"id": "wolf", "name": "W\\u00f6lf \\"Big\\"", "height": 1.8}', tail);
fs.writeFileSync(path.join(dir, "junk.character"), "nothing"); const rec = path.join(dir, "places.json"), first = read("Old Fox.character");
fs.writeFileSync(rec, JSON.stringify({ lucia: { file: "Old Fox.character", sha: sha(first) }, build: 7 }));
check(list(dir).map((c) => c.name).join() === 'Old Fox,Wölf "Big"', "the saved characters by name, a damaged file left out");
for (const name of ["Fox", "Somebody - Pat (Lucia)", 'Füchsin "Nova" \\ 狐', "x".repeat(90)]) {
  const before = label(read("Old Fox.character")); rename(dir, "Old Fox.character", name, rec); const b = read("Old Fox.character"), now = label(b);
  check(now.about.name === clean(name) && b.subarray(now.start).equals(tail) && now.text.includes('"height": 2.0') && JSON.stringify({ ...now.about, name: 0 }) === JSON.stringify({ ...before.about, name: 0 }), `called ${clean(name).slice(0, 30)}: all else in the file is the same`);
  check(JSON.parse(fs.readFileSync(rec)).lucia.sha === sha(b), "   and it still counts as built");
}
rename(dir, "Old Fox.character", "Old Fox", rec); check(read("Old Fox.character").equals(first), "back to the first name: the same file as at the start");
const w = read("Wolf.character"); check(/another character/.test(fails(() => rename(dir, "Wolf.character", " old  fox ", rec))) && /Type a name/.test(fails(() => rename(dir, "Wolf.character", " \n ", rec))) && /isn't in/.test(fails(() => rename(dir, "..\\x.character", "a", rec))) && read("Wolf.character").equals(w), "a name that is taken, none, or no such file: refused, nothing changed");
fs.rmSync(rec); rename(dir, "Wolf.character", "Wolf", rec); check(list(dir).some((c) => c.name === "Wolf"), "without a record of what is built it works too");
for (const f of process.argv.slice(2)) { const n = "real.character"; fs.copyFileSync(f, path.join(dir, n)); const a = read(n), x = label(a); rename(dir, n, "A Name That Is Longer Than Before", rec); const b = read(n), y = label(b); check(a.subarray(x.start).equals(b.subarray(y.start)) && y.about.id === x.about.id, `${path.basename(f)}: the model is untouched`); fs.rmSync(path.join(dir, n)); }
fs.rmSync(dir, { recursive: true }); console.log(bad ? `${bad} FAILED` : "ALL PASSED"); process.exit(bad ? 1 : 0);
