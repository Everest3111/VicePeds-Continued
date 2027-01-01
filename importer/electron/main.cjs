// VicePeds Continued Importer (built on the VicePeds Importer, MIT): the Electron shell. The app itself is the web page (index.html + dist/app.js);
// this file opens its window, serves a model's textures from the model's own folder, and saves exports.
const { app, BrowserWindow, ipcMain, dialog, protocol, net } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { spawn, spawnSync } = require("node:child_process");
const { pathToFileURL } = require("node:url");
const settings = require("./settings.cjs");
const characters = require("./characters.cjs");
const projects = require("./projects.cjs");

// csfile://f/<encoded absolute path> serves files from folders the user opened a model from, so a model's
// textures load even when they sit next to it rather than inside it.
protocol.registerSchemesAsPrivileged([
  { scheme: "csfile", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);
const allowedRoots = new Set();
const isAllowed = (p) => [...allowedRoots].some((root) => p.toLowerCase().startsWith(root.toLowerCase() + path.sep));

const RESOURCE = /\.(png|jpe?g|tga|bmp|webp|gif|tiff?|dds|ktx2|bin|mtl)$/i;
function listResources(modelPath) {
  const dir = path.dirname(path.resolve(modelPath));
  allowedRoots.add(dir);
  const found = [];
  const walk = (d, depth) => {
    if (depth > 3 || found.length > 4000) return;
    let entries = [];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full, depth + 1);
      else if (RESOURCE.test(e.name)) found.push({ name: e.name, path: path.relative(dir, full), url: "csfile://f/" + encodeURIComponent(full) });
    }
  };
  walk(dir, 0);
  return found;
}

// ---------- putting the character into the game ----------
// tools/zdd/install.py does the work and prints a JSON object per line; this starts it and passes the lines on.
const INSTALL = path.join(__dirname, "..", "..", "tools", "zdd", "install.py");
// The same for a new character: makes a .character file in the game's mods\\Custom Characters.
const MAKE = path.join(__dirname, "..", "..", "tools", "characters", "make.py");
let python = null; // the command that runs a Python with Pillow
let busy = false; // an install, restore or swap is running: the window stays open until it's done

// The Microsoft Store's Python is skipped: Windows keeps what it writes under AppData in a private copy of its own, so
// the archive tool (and the game) never see the files it makes there, the mods folder included (GitHub issue 3).
const STORE_PYTHON = "import sys; sys.exit(3 if 'WindowsApps' in sys.prefix + sys.executable else 0)";
function findPython() {
  if (python) return python;
  let found = null;
  let store = false;
  for (const cmd of [["python"], ["py", "-3"]]) {
    const run = (code) => spawnSync(cmd[0], [...cmd.slice(1), "-c", code], { windowsHide: true, timeout: 20000 });
    if (run("import sys; assert sys.version_info >= (3, 10)").status !== 0) continue;
    if (run(STORE_PYTHON).status === 3) {
      store = true;
      continue;
    }
    found = found || cmd;
    if (run("import PIL.Image").status === 0) return (python = cmd);
  }
  if (found) throw new Error(`Python needs its picture library, Pillow. In a terminal, run: ${found.join(" ")} -m pip install pillow`);
  throw new Error(
    store
      ? "Your Python is the Microsoft Store version, which Windows doesn't let write to the mods folder. Install Python from python.org (tick Add python.exe to PATH), run: py -3 -m pip install pillow, then open the importer again."
      : "Installing needs Python 3.10 or newer, from python.org. Export works without it.",
  );
}

