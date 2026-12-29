// The characters saved in the Custom Characters folder: their names, and giving one another name. The name is a label at the start
// of the file. The model, its id and the file's own name stay, so nothing is built again and saves still find the character.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

function label(bytes) {
  if (bytes.length < 16 || bytes.toString("latin1", 0, 8) !== "GTA6CHAR") throw new Error("That isn't a character file.");
  const n = bytes.readUInt32LE(12);
  if (n > 1 << 20 || 16 + n > bytes.length) throw new Error("That character file is damaged.");
  const text = bytes.toString("utf8", 16, 16 + n);
  return { text, about: JSON.parse(text), start: Math.ceil((16 + n) / 16) * 16 };
}

function start(file) { // the first bytes are enough for the name
  const f = fs.openSync(file, "r");
  try {
    const head = Buffer.alloc(16);
    fs.readSync(f, head, 0, 16, 0);
    const all = Buffer.alloc(16 + Math.min(head.readUInt32LE(12), 1 << 20));
    fs.readSync(f, all, 0, all.length, 0);
    return label(all).about;
  } finally {
    fs.closeSync(f);
  }
}

function list(folder) {
  let files = [];
  try {
    files = fs.readdirSync(folder).filter((f) => /\.character$/i.test(f));
  } catch {
    return [];
  }
  return files.flatMap((file) => {
    try {
      const about = start(path.join(folder, file));
      return [{ file, name: String(about.name || path.basename(file, path.extname(file))), body: about.body === "female" ? "female" : "male" }];
    } catch {
      return [];
    }
  }).sort((a, b) => a.name.localeCompare(b.name));
}

const clean = (name) => [...String(name).replace(/\p{C}/gu, " ").replace(/\s+/g, " ").trim()].slice(0, 60).join("");

// The file's bytes under another name. Only the name in the label differs.
function renamed(bytes, name) {
  const { text, about, start: from } = label(bytes);
  const now = `"name": ${JSON.stringify(name)}`;
  let next = null;
  for (const m of text.matchAll(/"name"\s*:\s*"(?:[^"\\]|\\.)*"/g)) { // a part could have a name too: the one that changes the character's
    const t = text.slice(0, m.index) + now + text.slice(m.index + m[0].length);
    if (JSON.stringify(JSON.parse(t)) === JSON.stringify({ ...about, name })) next = t;
  }
  if (!next) throw new Error("This character file has no name to change. Save the character again with the importer.");
  const words = Buffer.from(next, "utf8"), head = Buffer.alloc(16);
  bytes.copy(head, 0, 0, 12);
  head.writeUInt32LE(words.length, 12);
  const top = Buffer.concat([head, words]);
  return Buffer.concat([top, Buffer.alloc((16 - (top.length % 16)) % 16), bytes.subarray(from)]);
}

// record: places.json, where the tools keep which files the Jason and Lucia in the game were built from.
function rename(folder, file, wanted, record) {
  const name = clean(wanted), here = list(folder), one = here.find((c) => c.file === file);
  if (!one) throw new Error("That character isn't in the folder any more.");
  if (!name) throw new Error("Type a name first.");
  if (one.name === name) return here;
  if (here.some((c) => c !== one && c.name.toLowerCase() === name.toLowerCase())) throw new Error(`There is another character called ${name}.`);
  const at = path.join(folder, file), was = fs.readFileSync(at), next = renamed(was, name), mark = (b) => crypto.createHash("sha1").update(b).digest("hex");
  fs.writeFileSync(`${at}.new`, next);
  if (!fs.readFileSync(`${at}.new`).equals(next)) throw new Error("The new file couldn't be written properly. Nothing was changed.");
  fs.renameSync(`${at}.new`, at);
  // The same character: it needn't be built again for its new name.
  try {
    const text = fs.readFileSync(record, "utf8"), to = text.replaceAll(mark(was), mark(next));
    if (to !== text) fs.writeFileSync(`${record}.new`, to), fs.renameSync(`${record}.new`, record);
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  return list(folder);
}
module.exports = { list, rename, renamed, label, clean };
