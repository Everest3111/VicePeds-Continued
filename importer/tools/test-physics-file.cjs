// Checks which text the plugin is left with after installs, taking out and bringing back: node tools/test-physics-file.cjs
const fs = require("fs"), path = require("path"), os = require("os");
const src = fs.readFileSync(path.join(__dirname, "../electron/main.cjs"), "utf8"), a = src.indexOf("function savePhysics("), b = src.indexOf("async function game(sender");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "vpi-")), isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const { savePhysics, dynamics, saveNewPhysics, renameNewPhysics } = new Function("path", "fs", "settings", `${src.slice(a, b)}; return { savePhysics, dynamics, saveNewPhysics, renameNewPhysics };`)(path, fs, { vodkaFolder: () => root, isFile });
const at = (n) => path.join(root, "mods/ViceDynamics", n), read = (n) => (isFile(at(n)) ? fs.readFileSync(at(n), "utf8") : null);
let bad = 0; const check = (ok, what) => (ok ? console.log("PASS", what) : (bad++, console.log("FAIL", what)));
const A = "# Written by the importer A", B = "# Written by the importer B";
fs.mkdirSync(path.join(root, "mods/VicePhysics/characters"), { recursive: true }); fs.writeFileSync(path.join(root, "mods/VicePhysics/lucia.txt"), B); fs.writeFileSync(path.join(root, "mods/VicePhysics/characters/lucia B.txt"), B);
savePhysics({ jason: null, lucia: "B" }, null); check(read("lucia.txt") === B && !fs.existsSync(path.join(root, "mods/VicePhysics")), "a folder with the old name goes along");
savePhysics({ jason: null, lucia: null }, null); check(read("lucia.txt") === null, "   and what is in it is taken out like any other");
savePhysics({ jason: "A: x", lucia: null }, "jason", A); check(read("jason.txt") === A && read("lucia.txt") === null, "installed: his text");
savePhysics({ jason: "A: x", lucia: "B" }, "lucia", B); check(read("jason.txt") === A && read("lucia.txt") === B, "both");
savePhysics({ jason: null, lucia: "B" }, null); check(read("jason.txt") === null && read("lucia.txt") === B, "normal Jason: no text left for him, hers stays");
savePhysics({ jason: "A: x", lucia: "B" }, null); check(read("jason.txt") === A, "brought back: his text is back");
// new characters: a file each, under the name of the .character file
const asi = path.join(root, "mods/ViceDynamics.asi"), N = "New Characters/Some One.txt", C = path.join(root, "mods/Custom Characters/Some One.character");
check(!dynamics().there, "no ViceDynamics there");
fs.writeFileSync(asi, "six more bones in between"); check(dynamics().smooth && !dynamics().fresh, "an older ViceDynamics is told apart");
fs.writeFileSync(asi, "six more bones in between ViceDynamics\\New Characters\\*.txt"); check(dynamics().fresh, "and one that reads the files of new characters");
saveNewPhysics(C, A); check(read(N) === A && read("jason.txt") === A, "a new character: its own text, the others stay");
renameNewPhysics("Some One.character", "Else.character"); check(read(N) === null && read("New Characters/Else.txt") === A, "renamed: the text goes along");
saveNewPhysics(C, B); saveNewPhysics(C, ""); check(read(N) === null, "saved again without moving parts: no text left");
fs.writeFileSync(at(N), "by hand"); saveNewPhysics(C, ""); check(read(N) === "by hand", "one written by hand stays"); saveNewPhysics(C, A); check(read(N) === A && read(N + ".bak") === "by hand", "   or is kept as .bak");
savePhysics({ jason: "A: x", lucia: "B" }, "jason", ""); check(read("jason.txt") === null, "installed again without moving parts: none");
fs.writeFileSync(at("jason.txt"), "mine"); savePhysics({ jason: null, lucia: null }, null); check(read("jason.txt") === "mine" && read("lucia.txt") === null, "one written by hand stays");
savePhysics({ jason: "A: x", lucia: null }, "jason", A); check(read("jason.txt") === A && read("jason.txt.bak") === "mine", "   and is kept as .bak when a character comes");
// the settings of the game's menu, saved under the old page's name
const pa = src.indexOf("function physicsSettings("), pb = src.indexOf("async function game(sender");
const physicsSettings = new Function("path", "fs", "settings", "gameRuns", `${src.slice(pa, pb)}; return physicsSettings;`)(path, fs, { vodkaFolder: () => root, isFile }, () => false);
const ini = path.join(root, "mods/Kerosene/addons/local.vicephysics/values.ini"); fs.mkdirSync(path.dirname(ini), { recursive: true }); fs.writeFileSync(path.join(root, "mods/Kerosene.asi"), "");
fs.writeFileSync(ini, "# x\nVicePhysics/Floaty Motion=1\nVicePhysics/Tail Movement=0\nViceDynamics/Tail Movement=1\n");
let v = physicsSettings().values; check(v["ViceDynamics/Floaty Motion"] === 1 && v["ViceDynamics/Tail Movement"] === 1 && !("VicePhysics/Floaty Motion" in v), "old values are read under the new name");
check(fs.readFileSync(ini, "utf8").includes("VicePhysics/"), "   and reading changes nothing");
physicsSettings({ "ViceDynamics/Floaty Motion": 0 }); check(fs.readFileSync(ini, "utf8") === "# x\nViceDynamics/Floaty Motion=0\nViceDynamics/Tail Movement=1\n", "saving writes the new name, each row once");
fs.rmSync(root, { recursive: true }); console.log(bad ? `${bad} FAILED` : "ALL PASSED"); process.exit(bad ? 1 : 0);