// For the game's F3 menu: how to run tools/characters/places.py, which builds the Jason and Lucia picked there into the
// game's files. VicePeds.asi and CustomCharacters.dll read mods\Custom Characters\loader\importer.json.
const PLACES = path.join(__dirname, "..", "..", "tools", "characters", "places.py");
function leaveNote() {
  try {
    const cmd = findPython();
    const env = Object.fromEntries(Object.entries(settings.forTools()).filter(([k]) => k.startsWith("CHARACTERSWAP_")));
    const dir = path.join(settings.usual(), "loader");
    if (!settings.isFolder(path.dirname(dir))) return;
    fs.mkdirSync(dir, { recursive: true });
    // Another importer's note stays as long as its tools are there: opening this one to look must not change what the game's menu runs.
    const other = path.join(dir, "importer.json");
    if (settings.isFile(other)) {
      try {
        const theirs = JSON.parse(fs.readFileSync(other, "utf8")).places;
        if (path.resolve(theirs) !== path.resolve(PLACES) && settings.isFile(theirs)) return;
      } catch {
        // damaged: written anew
      }
    }
    const note = JSON.stringify({ python: cmd, places: PLACES, env }, null, 1);
    const file = path.join(dir, "importer.json");
    if (settings.isFile(file) && fs.readFileSync(file, "utf8") === note) return;
    fs.writeFileSync(file + ".new", note);
    fs.renameSync(file + ".new", file);
  } catch {
    // no Python with Pillow, or no mods folder: the menu says the importer is needed
  }
}

function runInstall(args, onStep, script = INSTALL) {
  return new Promise((resolve) => {
    let cmd;
    try {
      cmd = findPython();
    } catch (e) {
      return resolve({ error: e.message });
    }
    const child = spawn(cmd[0], [...cmd.slice(1), "-X", "utf8", script, ...args], { windowsHide: true, env: settings.forTools() });
    let rest = "";
    let errors = "";
    let last = null;
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (text) => {
      const lines = (rest + text).split("\n");
      rest = lines.pop();
      for (const line of lines) {
        let said;
        try {
          said = JSON.parse(line);
        } catch {
          continue;
        }
        if (said.step || said.part !== undefined) onStep(said);
        else last = said;
      }
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (t) => (errors = (errors + t).slice(-2000)));
    child.on("error", (e) => resolve({ error: `Python didn't start: ${e.message}` }));
    child.on("close", () => resolve(last || { error: "The installer stopped without saying why. " + errors.trim().split("\n").pop() }));
  });
}

// Where the tail, ears and hair are, for the ViceDynamics plugin: mods\\ViceDynamics\\jason.txt and lucia.txt. PHYSICS is the
// text for the character just put in SLOT's place. A copy is kept under each character's name, so that taking one out or
// bringing one back leaves the plugin with the text of who is there now, and with none for the game's own Jason or Lucia.
// A text somebody wrote by hand is left alone, or kept as .bak when a character takes its place.
function savePhysics(slots, slot, physics) {
  const folder = path.join(settings.vodkaFolder(), "mods", "ViceDynamics"), kept = path.join(folder, "characters");
  // up to 0.15.0-rc6 the folder was called VicePhysics: it goes along with the new name, once
  const before = path.join(settings.vodkaFolder(), "mods", "VicePhysics");
  if (!fs.existsSync(folder) && fs.existsSync(before)) fs.renameSync(before, folder);
  const copyOf = (t, name) => path.join(kept, `${t} ${name.replace(/[^\p{L}\p{N} ()_-]/gu, "_")}.txt`);
  const good = typeof physics === "string" && physics && physics.length <= 32000;
  if (slot && slots[slot]) {
    if (good) fs.mkdirSync(kept, { recursive: true }), fs.writeFileSync(copyOf(slot, slots[slot]), physics);
    else fs.rmSync(copyOf(slot, slots[slot]), { force: true });
  }
  for (const t of ["jason", "lucia"]) {
    const file = path.join(folder, `${t}.txt`), copy = slots[t] && copyOf(t, slots[t]);
    const now = settings.isFile(file) ? fs.readFileSync(file, "utf8") : null, next = copy && settings.isFile(copy) ? fs.readFileSync(copy, "utf8") : null;
    if (now === next) continue;
    const ours = now !== null && now.includes("Written by the importer");
    if (next === null && !ours && t !== slot) continue;
    if (now !== null && !ours) fs.renameSync(file, `${file}.bak`);
    else if (now !== null) fs.rmSync(file);
    if (next !== null) fs.writeFileSync(file, next);
  }
}

// What the ViceDynamics that is there can do. there: it is; smooth: it moves a tail on twelve bones; fresh: it reads the files of new characters; added: it moves added parts; faces: it shows whole expressions.
function dynamics() {
  const file = path.join(settings.vodkaFolder(), "mods", "ViceDynamics.asi");
  if (!settings.isFile(file)) return { there: settings.isFile(path.join(settings.vodkaFolder(), "mods", "VicePhysics.asi")), smooth: false, fresh: false, added: false, faces: false };
  const bytes = fs.readFileSync(file);
  return { there: true, added: bytes.includes("added parts found"), faces: bytes.includes("parts or whole ones"), smooth: bytes.includes("six more bones in between"), fresh: bytes.includes("ViceDynamics\\New Characters") };
}
// The same text for a new character: mods\\ViceDynamics\\New Characters, under the name of its .character FILE. NOW: the file's
// new name, when it gets another one. Only our own texts are taken away; one written by hand is kept as .bak.
const newTextOf = (file) => path.join(settings.vodkaFolder(), "mods", "ViceDynamics", "New Characters", `${path.basename(file).replace(/\.character$/i, "")}.txt`);
function saveNewPhysics(file, physics) {
  const to = newTextOf(file), good = typeof physics === "string" && physics && physics.length <= 32000;
  if (settings.isFile(to)) {
    if (!fs.readFileSync(to, "utf8").includes("Written by the importer")) {
      if (!good) return;
      fs.renameSync(to, `${to}.bak`);
    } else if (!good) return fs.rmSync(to);
  }
  if (good) fs.mkdirSync(path.dirname(to), { recursive: true }), fs.writeFileSync(to, physics);
}
function renameNewPhysics(file, now) {
  const from = newTextOf(file), to = newTextOf(now);
  if (from !== to && settings.isFile(from) && !settings.isFile(to)) fs.renameSync(from, to);
}

function gameRuns() {
  const running = spawnSync("tasklist", ["/fo", "csv", "/nh"], { windowsHide: true, encoding: "utf8", timeout: 15000 });
  if (running.status !== 0) throw new Error("Windows didn't say whether the game is running, so nothing was saved.");
  return /^"(vodka|larp)[^"]*\.exe"/im.test(running.stdout);
}

// The saved characters, or one of them under another name.
function savedCharacters(change) {
  if (!change) return { characters: characters.list(settings.folder()) };
  if (busy) throw new Error("Something is still being installed. Rename it when that's done.");
  if (gameRuns()) throw new Error("Close the game first, then rename.");
  const before = new Set(characters.list(settings.folder()).map((c) => c.file));
  const after = characters.rename(settings.folder(), String(change.file), change.name, path.join(process.env.CHARACTERSWAP_WORK, "places.json"));
  const now = after.find((c) => !before.has(c.file));
  if (now) renameNewPhysics(String(change.file), now.file);
  return { characters: after };
}

// The settings of the game's ViceDynamics menu. Kerosene keeps them as "page/label=number" and writes them anew whenever one is
// changed in the game, so with the game running a change here would be lost.
function physicsSettings(changes) {
  const addon = path.join(settings.vodkaFolder(), "mods", "Kerosene", "addons", "local.vicephysics"), file = path.join(addon, "values.ini");
  // the first page's old name, as the plugin changes it too: a row that has the new name already wins
  const read = settings.isFile(file) ? fs.readFileSync(file, "utf8") : "", has = new Set(read.split(/\r?\n/).map((line) => line.slice(0, line.indexOf("="))));
  const text = read.split(/(?<=\n)/).filter((line) => !(/^VicePhysics\/[^=]*=/.test(line) && has.has(line.slice(0, line.indexOf("=")).replace("VicePhysics/", "ViceDynamics/"))))
    .map((line) => line.replace(/^VicePhysics\/(?=[^=]*=)/, "ViceDynamics/")).join("");
  const values = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^([^#=][^=]*)=(-?\d+(?:\.\d+)?)\s*$/.exec(line);
    if (m) values[m[1]] = Number(m[2]);
  }
  if (!changes) return { values };
  const given = Object.entries(changes).filter(([k, v]) => /^(Jason's|Lucia's|Custom Characters') (Tail|Ears and Mane|Ears and Hair|Ears, Hair and Mane)\/[A-Za-z ]{1,40}$|^ViceDynamics\/Floaty Motion$/.test(k) && Number.isInteger(v) && v >= 0 && v <= 300);
  if (!given.length) return { values };
  if (!settings.isFile(path.join(settings.vodkaFolder(), "mods", "Kerosene.asi"))) throw new Error("Kerosene isn't in the mods folder, so there is no menu to save these for.");
  if (gameRuns()) throw new Error("Close the game first: it would write its own settings over these.");
  const end = /\r\n/.test(text) ? "\r\n" : "\n", left = new Map(given);
  const lines = (text || `# Kerosene: values this addon asked to keep (page/label = value)${end}`).split(/\r?\n/).map((line) => {
    const k = line.slice(0, line.indexOf("="));
    if (!left.has(k)) return line;
    const v = left.get(k);
    left.delete(k);
    return `${k}=${v}`;
  });
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  for (const [k, v] of left) lines.push(`${k}=${v}`);
  fs.mkdirSync(addon, { recursive: true });
  if (text) fs.copyFileSync(file, `${file}.before-importer`);
  fs.writeFileSync(`${file}.new`, lines.join(end) + end);
  fs.renameSync(`${file}.new`, file);
  return { values: { ...values, ...Object.fromEntries(given) } };
}

async function game(sender, { action, name, bytes, own, body, replace, slot, physics }) {
  if (!["status", "install", "normal", "swap", "character"].includes(action)) return { error: "Unknown action" };
  if (action === "status") return runInstall(["status"], () => {});
  if (busy) return { error: "Another install is still running." };
  busy = true;
  let folder = null;
  try {
    const args = action === "character" ? [] : [action];
    const place = ["jason", "lucia"].includes(slot) ? [`--slot=${slot}`] : [];
    if (action === "normal") args.push(...place);
    if (action === "install" || action === "character") {
      folder = await fs.promises.mkdtemp(path.join(os.tmpdir(), "characterswap-"));
      const file = path.join(folder, "character.glb");
      await fs.promises.writeFile(file, Buffer.from(bytes));
      args.push(file, `--name=${String(name).slice(0, 80)}`);
      if (action === "character") {
        const to = settings.get().folder;
        if (to && !settings.isFolder(to)) return { error: `The folder for characters isn't there: ${to}. Choose another one in Settings.` };
        args.push("--to-game", ...(to ? [`--folder=${to}`] : []), ...(replace === true ? ["--replace"] : []));
      }
      else {
        args.push(...place);
        if (own === true) args.push("--own-skeleton", ...(body === true ? ["--body"] : []));
      }
    }
    const result = await runInstall(args, (step) => sender.isDestroyed() || sender.send("game-step", step), action === "character" ? MAKE : INSTALL);
    if (action !== "character" && !result.error && result.status && result.status.slots) savePhysics(result.status.slots, action === "install" ? slot : null, physics);
    if (action === "character" && !result.error && result.file) saveNewPhysics(result.file, physics);
    return result;
  } catch (e) {
    return { error: e.message };
  } finally {
    busy = false;
    if (folder) fs.promises.rm(folder, { recursive: true, force: true }).catch(() => {});
  }
}

// ---------- the game's animations ----------
// Clip dictionaries (.zcd) in the game's anim.rpf, read with the archive tool. The game's files are only read.
const ROOT = path.join(__dirname, "..", "..");
let dictionaries = null; // the paths of all of them, once read
let dictionariesOf = null; // and the game folder they are of

async function archive(args) {
  const tool = path.join(ROOT, "external", "vicerpf", "target", "release", "vicerpf.exe");
  if (!fs.existsSync(tool)) throw new Error("The archive tool is missing (external/vicerpf).");
  const { game, error } = await runInstall(["where"], () => {});
  if (error) throw new Error(error);
  const from = game && path.join(game, "anim.rpf");
  if (!from || !fs.existsSync(from)) throw new Error(`The game's animations (anim.rpf) aren't at ${game || "the game folder"}.`);
  return new Promise((resolve, reject) => {
    const child = spawn(tool, ["--exe", path.join(game, "game_scarlett_master.exe"), ...args], {
      windowsHide: true, cwd: game, env: { ...process.env, VICERPF_NAMES: path.join(ROOT, "tools", "data", "names.txt") },
    });
    const out = [];
    let errors = "";
    child.stdout.on("data", (d) => out.push(d));
    child.stderr.on("data", (d) => (errors = (errors + d).slice(-500)));
    child.on("error", reject);
    child.on("close", (code) => (code ? reject(new Error(`The game's animations couldn't be read: ${errors.trim().split("\n").pop()}`)) : resolve(Buffer.concat(out))));
  });
}
const DICTIONARY = /^anim\.rpf\/.+\.zcd$/;
async function animations() {
  if (!dictionaries || dictionariesOf !== settings.gameFolder()) {
    const text = (await archive(["ls", "-r", "anim.rpf"])).toString("utf8");
    dictionaries = new Map();
    dictionariesOf = settings.gameFolder();
    for (const line of text.split(/\r?\n/)) {
      const at = line.indexOf("anim.rpf/");
      const full = at < 0 ? "" : line.slice(at).trim();
      if (DICTIONARY.test(full)) dictionaries.set(full.replace(/^anim\.rpf\/anim\//, "").replace(/\.zcd$/, ""), full);
    }
  }
  return [...dictionaries.keys()];
}

// ---------- colours lost on the way out of Blender ----------
// tools/blender/fix_textures.py runs inside Blender on the .blend file a model was exported from, with the file's own
// scripts switched off, and bakes what its materials look like into images. The .blend file is only read.
const FIX = path.join(__dirname, "..", "..", "tools", "blender", "fix_textures.py");
let fixing = null; // the Blender that is running

function findBlender() {
  const saved = settings.get().blender;
  if (saved && settings.isFile(saved)) return saved;
  const found = [];
  for (const base of [process.env.ProgramFiles, process.env["ProgramFiles(x86)"]].filter(Boolean)) {
    const folder = path.join(base, "Blender Foundation");
    try {
      const versions = fs.readdirSync(folder).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
      found.push(...versions.map((v) => path.join(folder, v, "blender.exe")));
    } catch {}
    const steam = path.join(base, "Steam");
    const libraries = [steam];
    try {
      const list = fs.readFileSync(path.join(steam, "steamapps", "libraryfolders.vdf"), "utf8");
      for (const m of list.matchAll(/"path"\s+"([^"]+)"/g)) libraries.push(m[1].replace(/\\\\/g, "\\"));
    } catch {}
    found.push(...libraries.map((l) => path.join(l, "steamapps", "common", "Blender", "blender.exe")));
  }
  return found.find(settings.isFile) || null;
}

// The program itself: where it was found, else where the user says it is. { blender } or { error }.
async function askBlender(pick) {
  const found = findBlender();
  if (found) return { blender: found };
  const picked = await pick("Where is Blender? Choose blender.exe", "Blender", "exe", process.env.ProgramFiles);
  if (!picked) return { error: "This needs Blender, which is free from blender.org. Install it, then try again." };
  if (path.basename(picked).toLowerCase() !== "blender.exe") return { error: "That isn't blender.exe." };
  settings.set({ blender: picked });
  return { blender: picked };
}

const picker = (sender) => async (title, name, extension, defaultPath) => {
  const win = BrowserWindow.fromWebContents(sender);
  const { canceled, filePaths } = await dialog.showOpenDialog(win, { title, defaultPath, properties: ["openFile"], filters: [{ name, extensions: [extension] }] });
  return canceled ? null : filePaths[0];
};

// Runs SCRIPT in Blender on the file FROM, with the file's own scripts off. TELL(text) gets its steps. Resolves to null,
// or to what went wrong.
function runBlender(blender, from, script, args, folder, tell) {
  return new Promise((resolve) => {
    const child = spawn(blender, ["-b", "--factory-startup", "--disable-autoexec", from, "-P", script, "--", ...args], { windowsHide: true, cwd: folder });
    fixing = child;
    let rest = "", said = "", why = "";
    const timer = setTimeout(() => ((why = "It took longer than 15 minutes, so it was stopped."), child.kill()), 15 * 60000);
    const read = (text) => {
      const lines = (rest + text).split(/\r?\n/);
      rest = lines.pop();
      for (const line of lines) {
        const m = line.match(/^(STEP|FAILED) (\{.*\})$/);
        if (!m) {
          if (/error/i.test(line)) said = line.trim().slice(0, 200);
          continue;
        }
        const { text: what } = JSON.parse(m[2]);
        if (m[1] === "STEP") tell(what);
        else why = what;
      }
    };
    child.stdout.setEncoding("utf8").on("data", read);
    child.stderr.setEncoding("utf8").on("data", read);
    child.on("error", (e) => (clearTimeout(timer), resolve(`Blender didn't start: ${e.message}`)));
    child.on("close", (code) => (clearTimeout(timer), resolve(code === 0 && !why ? null : why || said || "Blender stopped without saying why.")));
  });
}

// A .blend file as a .glb: { bytes } or { error }.
const OPEN_BLEND = path.join(__dirname, "..", "..", "tools", "blender", "open_blend.py");
async function openBlend(sender, from) {
  if (fixing) return { error: "Blender is already working on a model." };
  if (typeof from !== "string" || !/\.blend$/i.test(from) || !fs.existsSync(from)) return { error: "that .blend file isn't there" };
  const { blender, error } = await askBlender(picker(sender));
  if (error) return { error };
  if (fixing) return { error: "Blender is already working on a model." };
  fixing = true;
  let folder = null;
  try {
    folder = await fs.promises.mkdtemp(path.join(os.tmpdir(), "characterswap-blend-"));
    const out = path.join(folder, "model.glb");
    const end = await runBlender(blender, path.resolve(from), OPEN_BLEND, [out], folder, (text) => sender.isDestroyed() || sender.send("fix-step", text));
    if (end || !fs.existsSync(out)) return { error: end || "Blender couldn't open that file." };
    return { bytes: await fs.promises.readFile(out) };
  } catch (e) {
    return { error: e.message };
  } finally {
    fixing = null;
    if (folder) fs.promises.rm(folder, { recursive: true, force: true }).catch(() => {});
  }
}

async function fixTextures(sender, { model, blend, materials, lost, meshes }) {
  if (fixing) return { error: "Blender is already working on a model." };
  if (!Array.isArray(materials) || !Array.isArray(meshes)) return { error: "Nothing to fix" };
  const pick = picker(sender);
  // The .blend file: the one dropped, else the one beside the model under its name, else the user shows where it is.
  let from = typeof blend === "string" && /\.blend$/i.test(blend) && fs.existsSync(blend) ? blend : null;
  const beside = typeof model === "string" && model ? path.resolve(model) : null;
  if (!from && beside) {
    const same = beside.replace(/\.[^.\\/]+$/, ".blend");
    if (fs.existsSync(same)) from = same;
  }
  if (!from) from = await pick("Choose the .blend file this model came from", "Blender file", "blend", beside ? path.dirname(beside) : undefined);
  if (!from) return { canceled: true };
  const { blender, error } = await askBlender(pick);
  if (error) return { error };
  if (fixing) return { error: "Blender is already working on a model." };
  fixing = true;
  let folder = null;
  try {
    folder = await fs.promises.mkdtemp(path.join(os.tmpdir(), "characterswap-fix-"));
    const job = path.join(folder, "job.json");
    const out = path.join(folder, "out");
    await fs.promises.mkdir(out);
    await fs.promises.writeFile(job, JSON.stringify({ materials: materials.map(String), lost: Array.isArray(lost) ? lost.map(String) : [], meshes: meshes.map(String) }));
    const tell = (text) => sender.isDestroyed() || sender.send("fix-step", text);
    tell("Opening the .blend file in Blender");
    const end = await runBlender(blender, from, FIX, [job, out], folder, tell);
    const file = path.join(out, "result.json");
    if (end || !fs.existsSync(file)) return { error: end || "Blender couldn't open that file." };
    const result = JSON.parse(await fs.promises.readFile(file, "utf8"));
    const images = {};
    for (const files of Object.values(result.baked))
      for (const f of [files.colour, files.normal]) if (f) images[f] = await fs.promises.readFile(path.join(out, path.basename(f)));
    return { ...result, images, blend: path.basename(from) };
  } catch (e) {
    return { error: e.message };
  } finally {
    fixing = null;
    if (folder) fs.promises.rm(folder, { recursive: true, force: true }).catch(() => {});
  }
}

function createWindow() {
  const win = new BrowserWindow({
    icon: path.join(__dirname, "..", "art", "icon.ico"),
    width: 1560,
    height: 940,
    ...settings.windowSize(),
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: "#06131b",
    title: "VicePeds Continued Importer",
    titleBarStyle: "hidden",
    titleBarOverlay: { color: "#0b202c", symbolColor: "#e6f7fd", height: 54 },
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  // Dropping a file outside the drop handlers must not navigate away from the app.
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.on("close", (e) => {
    if (!busy) return;
    e.preventDefault();
    dialog.showMessageBox(win, { type: "info", message: "Still working on the game's files", detail: "This window can be closed as soon as that's done." });
  });
  settings.keepWindow(win);
  win.loadFile(path.join(__dirname, "..", "index.html"));
}

// One window at a time: the remembered models can't be shared by two.
const only = app.requestSingleInstanceLock();
if (!only) app.quit();
app.on("second-instance", () => {
  const win = BrowserWindow.getAllWindows()[0];
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});
app.setAppUserModelId("Everest3111.VicePedsContinuedImporter");

app.whenReady().then(() => {
  if (!only) return;
  settings.useWork(ROOT);
  setTimeout(leaveNote, 3000);  // finding Python takes a moment: not before the window is up
  protocol.handle("csfile", (request) => {
    const url = new URL(request.url);
    const file = path.resolve(decodeURIComponent(url.pathname.slice(1)));
    if (!isAllowed(file)) return new Response("not allowed", { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });

  ipcMain.handle("list-resources", (_e, modelPath) => (typeof modelPath === "string" && modelPath ? listResources(modelPath) : []));

  ipcMain.handle("open-blend", (e, from) => openBlend(e.sender, from));
  ipcMain.handle("fix-textures", (e, what) => fixTextures(e.sender, what || {}));

  const orError = (f) => f().catch((e) => ({ error: e.message }));
  ipcMain.handle("animations", () => orError(async () => ({ paths: await animations() })));
  ipcMain.handle("animation", (_e, name) =>
    orError(async () => {
      await animations();
      if (!dictionaries.has(name)) throw new Error("The game has no such animation.");
      return { bytes: await archive(["cat", dictionaries.get(name)]) };
    }),
  );

  ipcMain.handle("game", (e, what) => game(e.sender, what || {}));

  // Projects: the page says what, the shell where. Save goes to the file that was opened or saved last, Save as asks.
  let projectFile = null;
  const autosaves = () => path.join(app.getPath("userData"), "autosaves"), FILTER = [{ name: "VicePeds Continued Importer project", extensions: ["vpproject"] }];
  ipcMain.handle("project-save", (e, { name, bytes, as }) =>
    orError(async () => {
      let to = as ? null : projectFile;
      if (!to) {
        const stem = String(name).replace(/[<>:"/\\|?*\p{C}]+/gu, " ").trim().slice(0, 80) || "Character";
        const r = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), { title: "Save the project", defaultPath: path.join(projectFile ? path.dirname(projectFile) : app.getPath("documents"), `${stem}.vpproject`), filters: FILTER });
        if (r.canceled || !r.filePath) return {};
        to = r.filePath;
      }
      projects.put(to, Buffer.from(bytes));
      projectFile = to;
      return { file: to };
    }),
  );
  ipcMain.handle("project-open", (e) =>
    orError(async () => {
      const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: "Open a project", defaultPath: projectFile ? path.dirname(projectFile) : app.getPath("documents"), filters: FILTER, properties: ["openFile"] });
      if (r.canceled || !r.filePaths[0]) return {};
      const bytes = await fs.promises.readFile(r.filePaths[0]);
      return { file: r.filePaths[0], bytes };
    }),
  );
  // Another model, or a project that opened well: what Save goes to now.
  ipcMain.handle("project-file", (_e, file) => void (projectFile = typeof file === "string" && /\.vpproject$/i.test(file) && settings.isFile(file) ? file : null));
  ipcMain.handle("autosaves", (_e, { action, id, save, keep } = {}) =>
    orError(async () => {
      if (action === "save") return projects.save(autosaves(), { ...save, bytes: save.bytes && Buffer.from(save.bytes) }, keep);
      if (action === "load") return projects.load(autosaves(), id);
      return { list: projects.list(autosaves()) };
    }),
  );
  ipcMain.handle("characters", (_e, change) => orError(async () => savedCharacters(change)));
  ipcMain.handle("dynamics", () => orError(async () => dynamics()));
  ipcMain.handle("physics", (_e, changes) => orError(async () => physicsSettings(changes)));

  settings.handle(ipcMain, findBlender);

  // Where Export saves: the last folder used, else the folder for characters (settings.cjs), else Documents.
  let lastSaveFolder = null;
  const saveFolder = () => lastSaveFolder || (settings.isFolder(settings.folder()) ? settings.folder() : app.getPath("documents"));
  // Straight into the folder for characters, beside a file of the same name that is there.
  const saveThere = async (name, extension, bytes) => {
    const stem = path.basename(name, "." + extension);
    for (let i = 1; ; i++) {
      const to = path.join(settings.folder(), `${stem}${i > 1 ? `_${i}` : ""}.${extension}`);
      try {
        await fs.promises.writeFile(to, bytes, { flag: "wx" });
        return to;
      } catch (e) {
        if (e.code !== "EEXIST" || i > 999) throw e;
      }
    }
  };

  ipcMain.handle("save-file", async (e, { name, bytes, filterName, extension }) => {
    if (!settings.get().ask && settings.isFolder(settings.folder())) return saveThere(name, extension, Buffer.from(bytes));
    const win = BrowserWindow.fromWebContents(e.sender);
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      defaultPath: path.join(saveFolder(), name),
      filters: [{ name: filterName, extensions: [extension] }],
    });
    if (canceled || !filePath) return null;
    await fs.promises.writeFile(filePath, Buffer.from(bytes));
    lastSaveFolder = path.dirname(filePath);
    return filePath;
  });

  const TEMPLATE = path.join(__dirname, "..", "template"), TEMPLATES = ["Template_Male.fbx", "Template_Female.fbx", "HOW-TO-TEMPLATE.txt"];
  ipcMain.handle("template", (_e, name) => {
    if (!TEMPLATES.includes(name)) throw new Error("no such template");
    return fs.promises.readFile(path.join(TEMPLATE, name));
  });
  ipcMain.handle("save-templates", (e) =>
    orError(async () => {
      const { canceled, filePaths } = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: "Where should the template skeletons go?", defaultPath: app.getPath("documents"), properties: ["openDirectory", "createDirectory"] });
      if (canceled || !filePaths[0]) return {};
      const there = TEMPLATES.filter((f) => fs.existsSync(path.join(filePaths[0], f)));
      if (there.length) throw new Error(`${there.join(" and ")} ${there.length > 1 ? "are" : "is"} in that folder already. Nothing was replaced: choose another folder.`);
      for (const f of TEMPLATES) await fs.promises.copyFile(path.join(TEMPLATE, f), path.join(filePaths[0], f), fs.constants.COPYFILE_EXCL);
      return { folder: filePaths[0] };
    }),
  );

  createWindow();
  app.on("activate", () => BrowserWindow.getAllWindows().length === 0 && createWindow());
});

app.on("window-all-closed", () => app.quit());
app.on("quit", () => fixing && fixing.kill && fixing.kill());
