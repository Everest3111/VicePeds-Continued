// VicePeds Continued Importer (built on the VicePeds Importer, MIT): drop a rigged character, map its bones, fit it to GTA VI's skeleton, test, export.
import * as THREE from "three";
import { Viewer } from "./viewer.js";
import { loadFiles, describeSource, describeLooks, checkSource, FORMATS, MODEL_EXT } from "./source.js";
import { fixJob, applyFix, dropGlass, glassMeshes, stillBlank } from "./textures.js";
import { SLOTS, SLOT, autoMap } from "./bonemap.js";
import { MOVING, findMoving, PART } from "./moving.js";
import { springParts, freeName, cleanName, NORMAL, VALUES, MOST_GROUPS, heavy } from "./added.js";
import { shapeNames, blinkShapes, NO_BLINK } from "./eyes.js";
import { FACES, faceShapes, findJaw, NO_FACE } from "./faces.js";
import { canAdd, isMissing, otherSide } from "./placing.js";
import { fit, FitError, bakeMesh } from "./fit.js";
import { TARGETS } from "./skeleton.js";
import { TestMotion } from "./motion.js";
import { physicsPanel } from "./physicspanel.js";
import { trackerPanel } from "./trackerpanel.js";
import { animationPanel, leadMotion, toThree } from "./gameanims.js";
import { rigPanel } from "./rigpanel.js";
import { texturePanel } from "./texturepanel.js";
import { isPicture } from "./materials.js";
import { EXPORTERS } from "./exporters/index.js";
import { settingsWindow, keepButton, remembered, AUTOSAVE, numberOf } from "./settings.js";
import { PROJECT_EXT, modelBytes, restoreBumps, looksOf, pack, unpack } from "./project.js";

const host = window.csHost || null;
const $ = (id) => document.getElementById(id);

const state = {
  src: null,
  map: new Map(),
  placed: new Map(), // joints put in place by hand: slot -> share of the height (placing.js), or null for a guess
  moving: new Map(), // tail, ears and hair for ViceDynamics: part -> its first bone (moving.js); empty: they stay stiff
  added: { added: [], around: [] }, // dynamics on any other bone, and what those stay out of (added.js)
  face: {}, // expression -> the shape chosen for it; not there: found by itself (faces.js). on: with expressions, not only talking
  past: [], // the mapping and placed joints before each change, for Undo
  placing: false,
  target: TARGETS.male,
  fitted: null,
  motion: null,
  mixer: null,
  action: null, // the game animation playing
  clips: [],
  selected: null,
};
window.__cs = state; // for debugging from the dev tools
state.lib = { THREE, fit, autoMap, TARGETS, bakeMesh, loadFiles, describeSource, EXPORTERS, exportBytes: (e) => exportBytes(e), open: (...a) => openFiles(...a) };

const viewer = new Viewer($("canvas"));
viewer.setFloor(state.target.feetY);
state.viewer = viewer;
viewer.setGameSkeleton(state.target);

// ---------- status ----------
function status(text, isError, isOk) {
  $("status").textContent = text;
  $("status").classList.toggle("err", !!isError);
  $("status").classList.toggle("ok", !!isOk && !isError);
}

// ---------- steps: Load, Map bones, Check fit, Install ----------
const missingRequired = () => SLOTS.filter((s) => isMissing(s, state.map, state.placed));
function updateSteps() {
  const done = {
    load: !!state.src,
    map: !!state.src && state.src.bones.length > 0 && missingRequired().length === 0,
    fit: !!state.fitted,
    game: !!state.installed,
  };
  let nowSet = false;
  for (const el of $("steps").querySelectorAll("span")) {
    const d = done[el.dataset.step];
    el.classList.toggle("done", d);
    el.classList.toggle("now", !d && !nowSet);
    if (!d) nowSet = true;
  }
}

// The mapping panel's summary: how many of the needed bones are mapped, and which are missing.
function renderSummary() {
  const el = $("mapSummary");
  if (!state.src || !state.src.bones.length) return el.classList.add("hidden");
  const required = SLOTS.filter((s) => s.required);
  const missing = missingRequired();
  const all = SLOTS.filter((s) => state.map.has(s.id) || state.placed.has(s.id)).length;
  const pct = Math.round((100 * (required.length - missing.length)) / required.length);
  el.classList.remove("hidden");
  el.classList.toggle("bad", missing.length > 0);
  el.innerHTML = `<b>${required.length - missing.length} / ${required.length}</b> needed bones mapped · ${all} / ${SLOTS.length} in all
    <div class="bar"><i style="width:${pct}%"></i></div>` +
    (missing.length ? `<div class="miss">Missing: ${missing.map((s) => (/^(Left|Right) /.test(s.group) ? s.group.split(" ")[0] + " " : "") + s.label.toLowerCase()).join(", ")}</div>` : `<div style="color:var(--good)">Every needed bone is mapped</div>`);
}
function list(el, items) {
  el.replaceChildren(
    ...items.map((it) => {
      const li = document.createElement("li");
      li.className = it.level;
      li.textContent = it.text;
      return li;
    }),
  );
}

// ---------- header controls ----------
for (const t of Object.values(TARGETS)) $("target").add(new Option(t.label, t.kind));
$("target").onchange = () => {
  state.target = TARGETS[$("target").value];
  viewer.setFloor(state.target.feetY);
  viewer.setGameSkeleton(state.target);
  physics.render();
  trackerFits();
  if (state.src) list($("checks"), checkSource(state.src, state.target));
  refit();
};
$("heightMode").onchange = () => {
  const custom = $("heightMode").value === "custom";
  $("heightValue").classList.toggle("hidden", !custom);
  $("heightUnit").classList.toggle("hidden", !custom);
  refit();
};
$("heightValue").oninput = () => refit();

// ---------- view toolbar ----------
// In a narrow window it takes two rows, and the panels under it move down.
const toolbar = document.querySelector(".toolbar");
new ResizeObserver(() => $("view").style.setProperty("--under", `${toolbar.offsetHeight + 20}px`)).observe(toolbar);
for (const b of $("viewMode").querySelectorAll("button"))
  b.onclick = () => {
    $("viewMode").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    viewer.setMode(b.dataset.mode);
    updateLabels();
  };
function updateLabels() {
  const both = viewer.mode === "both" && state.src && state.fitted;
  $("labels").classList.toggle("hidden", !both);
}
$("showBones").onclick = () => {
  viewer.showBones = !viewer.showBones;
  $("showBones").classList.toggle("on", viewer.showBones);
  viewer.layout();
};
$("showGame").onclick = () => {
  viewer.showGame = !viewer.showGame;
  $("showGame").classList.toggle("on", viewer.showGame);
  viewer.layout();
};
$("motion").onclick = () => (state.motion || state.lead ? setMotion(false) : startMotion());
$("motionKind").onchange = () => startMotion();
// Stand, walk, run and sprint are the game's own when the game is here, else simple ones made here (motion.js).
async function startMotion() {
  const kind = $("motionKind").value;
  if (!state.fitted) return;
  if (kind === "bend" || !host?.animations) return setMotion(true);
  setMotion(false);
  const fitted = state.fitted, wanted = (state.wanted = {});
  let clip = null;
  try {
    clip = await leadMotion(host, state.target, kind);
  } catch (e) {
    console.warn(e);
  }
  if (state.wanted !== wanted || state.fitted !== fitted) return;  // something else was started meanwhile
  if (!clip) return setMotion(true);
  anims.forget();
  const made = toThree(clip, fitted, state.target, true);
  playClip(made.clip, 1, made.pace);
  state.lead = true;
  $("motion").classList.add("on");
  $("motion").textContent = "■ Stop motion";
}
function setMotion(on) {
  if (on) setPlacing(false);
  stopClip();
  state.wanted = null;
  if (state.motion) state.motion.rest();
  state.motion = on && state.fitted ? new TestMotion(state.fitted, $("motionKind").value, 0, physics.settings) : null;
  $("motion").classList.toggle("on", !!state.motion);
  $("motion").textContent = state.motion ? "■ Stop motion" : "▶ Test motion";
}
viewer.onTick((dt) => {
  if (state.motion) state.motion.update(dt);
  if (state.mixer) {
    state.mixer.update(dt);
    state.sway?.overlay(dt); // the tail, ears and hair, which the game's animations know nothing of
  }
  anims.tick();
});

// ---------- the ViceDynamics settings ----------
const physics = physicsPanel({
  host, status,
  who: () => (state.target.kind === "female" ? "lucia" : "jason"),
  added: () => state.added.added,
  // A slider of an added part: the fitted model holds the same numbers, only its text has to be written again.
  tuned: () => {
    saveMap();
    if (state.fitted) state.fitted.physics = state.fitted.describe();
  },
  // A change is seen on a body that moves.
  started: () => {
    if (!state.fitted || state.motion || state.mixer) return;
    if ($("motionKind").value === "bend") $("motionKind").value = "walk";
    startMotion();
  },
});
$("physics").onclick = () => {
  if (anims.shown) showAnims(false);
  if (textures.shown) textures.close();
  // Its panel stands where the original model does.
  tracker.show(false);
  if (!physics.shown && viewer.mode !== "fitted") $("viewMode").querySelector('[data-mode="fitted"]').click();
  physics.show(!physics.shown);
};

// ---------- the ankle tracker ----------
let motionBefore = false, bonesBefore = null;
const tracker = trackerPanel({
  fitted: () => state.fitted,
  lucia: () => state.target.kind === "female",
  // It is put on the character standing at rest; what was playing goes on after.
  atRest: () => ((motionBefore = !!(state.motion || state.lead)), setMotion(false), stopClip(), restPose()),
  again: () => motionBefore && startMotion(),
  changed: () => saveMap(),
  // Close to the shin, from the side it sits on, without the bones over it; and back again.
  look: (shin) => {
    const at = shin.getWorldPosition(new THREE.Vector3()), foot = state.fitted.bones.get("SKEL_R_Foot").getWorldPosition(new THREE.Vector3()), size = state.fitted.height;
    if (bonesBefore === null) (bonesBefore = viewer.showBones), viewer.showBones && $("showBones").click();
    viewer.flight = null;
    viewer.controls.target.copy(at.lerp(foot, 0.7));
    viewer.camera.position.copy(viewer.controls.target).add(new THREE.Vector3(-0.42, 0.1, 0.42).multiplyScalar(size));
    viewer.controls.update();
  },
  away: () => {
    if (bonesBefore !== null && bonesBefore !== viewer.showBones) $("showBones").click();
    if (bonesBefore !== null) viewer.frame();
    bonesBefore = null;
  },
});
$("tracker").onclick = () => {
  if (anims.shown) showAnims(false);
  if (textures.shown) textures.close();
  physics.show(false);
  if (!tracker.shown && viewer.mode !== "fitted") $("viewMode").querySelector('[data-mode="fitted"]').click();
  tracker.show(!tracker.shown);
};
function trackerFits() {
  const on = state.target.kind === "female";
  $("tracker").classList.toggle("hidden", !on);
  if (!on && tracker.shown) tracker.show(false);
}

// ---------- game animations: from the game's files (gameanims.js), or a file that has them ----------
const anims = animationPanel({
  host, status,
  fitted: () => state.fitted,
  target: () => state.target,
  action: () => state.action,
  play: playClip,
  stop: stopClip,
});
$("loadAnim").onclick = () => showAnims(!anims.shown);
let modeBefore = "both";
function showAnims(on) {
  if (on === anims.shown) return;
  if (on) setPlacing(false), textures.close(), physics.show(false), tracker.show(false);
  if (on && textures.shown) return;
  // The panel stands where the original model does: only the fitted one is shown while it's open.
  if (on) modeBefore = viewer.mode;
  if (on ? modeBefore !== "fitted" : viewer.mode === "fitted") $("viewMode").querySelector(`[data-mode="${on ? "fitted" : modeBefore}"]`).click();
  anims.show(on);
  $("loadAnim").classList.toggle("on", on);
}
$("animClose").onclick = () => showAnims(false);
if (!host) $("loadAnim").title = "Reading the game's files needs the desktop app";
$("animFile").onclick = () => $("animInput").click();
$("animInput").onchange = async () => {
  const file = $("animInput").files[0];
  $("animInput").value = "";
  if (!file || !state.fitted) return;
  try {
    status(`Reading ${file.name}…`);
    const loaded = await loadFiles([file], host);
    const names = new Set(state.fitted.bones.keys());
    const clips = [];
    for (const clip of loaded.animations) {
      const tracks = clip.tracks.filter((t) => {
        const node = t.name.slice(0, t.name.lastIndexOf("."));
        const prop = t.name.slice(t.name.lastIndexOf(".") + 1);
        if (!names.has(node)) return false;
        // Turns only: game animations carry the game character's bone lengths, which would undo the fit.
        return prop === "quaternion" || (prop === "position" && node === "SKEL_ROOT");
      });
      if (tracks.length) clips.push(new THREE.AnimationClip(clip.name, clip.duration, tracks));
    }
    if (!clips.length) {
      status(
        loaded.animations.length
          ? `${file.name} has animations, but not on GTA VI bone names. Export animations from the game with SixNG.`
          : `${file.name} has no animations.`,
        true,
      );
      return;
    }
    state.clips = clips;
    $("clips").replaceChildren(...clips.map((c, i) => new Option(`${c.name || "animation"} (${c.duration.toFixed(1)} s)`, i)));
    $("clips").classList.remove("hidden");
    anims.forget();
    playClip(clips[0]);
    status(`${clips.length} animation${clips.length === 1 ? "" : "s"} loaded from ${file.name}.`);
  } catch (e) {
    status(e.message, true);
  }
};
$("clips").onchange = () => {
  anims.forget();
  playClip(state.clips[Number($("clips").value)]);
};
function playClip(clip, speed, pace) {
  setMotion(false);
  stopClip();
  if (!state.fitted || !clip) return;
  state.sway = new TestMotion(state.fitted, "sway", pace, physics.settings);
  state.mixer = new THREE.AnimationMixer(state.fitted.root);
  state.action = state.mixer.clipAction(clip).setEffectiveTimeScale(speed ?? Number($("animSpeed").value)).play();
}
function stopClip() {
  if (!state.mixer) return;
  state.mixer.stopAllAction();
  state.mixer = state.action = state.sway = null;
  if (state.lead) {
    state.lead = false;
    $("motion").classList.remove("on");
    $("motion").textContent = "▶ Test motion";
  }
  restPose();
  anims.stopped();
}
function restPose() {
  if (!state.fitted) return;
  for (const [n, q] of state.fitted.restLocal) state.fitted.bones.get(n).quaternion.copy(q);
  for (const [n, p] of state.fitted.restPos) state.fitted.bones.get(n).position.copy(p);
  state.fitted.root.updateMatrixWorld(true);
}

// ---------- loading ----------
$("drop").onclick = () => $("fileInput").click();
$("fileInput").onchange = () => {
  const files = [...$("fileInput").files];
  $("fileInput").value = "";
  if (files.length) openFiles(files);
};
let dragDepth = 0;
window.addEventListener("dragenter", (e) => {
  e.preventDefault();
  dragDepth++;
  document.body.classList.add("dragging");
});
window.addEventListener("dragleave", () => {
  if (--dragDepth <= 0) {
    dragDepth = 0;
    document.body.classList.remove("dragging");
  }
});
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", async (e) => {
  e.preventDefault();
  if (gameState.busy) return document.body.classList.remove("dragging");
  dragDepth = 0;
  document.body.classList.remove("dragging");
  const part = textures.partAt(e.target);
  const files = await droppedFiles(e.dataTransfer);
  if (files.length) openFiles(files, host, part);
});

// Files from a drop, including the contents of dropped folders.
async function droppedFiles(dt) {
  const entries = [...dt.items].map((i) => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
  if (!entries.length) return [...dt.files];
  const out = [];
  const walk = async (entry, depth) => {
    if (entry.isFile) out.push(await new Promise((res, rej) => entry.file(res, rej)));
    else if (entry.isDirectory && depth < 4) {
      const reader = entry.createReader();
      let batch;
      do {
        batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        for (const e of batch) await walk(e, depth + 1);
      } while (batch.length);
    }
  };
  for (const e of entries) await walk(e, 0);
  // A dropped file keeps its path for finding textures next to it; a file from a folder doesn't need to.
  const direct = [...dt.files];
  return out.map((f) => direct.find((d) => d.name === f.name && d.size === f.size) || f);
}

// PART: the part in the textures panel they were dropped on.
async function openFiles(files, via = host, part) {
  const project = files.find((f) => f.name.toLowerCase().endsWith(`.${PROJECT_EXT}`));
  if (project) return openProject(new Uint8Array(await project.arrayBuffer()), host?.pathForFile?.(project) || "");
  const model = files.find((f) => MODEL_EXT.test(f.name));
  const blendFile = files.find((f) => /\.blend$/i.test(f.name));
  const blend = (blendFile && host?.pathForFile?.(blendFile)) || "";
  // The .blend file of the model that's open brings its colours back; any other is a model to open.
  if (!model && blendFile && state.src && state.src.format !== "BLEND") {
    const [a, b] = [state.src.name, blendFile.name.replace(/\.blend$/i, "")].map((n) => n.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ""));
    if (a && b && (a.includes(b) || b.includes(a)) && (await fixTextures(blend)) !== "nothing") return;
  }
  // Pictures alone are for the model that's open.
  if (!model && !blendFile && files.some((f) => isPicture(f.name))) {
    if (state.src) return textures.add(files, part);
    return status("Open the model first, then drop its pictures.", true);
  }
  if (!model && !blendFile) {
    const mtl = files.some((f) => /\.mtl$/i.test(f.name));
    status(mtl ? "That's only the materials. Drop the .obj file: it finds its .mtl in the same folder by itself." : `Drop an ${FORMATS} (with its textures, if they're in another folder).`, true);
    return;
  }
  status(model ? `Loading ${model.name}…` : `Opening ${blendFile.name} with Blender…`);
  try {
    const loaded = await loadFiles(files, via);
    const src = describeSource(loaded);
    if (!src.meshes.length) throw new Error(`There's no 3D model in ${loaded.fileName}. It may be damaged or empty.`);
    src.blend = blend;
    await autosave(); // of what was open before
    setSource(src);
    host?.projectFile?.(null);
  } catch (e) {
    console.error(e);
    status(e.message || String(e), true);
  }
}

// ---------- projects ----------
const chosen = () => {
  const { src } = state, name = (i) => src.info[i].name;
  return { version: 1, name: src.name, fileName: src.fileName, format: src.format, rigged: !!src.rigged, target: state.target.kind, heightMode: $("heightMode").value, height: $("heightValue").value,
    map: [...state.map].map(([slot, i]) => [slot, name(i)]), placed: [...state.placed], moving: [...state.moving].map(([id, i]) => [id, name(i)]), added: { added: state.added.added.map((g) => ({ ...g, roots: g.roots.map(name) })), around: state.added.around.map((c) => ({ ...c, bone: name(c.bone) })) }, blink: state.blink || "", face: { ...state.face }, own: $("gameOwn").checked, body: $("gameBody").checked, tracker: { ...tracker.want } };
};
async function openProject(bytes, file, unpacked) {
  try {
    const { choices: c, model } = unpacked || unpack(bytes);
    status(`Opening ${c.name}…`);
    const loaded = await loadFiles([new File([model], "project.glb")], null);
    restoreBumps(loaded.root);
    const src = describeSource({ ...loaded, fileName: String(c.fileName || "Character"), format: String(c.format || "GLB") });
    if (!src.meshes.length) throw new Error("There's no model in this project.");
    if (c.rigged) src.rigged = true;
    await autosave();
    if (TARGETS[c.target]) ($("target").value = c.target), (state.target = TARGETS[c.target]), viewer.setGameSkeleton(state.target), physics.render(), trackerFits();
    if (["model", "target", "custom"].includes(c.heightMode)) $("heightMode").value = c.heightMode;
    if (Number(c.height) > 0) $("heightValue").value = c.height;
    for (const id of ["heightValue", "heightUnit"]) $(id).classList.toggle("hidden", $("heightMode").value !== "custom");
    $("gameOwn").checked = c.own !== false;
    $("gameBody").checked = c.body !== false;
    setSource(src);
    const at = new Map(src.info.map((b, i) => [b.name, i])), bones = (l, ok) => new Map((l || []).filter(([id, n]) => ok(id) && at.has(n)).map(([id, n]) => [id, at.get(n)]));
    tracker.want = c.tracker;
    state.map = bones(c.map, (id) => SLOT.has(id));
    state.moving = bones(c.moving, (id) => MOVING.some((m) => m.id === id));
    state.added = readAdded(c.added, src) || { added: [], around: [] };
    state.face = readFace(c.face, src);
    state.blink = c.blink === NO_BLINK || shapeNames(src).includes(c.blink) ? c.blink : "";
    if (c.blink === undefined) for (const [id, i] of findMoving(src.info, state.map)) if (PART.get(id).kind === "eye") state.moving.set(id, i);
    state.placed = new Map((c.placed || []).filter(([id, p]) => SLOT.has(id) && (p === null || (Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)))));
    afterChange();
    host?.projectFile?.(file || null);
    kept.said = JSON.stringify(chosen()) + looksOf(src);
    const said = `${c.name} is open again, with everything set as it was saved.`;
    status(said, false, true);
    setTimeout(() => state.src === src && state.fitted && status(said, false, true), 400); // the fit says its own in between
    return true;
  } catch (e) {
    console.error(e);
    status(e.message || String(e), true);
    return false;
  }
}
// The model's bytes take a moment to make: kept until its shape or a picture changes.
const kept = { looks: null, bytes: null, model: null, said: null, busy: null };
async function modelNow() {
  const looks = looksOf(state.src);
  if (kept.looks !== looks) Object.assign(kept, { bytes: await modelBytes(state.src), looks, model: null });
  return kept.bytes;
}
async function saveProject(as) {
  if (!state.src || !host?.projectSave) return;
  $("projSave").disabled = true;
  try {
    status("Saving the project…");
    const r = await host.projectSave({ name: state.src.name, as, bytes: pack(chosen(), await modelNow()) });
    if (r.error) throw new Error(r.error);
    status(r.file ? `Saved ${r.file}.` : "Nothing saved.", false, !!r.file);
  } catch (e) {
    console.error(e);
    status(`The project wasn't saved: ${e.message}`, true);
  }
  $("projSave").disabled = !state.src;
}
$("projSave").onclick = (e) => saveProject(e.shiftKey);
$("projOpen").onclick = async () => {
  if (!host?.projectOpen) return $("fileInput").click();
  const r = await host.projectOpen();
  if (r.error) return status(r.error, true);
  if (r.bytes) openProject(r.bytes, r.file);
};

// Every few minutes, when something changed since the last time, and before another model takes this one's place.
function autosave() {
  if (kept.busy) return kept.busy;
  if (!state.src || !host?.autosaves || !numberOf(AUTOSAVE.every)) return Promise.resolve();
  const said = JSON.stringify(chosen()) + looksOf(state.src);
  if (said === kept.said) return Promise.resolve();
  return (kept.busy = (async () => {
    try {
      const choices = chosen(), keep = numberOf(AUTOSAVE.keep), bytes = await modelNow();
      let r = kept.model ? await host.autosaves({ action: "save", keep, save: { choices, model: kept.model } }) : { need: true };
      if (r.need) r = await host.autosaves({ action: "save", keep, save: { choices, bytes } });
      if (r.error) throw new Error(r.error);
      kept.model = r.model;
      kept.said = said;
      await showAutosaves();
    } catch (e) {
      console.error(e);
      status(`Autosave didn't work: ${e.message}`, true);
    } finally {
      kept.busy = null;
    }
  })());
}
let lastTry = Date.now();
setInterval(() => {
  const every = numberOf(AUTOSAVE.every);
  if (!every || Date.now() - lastTry < every * 60000 || gameState.busy || rigger.shown || fixing) return;
  lastTry = Date.now();
  autosave();
}, 5000);
state.lib.autosave = autosave;
const clock = (t) => { const d = new Date(t), today = new Date().toDateString() === d.toDateString(); return `${today ? "today" : d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`; };
async function showAutosaves() {
  if (!host?.autosaves) return;
  const { list: all = [] } = await host.autosaves();
  $("autoList").classList.toggle("hidden", !all.length);
  if (all.length) $("autoList").textContent = `Autosaves (${all.length}): last ${clock(all[0].time)}, ${all[0].name}`;
  $("autoRows").replaceChildren(...all.map((a) => {
    const b = document.createElement("button"), when = document.createElement("small");
    b.textContent = a.name;
    when.textContent = clock(a.time);
    b.append(when);
    b.onclick = async () => {
      const r = await host.autosaves({ action: "load", id: a.id });
      if (r.error) return status(r.error, true);
      $("autoBox").classList.remove("open");
      openProject(null, "", { choices: r.choices, model: new Uint8Array(r.model) });
    };
    return b;
  }));
}
$("autoList").onclick = () => showAutosaves().then(() => $("autoBox").classList.add("open"));
$("autoClose").onclick = () => $("autoBox").classList.remove("open");
showAutosaves();
window.addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || gameState.busy) return;
  const k = e.key.toLowerCase();
  if (k === "s") e.preventDefault(), saveProject(e.shiftKey);
  else if (k === "o") e.preventDefault(), $("projOpen").click();
}, true);

// ---------- colours lost on the way out of Blender ----------
let fixing = false;
function showFix() {
  const src = state.src;
  const lost = !!src && !src.fixed && (src.stats.plain.part > 0.02 || !src.stats.textures.length || src.partly || glassMeshes(src).length > 0);
  $("rigModel").disabled = !src || !src.meshes.length;
  $("rigModel").textContent = src && src.bones.length ? "Make a new rig" : "Rig model";
  $("rigModel").classList.toggle("wanted", !!src && !src.bones.length && src.meshes.length > 0);
  $("fixTextures").disabled = !src || !src.meshes.length || fixing;
  $("fixTextures").classList.toggle("wanted", lost && !fixing);
  $("fixTextures").textContent = fixing ? "Fixing textures…" : src?.fixed ? "Textures fixed ✓" : "Fix textures";
}

// Resolves to "nothing" when the .blend file had nothing to bring back.
async function fixTextures(blend) {
  const src = state.src;
  if (!src || fixing) return;
  const rigging = rigger.shown;
  if (rigging) rigger.close(); // the dots are kept
  if (rigger.shown) return;
  if (!host?.fixTextures) return status("Fix textures works in the desktop app: it needs Blender.", true);
  fixing = true;
  showFix();
  status("Looking for the model's .blend file…");
  let said = null;
  try {
    const result = await host.fixTextures({ model: src.path, blend: blend || src.blend || "", ...fixJob(src) });
    if (state.src !== src) return; // another model was opened meanwhile
    if (result.canceled) return status("No .blend file chosen. Nothing was changed.");
    if (result.error) return (said = result.error);
    const skipped = Object.entries(result.skipped || {});
    const changed = await applyFix(src, result);
    const glass = dropGlass(src);
    textures.refresh();
    src.fixed = changed + glass.length > 0;
    Object.assign(src.stats, describeLooks(src.meshes), { meshes: src.meshes.length });
    src.notes = [
      ...(changed ? [{ level: "ok", text: `Colours of ${changed} material${changed === 1 ? "" : "s"} brought back from ${result.blend}` }] : []),
      ...(glass.length ? [{ level: "info", text: `Left out ${glass.length} clear layer${glass.length === 1 ? "" : "s"} the game would draw solid: ${glass.slice(0, 3).join(", ")}` }] : []),
      ...skipped.slice(0, 4).map(([name, why]) => ({ level: "warn", text: `${name} stays as it was: ${why}` })),
    ];
    list($("checks"), checkSource(src, state.target));
    doFit();
    status(
      changed ? `Textures fixed: ${changed} material${changed === 1 ? "" : "s"} from ${result.blend}. Export or install to keep them.`
        : glass.length ? "The colours were fine already. The clear layers are gone."
        : skipped.length ? `Nothing could be fixed: ${skipped[0][0]}, ${skipped[0][1]}` : "Nothing to fix: the .blend file has the same colours as this model.",
      !changed && !glass.length && skipped.length > 0,
    );
    if (!changed && !glass.length) return "nothing";
  } catch (e) {
    console.error(e);
    said = e.message || String(e);
  } finally {
    fixing = false;
    showFix();
    if (rigging && state.src === src && !textures.shown) {
      const text = $("status").textContent;
      Promise.resolve(rigger.open()).then(() => !said && status(text));
    }
    if (said) status(`Textures weren't fixed. ${said}`, true);
  }
}
$("fixTextures").onclick = () => (textures.shown ? textures.close() : textures.open());
$("texBlend").onclick = () => fixTextures();
$("texBlend").classList.toggle("hidden", !host?.fixTextures);
$("rigModel").onclick = () => {
  if (rigger.shown) return rigger.close();
  if (textures.shown) textures.close(); // which opens the rig for a model without bones
  rigger.open();
};
host?.onFixStep?.((text) => status(`${text}…`));

function disposeObject(root, withTextures) {
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    for (const m of o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []) {
      if (withTextures) for (const v of Object.values(m)) if (v && v.isTexture) v.dispose();
      m.dispose();
    }
  });
}

// The screen that gives a model bones (rigpanel.js).
const rigger = rigPanel({
  viewer,
  status,
  source: () => state.src,
  before() {
    setPlacing(false);
    showAnims(false);
    setMotion(false);
    stopClip();
    viewer.mark(null, null);
  },
  done(src) {
    // The joints the model now has bones for are where the dots were; ones added by hand (fingers) stay.
    setSource(src, true);
    for (const id of [...state.placed.keys()]) if (state.map.has(id)) state.placed.delete(id);
    saveMap();
    renderSlots();
  },
  cancelled() {
    state.fresh = false;
    doFit();
    viewer.frame();
    if (!state.src.bones.length) status("No bones yet. Press Rig model to go on.");
  },
});
state.rigger = rigger;

// The screen that puts pictures on the model's parts (texturepanel.js).
const textures = texturePanel({
  viewer,
  host,
  status,
  source: () => state.src,
  busy: () => fixing,
  before() {
    if (fixing) return false;
    if (rigger.shown) rigger.close(); // the dots are kept; it opens again afterwards
    if (rigger.shown) return false;
    setPlacing(false);
    showAnims(false);
    modeBefore = viewer.mode;
    if (state.fitted && viewer.mode !== "fitted") $("viewMode").querySelector('[data-mode="fitted"]').click();
  },
  changed(fixed) {
    const src = state.src;
    Object.assign(src.stats, describeLooks(src.meshes));
    // Not called fixed before nearly all of it has its picture.
    src.fixed = !!fixed && src.stats.plain.part <= 0.02 && stillBlank(src) <= 0.02;
    src.partly = !!fixed && !src.fixed;
    if (src.notes) src.notes = src.notes.filter((n) => !/material file|matched by their names/.test(n.text));
    list($("checks"), checkSource(src, state.target));
    if (src.bones.length) doFit();
    showFix();
  },
  closed() {
    if (modeBefore !== viewer.mode) $("viewMode").querySelector(`[data-mode="${modeBefore}"]`).click();
    viewer.frame();
    if (!state.src.bones.length) return rigger.open();
    status("Export or install to keep the pictures: the model's own file stays as it was.");
  },
});
state.textures = textures;

// SAMELOOK: it's the same model with other bones, and goes on using its materials and textures.
function setSource(src, sameLook) {
  rigger.forget();
  textures.forget(sameLook);
  setMotion(false);
  stopClip();
  anims.forget();
  showAnims(false);
  state.clips = [];
  state.past = [];
  state.selected = null;
  $("clips").classList.add("hidden");
  if (state.fitted) {
    disposeObject(state.fitted.root, false);
    state.fitted = null;
    viewer.setFitted(null);
  }
  if (state.src && sameLook) state.src.norm.traverse((o) => o.geometry?.dispose());
  else if (state.src) disposeObject(state.src.norm, true);
  state.src = src;
  showOriginalSize(src); // so it stands in view while it is being fitted
  viewer.setOriginal(src.norm);
  viewer.frame();
  $("empty").classList.add("hidden");
  $("fileName").textContent = src.fileName;
  list($("checks"), checkSource(src, state.target));
  showFix();
  $("projSave").disabled = !host?.projectSave;
  $("autoMap").disabled = $("clearMap").disabled = !src.bones.length;
  state.installed = false;

  state.map = autoMap(src.info, state.target);
  state.moving = new Map();
  const saved = loadSavedMap(src);
  if (saved) state.map = saved;
  state.placed = loadPlaced(src);
  state.moving = loadMoving(src);
  state.added = loadAdded(src);
  state.blink = loadBlink(src);
  state.face = loadFace(src);
  try {
    tracker.want = JSON.parse(localStorage.getItem(mapKey(src) + ":tracker") || "null");
  } catch {
    tracker.want = null;
  }
  state.fresh = true;
  renderSlots();
  refit(true);
}

// ---------- bone mapping ----------
const mapKey = (src) => {
  let h = 0;
  for (const c of src.info.map((b) => b.name).join("|")) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0;
  // Models rigged here all have the same bone names.
  return `cs-map:${src.bones.length}:${h}${src.rigged ? `:${src.fileName}` : ""}`;
};
function saveMap() {
  if (!state.src) return;
  const names = Object.fromEntries([...state.map].map(([slot, i]) => [slot, state.src.info[i].name]));
  try {
    localStorage.setItem(mapKey(state.src), JSON.stringify(names));
    localStorage.setItem(mapKey(state.src) + ":placed", JSON.stringify([...state.placed]));
    localStorage.setItem(mapKey(state.src) + ":tracker", JSON.stringify(tracker.want));
    localStorage.setItem(mapKey(state.src) + ":parts", JSON.stringify(chosen().added));
    localStorage.setItem(mapKey(state.src) + ":face", JSON.stringify(state.face));
    localStorage.setItem(mapKey(state.src) + ":blink", state.blink || "");
    localStorage.setItem(mapKey(state.src) + ":moving", JSON.stringify([...state.moving].map(([id, i]) => [id, state.src.info[i].name])));
  } catch {}
}
// The tail, ears and hair: as they were left for this model, or what its bones are named (as in the template skeletons).
const readFace = (kept, src) => ({ ...(kept?.on === true ? { on: true } : {}), ...Object.fromEntries(FACES.filter((f) => kept?.[f.id] === NO_FACE || shapeNames(src).includes(kept?.[f.id])).map((f) => [f.id, kept[f.id]])) });
function loadFace(src) {
  try {
    return readFace(JSON.parse(localStorage.getItem(mapKey(src) + ":face") || "null"), src);
  } catch {
    return {};
  }
}
function loadBlink(src) {
  try {
    const was = localStorage.getItem(mapKey(src) + ":blink") || "";
    return was === NO_BLINK || shapeNames(src).includes(was) ? was : "";
  } catch {
    return "";
  }
}
function loadMoving(src) {
  try {
    const raw = localStorage.getItem(mapKey(src) + ":moving");
    if (raw) {
      const was = new Map(JSON.parse(raw).map(([id, name]) => [id, src.info.findIndex((b) => b.name === name)]).filter(([id, i]) => i >= 0 && MOVING.some((m) => m.id === id)));
      // Kept before eyes could move: they are found now.
      if (localStorage.getItem(mapKey(src) + ":blink") === null) for (const [id, i] of findMoving(src.info, state.map)) if (PART.get(id).kind === "eye") was.set(id, i);
      return was;
    }
  } catch {
    // unreadable: found anew
  }
  return src.bones.length ? findMoving(src.info, state.map) : new Map();
}
// The added parts as a project or the browser kept them: bones by name, every number within its limits.
function readAdded(kept, src) {
  if (!Array.isArray(kept?.added)) return null;
  const at = new Map(src.info.map((b, i) => [b.name, i])), names = [], triple = (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
  const added = kept.added.filter((g) => g && Array.isArray(g.values) && g.values.length === VALUES.length && g.values.every(Number.isFinite)).map((g) => {
    const name = freeName(g.name, names);
    names.push(name);
    return { name, on: g.on !== false, values: g.values.map((v, i) => Math.round(Math.max(VALUES[i].low, Math.min(VALUES[i].high, v)))), roots: [...new Set((g.roots || []).filter((n) => at.has(n)).map((n) => at.get(n)))] };
  });
  return { added: added.slice(0, MOST_GROUPS), around: (kept.around || []).filter((c) => c && at.has(c.bone) && triple(c.a) && triple(c.b) && c.radius > 0).map((c) => ({ bone: at.get(c.bone), a: c.a, b: c.b, radius: c.radius })) };
}
// A VRM's own springs. They know its tail, ears and hair better than our guess does: what they move isn't a part of its own any more. The eyes stay.
function fromSprings(src) {
  const eyes = [...state.moving].filter(([id]) => PART.get(id).kind === "eye").map(([, i]) => i), under = (i, set) => { for (let k = i; k >= 0; k = src.parent[k]) if (set.includes(k)) return true; return false; };
  const made = springParts(src, new Set(state.map.values()), (i) => under(i, eyes)), all = made.added.flatMap((g) => g.roots);
  for (const [id, i] of [...state.moving]) if (!eyes.includes(i) && all.some((r) => under(r, [i]) || under(i, [r]))) state.moving.delete(id);
  return made;
}
function loadAdded(src) {
  try {
    const kept = readAdded(JSON.parse(localStorage.getItem(mapKey(src) + ":parts") || "null"), src);
    if (kept) return kept;
  } catch {
    // unreadable: as the file has it
  }
  return fromSprings(src);
}
function loadPlaced(src) {
  try {
    const ok = ([id, p]) => SLOT.has(id) && (p === null || (Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)));
    return new Map(JSON.parse(localStorage.getItem(mapKey(src) + ":placed") || "[]").filter(ok));
  } catch {
    return new Map();
  }
}
// Every change to the mapping or to a placed joint goes through here, so Undo can take it back.
function change(edit, focusOn) {
  state.past.push([new Map(state.map), new Map(state.placed), new Map(state.moving), structuredClone(state.added)]);
  if (state.past.length > 100) state.past.shift();
  edit();
  afterChange(focusOn);
}
function afterChange(focusOn) {
  saveMap();
  state.focusNext = focusOn || null;
  renderSlots();
  refit(true);
}
function undo() {
  const before = state.past.pop();
  if (!before || !state.src) return;
  [state.map, state.placed, state.moving, state.added] = before;
  afterChange();
}
function loadSavedMap(src) {
  try {
    const raw = localStorage.getItem(mapKey(src));
    if (!raw) return null;
    const byName = new Map(src.info.map((b, i) => [b.name, i]));
    const map = new Map();
    for (const [slot, name] of Object.entries(JSON.parse(raw))) if (SLOT.has(slot) && byName.has(name)) map.set(slot, byName.get(name));
    return map;
  } catch {
    return null;
  }
}
$("autoMap").onclick = () => {
  if (!state.src) return;
  change(() => (state.map = autoMap(state.src.info, state.target)));
};
$("clearMap").onclick = () => {
  change(() => {
    state.map = new Map();
    state.placed = new Map();
    state.moving = new Map();
    state.added = { added: [], around: [] };
  });
};

function boneOptions(select) {
  if (select.dataset.full) return;
  select.dataset.full = "1";
  const current = select.value;
  const opts = [new Option("— not mapped —", "")];
  state.src.info.forEach((b, i) => opts.push(new Option("  ".repeat(Math.min(b.depth, 14)) + b.name, String(i))));
  select.replaceChildren(...opts);
  select.value = current;
}

const closedGroups = new Set(["Left fingers", "Right fingers"]);
function renderSlots() {
  const src = state.src;
  const groups = new Map();
  for (const s of SLOTS) {
    if (!groups.has(s.group)) groups.set(s.group, []);
    groups.get(s.group).push(s);
  }
  const out = [];
  for (const [name, slots] of groups) {
    const g = document.createElement("div");
    g.className = "group" + (closedGroups.has(name) ? " closed" : "");
    const h = document.createElement("h3");
    const mapped = slots.filter((s) => state.map.has(s.id) || state.placed.has(s.id)).length;
    h.innerHTML = `<span class="name">${name}</span><span class="${mapped === slots.length ? "full" : ""}">${mapped} / ${slots.length}</span>`;
    h.onclick = () => {
      g.classList.toggle("closed");
      g.classList.contains("closed") ? closedGroups.add(name) : closedGroups.delete(name);
    };
    const rows = document.createElement("div");
    rows.className = "rows";
    for (const s of slots) {
      const row = document.createElement("div");
      row.className = "slot" + (s.required ? " required" : "") + (src && src.bones.length && isMissing(s, state.map, state.placed) ? " missing" : "") + (state.selected === s.id ? " sel" : "");
      const label = document.createElement("label");
      label.textContent = s.label;
      label.title = `Becomes ${s.game}`;
      const sel = document.createElement("select");
      const i = state.map.get(s.id);
      const none = state.placed.has(s.id) ? "— added by hand —" : "— not mapped —";
      sel.append(new Option(i === undefined ? none : src.info[i].name, i === undefined ? "" : String(i)));
      sel.disabled = !src;
      const fill = () => src && boneOptions(sel);
      sel.addEventListener("mousedown", fill);
      sel.addEventListener("focus", fill);
      sel.addEventListener("keydown", fill);
      sel.onchange = () => {
        state.selected = s.id;
        change(() => {
          if (sel.value === "") state.map.delete(s.id);
          else state.map.set(s.id, Number(sel.value));
          state.placed.delete(s.id); // the joint goes where the new bone is
        }, s.id);
      };
      const put = document.createElement("button");
      const placed = state.placed.has(s.id);
      put.textContent = i === undefined && !placed ? "+" : "⌖";
      put.className = placed ? "on" : "";
      put.disabled = !src || (i === undefined && !canAdd(s));
      put.title = i === undefined && !placed ? (canAdd(s) ? "Add this joint by hand: the model has no bone for it" : "This joint needs one of the model's bones") : "Move this joint by hand";
      put.onclick = (e) => {
        e.stopPropagation();
        placeJoint(s.id);
      };
      row.onclick = () => select(s.id, true);
      row.append(label, sel, put);
      rows.append(row);
    }
    g.append(h, rows);
    out.push(g);
  }
  // What moves comes first as soon as the body is done: below all the bones nobody would find it.
  const done = !!src && SLOTS.every((s) => !s.required || state.map.has(s.id) || state.placed.has(s.id));
  if (done) out.unshift(addedGroup(), movingGroup());
  else out.push(movingGroup(), addedGroup());
  $("slots").replaceChildren(...out);
  renderSummary();
  updateSteps();
}
// Tail, ears and hair: only the first bone of each is picked, the rest follows by itself.
function movingGroup() {
  const src = state.src, g = document.createElement("div"), h = document.createElement("h3"), rows = document.createElement("div");
  const name = "Tail, ears, hair, eyes and face";
  g.className = "group" + (closedGroups.has(name) ? " closed" : "");
  h.innerHTML = `<span class="name">${name}</span><span>${state.moving.size} / ${MOVING.length}</span>`;
  h.title = "They move in the game with the ViceDynamics plugin. Without it the character is saved with them still";
  h.onclick = () => {
    g.classList.toggle("closed");
    g.classList.contains("closed") ? closedGroups.add(name) : closedGroups.delete(name);
  };
  rows.className = "rows";
  const find = document.createElement("button");
  find.id = "findMoving";
  find.textContent = "Find them by name";
  find.disabled = !src || !src.bones.length;
  find.onclick = () => {
    const found = findMoving(src.info, state.map);
    if (!found.size) return status("No tail, ear, hair or eye bones found by name. Pick the first bone of each in the list.");
    change(() => (state.moving = found));
  };
  rows.append(find);
  for (const m of MOVING) {
    const row = document.createElement("div"), label = document.createElement("label"), sel = document.createElement("select");
    row.className = "slot moving";
    label.textContent = m.label;
    label.title = m.kind === "eye" ? "The bone that turns this eyeball" : "Its first bone, where it leaves the body. The bones on it follow by themselves";
    const i = state.moving.get(m.id);
    sel.append(new Option(i === undefined ? "— stays stiff —" : src.info[i].name, i === undefined ? "" : String(i)));
    sel.disabled = !src;
    const fill = () => src && boneOptions(sel);
    sel.addEventListener("mousedown", fill);
    sel.addEventListener("focus", fill);
    sel.addEventListener("keydown", fill);
    sel.onchange = () => change(() => (sel.value === "" ? state.moving.delete(m.id) : state.moving.set(m.id, Number(sel.value))));
    row.append(label, sel);
    rows.append(row);
  }
  const shapes = src ? shapeNames(src) : [];
  if (shapes.length) {
    const row = document.createElement("div"), label = document.createElement("label"), sel = document.createElement("select"), found = blinkShapes(src);
    row.className = "slot moving";
    label.textContent = "Blinking";
    label.title = "The model's shape that shuts both eyes. The eyelids then follow it in the game";
    sel.id = "blink";
    sel.append(new Option(found.length ? `Found: ${found.join(" + ")}` : "— none found —", ""), new Option("— eyes stay open —", NO_BLINK), ...shapes.map((n) => new Option(n, n)));
    sel.value = state.blink || "";
    sel.onchange = () => change(() => (state.blink = sel.value));
    row.append(label, sel);
    rows.append(row);
    const jaw = findJaw(src.info, state.map.get("head") ?? -1, (i) => heavy(src, i));
    for (const f of FACES) {
      if (f.id !== "talk" && !state.face.on) continue;
      const row = document.createElement("div"), label = document.createElement("label"), sel = document.createElement("select"), play = document.createElement("button"), own = f.id === "talk" && jaw >= 0;
      const found = faceShapes(src, f.id).map((s) => s.name), now = own || faceShapes(src, f.id, state.face[f.id]).length > 0;
      row.className = "slot moving face";
      label.textContent = f.label;
      label.title = f.id === "talk" ? "The model's shape with an open mouth. What it moves goes with the game's jaw, so the mouth moves when the character talks" : "The model's shape for this expression. ViceDynamics shows it when the game's own face would";
      if (own) sel.append(new Option(`Jaw bone: ${src.info[jaw].name}`, "")), (sel.disabled = true);
      else sel.append(new Option(found.length ? `Found: ${found.join(" + ")}` : "— none found —", ""), new Option("— not used —", NO_FACE), ...shapes.map((n) => new Option(n, n)));
      sel.value = own ? "" : state.face[f.id] || "";
      sel.onchange = () => change(() => (sel.value ? (state.face[f.id] = sel.value) : delete state.face[f.id]));
      play.textContent = "▶";
      play.title = "Show it on the model";
      play.disabled = !now;
      play.onclick = () => showFace(f.id);
      row.append(label, sel, play);
      rows.append(row);
      if (f.id !== "talk") continue;
      const more = document.createElement("label"), box = document.createElement("input");
      more.className = "check";
      more.title = "Smiles, brows and so on, made from the model's shapes. They come close, not exact: look at each with ▶";
      box.type = "checkbox";
      box.id = "expressions";
      box.checked = !!state.face.on;
      box.onchange = () => change(() => (box.checked ? (state.face.on = true) : delete state.face.on));
      more.append(box, " Expressions (Experimental)");
      rows.append(more);
    }
  }
  g.append(h, rows);
  return g;
}
function showFace(id) {
  if (!state.fitted?.face) return status("This model has no face to show yet: map every needed bone first.", true);
  if (!state.motion) {
    $("motionKind").value = "stand";
    startMotion();
  }
  const at = viewer.jointPlace(null, "SKEL_Head");
  if (at) viewer.focus(at.clone().setY(at.y + 0.03 * state.fitted.height), 0.2);
  if (state.motion) state.motion.show = { id, t: 0 };
}
// Dynamics on any other bone. A part is one set of sliders (Physics) for one bone or many; the bones on them follow by themselves.
const editAdded = (edit) => change(() => { const next = structuredClone(state.added); edit(next.added, next); state.added = next; });
function addedGroup() {
  const src = state.src, g = document.createElement("div"), h = document.createElement("h3"), rows = document.createElement("div"), name = "Added parts";
  const free = src ? springsOf(src) : 0, el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  g.className = "group" + (closedGroups.has(name) ? " closed" : "");
  h.append(el("span", { className: "name", textContent: name }), el("span", { textContent: state.added.added.length ? String(state.added.added.length) : "" }));
  h.title = "Dynamics on any other bone: a skirt, a second tail, a scarf. They move in the game with the ViceDynamics plugin";
  h.onclick = () => {
    g.classList.toggle("closed");
    g.classList.contains("closed") ? closedGroups.add(name) : closedGroups.delete(name);
  };
  rows.className = "rows";
  const pick = (text, done) => { // a list of every bone, filled when it is opened
    const sel = el("select", { disabled: !src });
    sel.append(new Option(text, ""));
    const fill = () => { if (!src || sel.dataset.full) return; boneOptions(sel); sel.options[0].textContent = text; };
    for (const e of ["mousedown", "focus", "keydown"]) sel.addEventListener(e, fill);
    sel.onchange = () => sel.value !== "" && done(Number(sel.value));
    return sel;
  };
  const allowed = (i) => {
    if ([...state.map.values()].includes(i)) return status(`${src.info[i].name} is one of the body's bones: the game moves it. Pick one that hangs on the body.`, true), renderSlots(), false;
    return true;
  };
  state.added.added.forEach((part, at) => {
    const title = el("input", { type: "text", value: part.name, maxLength: 31, title: "Its name, also in the game's menu" });
    title.onchange = () => editAdded((l) => (l[at].name = freeName(title.value, l.filter((_, k) => k !== at).map((x) => x.name))));
    const on = el("input", { type: "checkbox", checked: part.on, title: "Off: it stays still" });
    on.onchange = () => editAdded((l) => (l[at].on = on.checked));
    const tune = el("button", { textContent: "Tune", title: "Its sliders" });
    tune.onclick = () => openAdded(at);
    const gone = el("button", { textContent: "✕", title: "Take this part away. Its skin then follows the body" });
    gone.onclick = () => editAdded((l) => l.splice(at, 1));
    rows.append(el("div", { className: "addedHead" }, on, title, tune, gone));
    const bones = el("div", { className: "addedBones" });
    part.roots.forEach((i, k) => {
      const chip = el("button", { textContent: `${src.info[i].name} ✕`, title: "Take this bone out of the part" });
      chip.onclick = () => editAdded((l) => l[at].roots.splice(k, 1));
      bones.append(chip);
    });
    bones.append(pick(part.roots.length ? "+ another bone" : "Pick its first bone", (i) => allowed(i) && editAdded((l) => l.forEach((x, n) => { x.roots = x.roots.filter((r) => r !== i); if (n === at) x.roots.push(i); }))));
    rows.append(bones);
  });
  const more = pick("+ Add a part: pick its first bone", (i) => {
    if (!allowed(i)) return;
    if (state.added.added.length >= MOST_GROUPS) return status(`There can be ${MOST_GROUPS} added parts. Put more bones into one of them instead.`, true), renderSlots();
    editAdded((l) => { l.forEach((x) => (x.roots = x.roots.filter((r) => r !== i))); l.push({ name: freeName(src.info[i].name, l.map((x) => x.name)), on: true, values: NORMAL(), roots: [i] }); });
  });
  more.id = "addPart";
  more.title = "The bone where it leaves the body. The bones on it follow by themselves";
  rows.append(more);
  if (free) {
    const again = el("button", { id: "vrmSprings", textContent: "As the VRM file has them", title: "Puts the spring bones of this VRM back, with their own numbers" });
    again.onclick = () => change(() => (state.added = fromSprings(src)));
    rows.append(again);
  }
  g.append(h, rows);
  return g;
}
const springsOf = (src) => src.springs?.springs.length || 0;
function openAdded(at) {
  if (!physics.shown) $("physics").click();
  physics.part(at);
}
// How much of the model to show around a joint, as a share of its height.
const nearOf = (slot) => (slot.finger ? 0.14 : /\.(hand|foot|toe)$/.test(slot.id) ? 0.32 : slot.group === "Body" && slot.id !== "hips" ? 0.42 : 0.62);
function focusJoint(slotId) {
  if (!state.follow || !slotId) return;
  const i = state.map.get(slotId);
  const at = viewer.jointPlace(i !== undefined ? state.src.bones[i] : null, SLOT.get(slotId).game);
  // A joint the model lacks isn't worth flying to: the game skeleton's stand-in for it means nothing yet.
  if (at && (i !== undefined || state.placed.has(slotId))) viewer.focus(at, nearOf(SLOT.get(slotId)));
}
function select(slotId, focus) {
  state.selected = slotId;
  for (const row of $("slots").querySelectorAll(".slot")) row.classList.remove("sel");
  const i = state.map.get(slotId);
  viewer.mark(i !== undefined && state.src ? state.src.bones[i] : null, SLOT.get(slotId).game);
  renderSelected();
  showPlacing();
  if (focus) focusJoint(slotId);
}
function renderSelected() {
  const rows = [...$("slots").querySelectorAll(".slot")];
  const idx = SLOTS.findIndex((s) => s.id === state.selected);
  if (idx >= 0 && rows[idx]) rows[idx].classList.add("sel");
}

// ---------- placing joints by hand ----------
state.follow = remembered("cs-follow", true);
$("follow").classList.toggle("on", state.follow);
$("follow").onclick = () => {
  state.follow = !state.follow;
  $("follow").classList.toggle("on", state.follow);
  localStorage.setItem("cs-follow", state.follow ? "1" : "0");
  if (state.follow && state.selected) focusJoint(state.selected);
  else if (!state.follow) viewer.frame();
};
$("placeMirror").checked = remembered("cs-mirror", true);
$("placeMirror").onchange = () => localStorage.setItem("cs-mirror", $("placeMirror").checked ? "1" : "0");

function setPlacing(on) {
  state.placing = !!on && !!state.src;
  if (state.placing) {
    showAnims(false);
    if (textures.shown) textures.close();
    setMotion(false);
    stopClip();
    if (viewer.mode === "original") $("viewMode").querySelector('[data-mode="fitted"]').click();
  }
  showPlacing();
}
$("place").onclick = () => setPlacing(!state.placing);

// Starts moving a joint, adding it first when the model has no bone for it.
function placeJoint(id) {
  state.selected = id;
  setPlacing(true);
  if (!state.map.has(id) && !state.placed.has(id)) change(() => state.placed.set(id, null), id);
  else select(id, true);
}

const fullName = (s) => (/^(Left|Right) /.test(s.group) ? `${s.group.split(" ")[0]} ${s.label.toLowerCase()}` : s.label);
function showPlacing() {
  $("place").disabled = !state.fitted && !state.placing;
  $("place").classList.toggle("on", state.placing);
  $("placePanel").classList.toggle("hidden", !state.placing);
  if (!state.placing) return viewer.setPlacing(null);
  const joints = !state.fitted ? [] : SLOTS.filter((s) => state.fitted.joints.has(s.id)).map((s) => ({
    id: s.id, name: s.game, label: fullName(s),
    color: state.placed.has(s.id) ? 0xff9c8f : s.id[1] !== "." ? 0xe6f7fd : s.id[0] === "L" ? 0x74e5bc : 0x5cd6f7,
  }));
  viewer.setPlacing({ joints, onPick: (id) => select(id, false), onMoving: showPlace, onMoved: (p) => movePlaced(state.selected, p) }, state.selected);
  const at = state.fitted && state.fitted.joints.get(state.selected);
  $("placeFields").classList.toggle("hidden", !at);
  $("placeName").textContent = at ? fullName(SLOT.get(state.selected)) : "Place joints by hand";
  $("placeText").textContent = !state.fitted ? "Map or add the missing joints first (+ on the right)." : at ? "Drag the arrows, or type where it goes." : "Click a joint's dot, or pick one on the right.";
  $("placeUndo").disabled = !state.past.length;
  $("placeReset").disabled = !state.placed.has(state.selected);
  $("placeReset").textContent = at && !state.map.has(state.selected) ? "Remove joint" : "Reset joint";
  $("placeResetAll").disabled = !state.placed.size;
  if (at) showPlace(at);
}
function showPlace(p) {
  const step = state.fitted.height < 0.5 ? 2 : 1;
  const floor = state.target.feetY, z = state.fitted.joints.get("hips").z;
  $("placeX").value = (p.x * 100).toFixed(step);
  $("placeY").value = ((p.y - floor) * 100).toFixed(step);
  $("placeZ").value = ((p.z - z) * 100).toFixed(step);
}
function movePlaced(id, p) {
  const f = state.fitted;
  const old = f && f.joints.get(id);
  if (!old || !(old.distanceTo(p) > f.height * 1e-5)) return;
  const other = otherSide(id);
  change(() => {
    state.placed.set(id, f.share(p));
    const twin = $("placeMirror").checked && other && f.joints.get(other);
    if (twin) state.placed.set(other, f.share(new THREE.Vector3(twin.x - (p.x - old.x), twin.y + p.y - old.y, twin.z + p.z - old.z)));
  });
}
for (const id of ["placeX", "placeY", "placeZ"])
  $(id).onchange = () => {
    const [x, y, z] = ["placeX", "placeY", "placeZ"].map((k) => Number($(k).value) / 100);
    if (![x, y, z].every(Number.isFinite) || !state.fitted) return;
    movePlaced(state.selected, new THREE.Vector3(x, y + state.target.feetY, z + state.fitted.joints.get("hips").z));
  };
$("placeUndo").onclick = undo;
$("placeReset").onclick = () => change(() => state.placed.delete(state.selected));
$("placeResetAll").onclick = () => change(() => state.placed.clear());

// ---------- fitting ----------
let refitTimer = 0;
function refit(now) {
  clearTimeout(refitTimer);
  refitTimer = setTimeout(doFit, now ? 0 : 200);
}
function doFit() {
  const src = state.src;
  if (!src || rigger.shown) return;
  const wasMoving = !!state.motion || !!state.lead;
  const wasPlaying = anims.playing;
  const focusOn = state.focusNext;
  state.focusNext = null;
  setMotion(false);
  stopClip();
  if (state.fitted) {
    disposeObject(state.fitted.root, false);
    state.fitted = null;
    viewer.setFitted(null);
  }
  viewer.setRuler(0);
  $("export").disabled = $("motionKind").disabled = $("motion").disabled = $("loadAnim").disabled = true;
  $("spineNote").classList.add("hidden");
  if (!src.bones.length || !src.meshes.length) {
    list($("report"), [{ level: "info", text: src.meshes.length ? "Needs bones first" : "Nothing to fit" }]);
    viewer.setFloor(state.target.feetY);
    showOriginalSize(src);
    updateLabels();
    updateSteps();
    showPlacing();
    if (state.fresh && src.meshes.length) rigger.open();
    state.fresh = false;
    return;
  }
  try {
    const t0 = performance.now();
    const fitted = fit(src, state.map, state.target, {
      heightMode: $("heightMode").value,
      height: Number($("heightValue").value),
      placed: state.placed,
      moving: state.still ? new Map() : state.moving,
      blink: state.still ? NO_BLINK : state.blink,
      face: { choices: state.face, moods: !!state.face.on && !(state.still || state.stillFace) },
      added: state.still || state.stillAdded ? undefined : state.added,
    });
    state.fitted = fitted;
    viewer.setFitted(fitted);
    tracker.refit();
    const tall = tallWarning();
    list($("report"), tall ? [{ level: "warn", text: tall }, ...fitted.report] : fitted.report);
    $("export").disabled = $("motionKind").disabled = $("motion").disabled = $("loadAnim").disabled = false;
    status(`Fitted to the ${state.target.kind} skeleton in ${Math.round(performance.now() - t0)} ms. Press Test motion to see it move.`);
    if (wasMoving) startMotion();
    if (wasPlaying) anims.again();
  } catch (e) {
    if (!(e instanceof FitError)) console.error(e);
    list($("report"), [{ level: "error", text: e.message }]);
    status(e instanceof FitError ? e.message : `Fitting failed: ${e.message}`, true);
  }
  viewer.setFloor(state.target.feetY);
  const before = viewer.size.height;
  if (state.fitted) viewer.setSize(state.fitted.height, state.fitted.half);
  else showOriginalSize(src);
  if (state.fitted) viewer.setRuler(state.fitted.height);
  // Look at the whole model when it's new or another size; otherwise leave the camera where the user put it.
  if (state.fresh || Math.abs(viewer.size.height / before - 1) > 0.02) viewer.frame();
  state.fresh = false;
  updateLabels();
  updateSteps();
  if (state.selected) select(state.selected);
  else showPlacing();
  focusJoint(focusOn);
}
// Giants have looked choppy in the game (a 9.15 m one did): said under Checks and again before installing. "" when he's fine.
const TALL = 5; // metres
function tallWarning() {
  const h = state.fitted ? state.fitted.height : 0;
  if (h <= TALL) return "";
  return `This model is ${(Math.ceil(h * 100 - 1e-6) / 100).toFixed(2)} m tall. Models over ${TALL} m can look choppy when they move in the game. To avoid that, set Height at the top to Custom and pick ${TALL} m or less.`;
}
// A model that isn't fitted is shown as it loaded, in whatever units and place it has.
function showOriginalSize(src) {
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  for (const mesh of src.meshes) {
    const { pos } = bakeMesh(mesh, false);
    for (let i = 0; i < pos.length; i += 3) box.expandByPoint(v.fromArray(pos, i));
  }
  if (box.isEmpty()) return;
  viewer.setFloor(box.min.y);
  viewer.setSize(box.max.y - box.min.y, Math.max(Math.abs(box.min.x), Math.abs(box.max.x)));
}

// ---------- the template skeletons ----------
$("tplSave").onclick = async () => {
  if (!host?.saveTemplates) return status("The templates are in the desktop app's template folder.", true);
  const r = await host.saveTemplates();
  if (r.error) status(r.error, true);
  else status(r.folder ? `Saved both template skeletons and their guide in ${r.folder}.` : "Nothing saved.", false, !!r.folder);
};
$("tplOpen").onclick = async () => {
  const name = `Template_${state.target.kind === "female" ? "Female" : "Male"}.fbx`;
  try {
    const bytes = host?.template ? await host.template(name) : await (await fetch(`template/${name}`)).arrayBuffer();
    await openFiles([new File([bytes], name)]);
  } catch (e) {
    status(`The template couldn't be opened: ${e.message}`, true);
  }
};

// ---------- export ----------
// The fitted character as a file's bytes, in rest pose whatever the view is playing.
async function exportBytes(exporter) {
  setMotion(false);
  stopClip();
  restPose();
  const own = state.fitted.root.userData.characterswap, where = tracker.chosen();
  if (where) own.tracker = where;
  else delete own.tracker;
  return tracker.without(() => exporter.export(state.fitted));
}
$("export").onclick = async () => {
  if (!state.fitted) return;
  const exporter = EXPORTERS[0];
  const wasMoving = !!state.motion || !!state.lead;
  $("export").disabled = true;
  try {
    status("Exporting…");
    const bytes = await exportBytes(exporter);
    // average_man.glb: the menu names it "Average Man". The skeleton (male / female) is stored in the file.
    const stem = state.src.name.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase() || "character";
    const name = `${stem}.${exporter.extension}`;
    if (host) {
      const path = await host.saveFile(name, bytes, exporter.filterName, exporter.extension);
      status(path ? `Saved ${path} (${(bytes.length / 1048576).toFixed(1)} MB).` : "Export cancelled.", false, !!path);
    } else {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([bytes], { type: "model/gltf-binary" }));
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      status(`Downloaded ${name} (${(bytes.length / 1048576).toFixed(1)} MB).`);
    }
  } catch (e) {
    console.error(e);
    status(`Export failed: ${e.message}`, true);
  }
  $("export").disabled = false;
  if (wasMoving) startMotion();
};

// ---------- install into the game ----------
// The shell runs tools/zdd/install.py, which builds, checks and swaps the game's files; this is its window.
const GAME_STEPS = [["export", "Fit the character"], ["textures", "Combine the textures"], ["model", "Build the game's model files"],
  ["pack", "Pack the game's archives"], ["check", "Read everything back to check it"], ["install", "Put the files in place"]];
// tools/characters/make.py makes a .character file of it instead: a new person, whom the game loads when it starts.
const NEW_STEPS = [...GAME_STEPS.slice(0, 3), ["pack", "Pack the character"], ["check", "Read everything back to check it"]];
const gameBox = $("gameBox");
const gameState = { busy: false, last: null, steps: GAME_STEPS, replace: "" };
const niceName = (stem) => stem.replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/(^| )\p{Ll}/gu, (c) => c.toUpperCase()).slice(0, 60) || "Character";

function gameText(text, kind) {
  $("gameText").textContent = text || "";
  $("gameText").className = kind || "";
}
// The bar over the steps: all of them together, from what each one says it has done (counted or measured by the tools, never guessed).
let gameClock = 0;
function gameProgress() {
  const start = performance.now();
  const show = () => {
    const s = Math.floor((performance.now() - start) / 1000);
    const done = Math.floor([...$("gameSteps").children].reduce((sum, li) => sum + parseInt(li.dataset.percent), 0) / gameState.steps.length);
    $("gameBar").setAttribute("aria-valuenow", done);
    $("gameBar").firstElementChild.style.width = `${done}%`;
    $("gameTime").textContent = `${done}% · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };
  show();
  $("gameProgress").classList.remove("hidden");
  gameClock = setInterval(show, 250);
}
function gameProgressEnd() {
  clearInterval(gameClock);
  $("gameProgress").classList.add("hidden");
}
// One step in the list, with how much of it is done.
function stepItem(label, kind) {
  const li = Object.assign(document.createElement("li"), { className: kind, textContent: label });
  li.dataset.percent = kind === "ok" ? "100%" : "0%";
  return li;
}
function gamePart(step, part) {
  const now = $("gameSteps").children[gameState.steps.findIndex(([id]) => id === step)];
  if (now && now.className === "now") now.dataset.percent = `${part}%`;
}
function gameStep(step) {
  const at = gameState.steps.findIndex(([id]) => id === step);
  if (at < 0) return;
  $("gameSteps").replaceChildren(
    ...gameState.steps.map(([, label], i) => stepItem(label, i < at ? "ok" : i === at ? "now" : "todo")),
  );
}
// Why the fitted character can't be installed now, or "".
function cannotInstall(s) {
  if (!state.src) return "Drop a character first.";
  if (!state.fitted) return "The character isn't fitted yet. Check the bone mapping on the right.";
  if (!s) return "";
  if (s.problems.length) return s.problems.map((p) => p.text).join(" ");
  if (s.strange.length) return `${s.strange.join(" and ")} in the mods\\rpf folder isn't from VicePeds. Another mod may be using it, and two mods can't share it.`;
  return "";
}
// The same for saving it as a new character: that changes none of the files the game has.
function cannotSave(s) {
  if (state.fitted && !SLOT_OF[state.target.kind]) return "New characters need the male or the female game skeleton. Choose one under Game skeleton to save.";
  return cannotInstall(s && { ...s, strange: [] });
}
// Whose place the fitted character goes in follows the game skeleton it is fitted to: male Jason, female Lucia.
const SLOT_OF = { male: "jason", female: "lucia" };
const WHO = { jason: "Jason", lucia: "Lucia" };
const gameSlot = () => SLOT_OF[state.target.kind] || "jason";
function renderGame() {
  gameState.sure = false;
  const slot = gameSlot(), who = WHO[slot];
  $("gameNormal").textContent = `Back to normal ${who}`;
  const s = gameState.last;
  const now = $("gameNow");
  now.replaceChildren();
  if (s) {
    const slots = s.slots || { jason: s.installed, lucia: null };
    if (s.strange.length && !s.installed) now.append("In the game now: ", Object.assign(document.createElement("b"), { textContent: "another mod's files" }));
    else
      for (const [t, name] of Object.entries(WHO).map(([t, w]) => [w, slots[t]])) {
        if (now.childNodes.length) now.append(" · ");
        now.append(`${t}: `, Object.assign(document.createElement("b"), { textContent: name || "normal" }));
      }
    if (s.old_game) now.append(". The game was updated since, so install again before you play.");
  }
  for (const b of $("gameSlot").children) {
    b.classList.toggle("on", b.dataset.slot === slot);
    b.disabled = gameState.busy;
  }
  // Two different things, so only one of them shows: somebody new, or somebody in a lead's place.
  const fresh = gameState.mode !== "replace";
  gameBox.classList.toggle("replace", !fresh);
  for (const b of $("gameMode").children) {
    b.classList.toggle("on", (b.dataset.mode === "replace") !== fresh);
    b.disabled = gameState.busy;
  }
  $("gameSlotLabel").textContent = fresh ? "Body" : "Put in the place of";
  for (const b of $("gameSlot").children) b.textContent = fresh ? (b.dataset.slot === "lucia" ? "Female" : "Male") : WHO[b.dataset.slot];
  const why = fresh ? cannotSave(s) : cannotInstall(s);
  $("gameGo").disabled = gameState.busy || !s || !!why;
  $("gameNew").disabled = gameState.busy || !s || !!cannotSave(s);
  $("gameNew").textContent = gameState.replace && gameState.replace === gameName() ? "Yes, replace it" : "Save as new character";
  $("gameNewRow").classList.toggle("hidden", gameState.busy);
  $("gameReplaceRow").classList.toggle("hidden", gameState.busy);
  $("gameName").disabled = gameState.busy;
  $("gameOwn").disabled = gameState.busy;
  $("gameBody").disabled = gameState.busy || !$("gameOwn").checked;
  $("gameTall").textContent = tallWarning();
  $("gameTall").classList.toggle("hidden", !tallWarning() || gameState.busy);
  $("gameNameRow").classList.toggle("hidden", !state.fitted);
  $("gameOwnRow").classList.toggle("hidden", !state.fitted);
  $("gameBodyRow").classList.toggle("hidden", !state.fitted);
  $("gameClose").disabled = gameState.busy;
  $("gameNormal").disabled = $("gameSwap").disabled = gameState.busy;
  $("gameNormal").classList.toggle("hidden", !(s && (s.slots ? s.slots[slot] : slot === "jason" && s.installed)));
  $("gameSwap").classList.toggle("hidden", !(s && s.shelf));
  if (s && s.shelf) $("gameSwap").textContent = `Bring back ${s.shelf}`;
  // install.py adds this to the name, and replaces a character only with one of the same name.
  const again = s && (s.slots ? s.slots[slot] : s.installed) === gameName() + ($("gameOwn").checked ? " (own proportions)" : "");
  $("gameNote").textContent = !s || why || gameState.busy ? "" : fresh ? "They are in the game from its next start." :
    `Close the game before you install.${again ? " Installing replaces the one in the game now." : s.installed ? ` Installing keeps ${s.installed}, so you can bring that one back` + (s.shelf ? `, and deletes the older ${s.shelf} to make room.` : ".") : ""}`;
  const plain = state.fitted && !state.fitted.meshes.some((m) => [].concat(m.material).some((x) => x.map));
  if (plain && $("gameNote").textContent) $("gameNote").textContent += " This model has no textures loaded, so they'll be one plain color. Drop the textures together with the model to add them.";
  if (why && !gameState.busy && !$("gameText").textContent) gameText(why);
}
const gameName = () => $("gameName").value.trim() || "Character";
// The characters saved for the game, each with its name to change.
async function savedOnes(change) {
  if (!host?.characters) return;
  const r = await host.characters(change), note = (text, bad) => (($("savedNote").textContent = text), $("savedNote").classList.toggle("err", !!bad));
  if (r.error) return note(r.error, true), false;
  $("savedOnes").classList.toggle("hidden", !r.characters.length);
  $("savedRows").replaceChildren(...r.characters.map((c) => {
    const row = document.createElement("form"), name = document.createElement("input"), body = document.createElement("small"), go = document.createElement("button");
    row.className = "savedRow";
    Object.assign(name, { value: c.name, maxLength: 60, spellcheck: false, title: c.file });
    name.setAttribute("aria-label", `Name of ${c.name}`);
    body.textContent = c.body;
    go.textContent = "Rename";
    go.disabled = true;
    name.oninput = () => (go.disabled = !name.value.trim() || name.value.trim() === c.name);
    row.onsubmit = async (e) => {
      e.preventDefault();
      if (go.disabled || gameState.busy) return;
      go.disabled = true;
      const to = name.value.trim();
      if ((await savedOnes({ file: c.file, name: to })) === false) return (go.disabled = false);
      status(`${c.name} is now called ${to}.`, false, true);
    };
    row.append(name, body, go);
    return row;
  }));
  note(change ? "Renamed. The game shows it from its next start." : "");
  return true;
}
async function openGame() {
  if (gameBox.classList.contains("open")) return;
  gameBox.classList.add("open");
  $("gameSteps").classList.add("hidden");
  gameState.replace = "";
  if (state.src) $("gameName").value = niceName(state.src.name);
  gameState.last = null;
  gameText(host ? "Looking at what's in the game…" : "Installing works in the desktop app (npm start), not in a browser.");
  renderGame();
  if (!host) return;
  savedOnes();
  const r = await host.game("status");
  gameText(r.error, "err");
  gameState.last = r.status || null;
  renderGame();
}
async function runGame(action, start) {
  if (gameState.busy) return;
  // Only ViceDynamics carries the spare bones along: without it a tail on them would be pulled out of shape. So the character
  // then goes into the game with its tail, ears, hair and eyes on the body's own bones, and they stay still.
  const saves = action === "install" || action === "character", has = saves && host.dynamics ? await host.dynamics() : {};
  const moves = saves && !!(action === "character" ? has.fresh : has.smooth), parts = saves && !!state.fitted?.physics;
  gameState.note = !parts ? "" : moves ? " Its moving parts are set up for ViceDynamics." : has.there ? " ViceDynamics is too old for its moving parts, so they stay still: update it, then save once more." : " Without ViceDynamics its tail, ears, hair and eyes stay still.";
  if (moves && parts && action === "install" && !$("gameOwn").checked)
    return gameText("Moving tails, ears, hair and eyes need the character's own proportions: tick that first, or clear them (on the right).", "err");
  if (moves && parts && state.added.added.length && !has.added) gameState.note += " Its added parts stay still: they need ViceDynamics 0.16.0 or newer. Update it, then save once more.";
  else if (moves && parts && state.fitted.face?.bones.length && !has.faces) gameState.note += " Its expressions need ViceDynamics 0.16.0 or newer: update it, then save once more.";
  const replace = !!gameState.replace && gameState.replace === gameName();
  gameState.busy = true;
  gameState.replace = "";
  gameState.steps = action === "character" ? NEW_STEPS : GAME_STEPS;
  gameText(start);
  renderGame();
  let r;
  try {
    let bytes = null, sent = "";
    if (action === "install" || action === "character") {
      $("gameSteps").classList.remove("hidden");
      gameStep("export");
      gameProgress();
      if (parts && !moves) (state.still = true), doFit();
      else if (parts && ((state.added.added.length && !has.added) || (state.fitted.face?.bones.length && !has.faces))) (state.stillAdded = !has.added), (state.stillFace = !has.faces), doFit();
      try {
        bytes = await exportBytes(EXPORTERS[0]);
      } finally {
        sent = state.fitted?.physics;
        if (state.still || state.stillAdded || state.stillFace) (state.still = state.stillAdded = state.stillFace = false), doFit();
      }
    }
    r = await host.game(action, gameName(), bytes, { own: $("gameOwn").checked, body: $("gameBody").checked, replace, slot: gameSlot(), physics: moves ? sent : "" });
  } catch (e) {
    console.error(e);
    r = { error: e.message };
  }
  gameProgressEnd();
  gameState.busy = false;
  if (action === "character") return savedCharacter(r);
  if (!r.error) gameState.last = r.status;
  else gameState.last = (await host.game("status")).status || gameState.last;
  const name = gameState.last && gameState.last.installed;
  if (r.error) {
    gameText(r.error, "err");
    status(r.error, true);
    const now = $("gameSteps").querySelector(".now");
    if (now) now.className = "error";
  } else {
    if (action === "install") {
      state.installed = true;
      $("gameSteps").replaceChildren(...GAME_STEPS.map(([, label]) => stepItem(label, "ok")));
    } else $("gameSteps").classList.add("hidden");
    const who = WHO[gameSlot()], mine = gameState.last && gameState.last.slots ? gameState.last.slots[gameSlot()] : name;
    const text = action === "install" ? `${mine || name} is in the game. Start it and play as ${who}.${gameState.note || ""}`
      : action === "normal" ? `${who} is back to normal.` : name ? `${name} is in the game.` : "Jason and Lucia are back to normal.";
    gameText(text, "good");
    status(text, false, true);
  }
  updateSteps();
  renderGame();
}
function savedCharacter(r) {
  if (r.exists) {
    // One of that name is there: replace it on a second click, unless the name is changed first.
    gameState.replace = gameName();
    $("gameSteps").classList.add("hidden");
    gameText(`${r.exists} is in the folder already. Click again to replace it, or change the name.`);
  } else if (r.error) {
    gameText(r.error, "err");
    status(r.error, true);
    const now = $("gameSteps").querySelector(".now");
    if (now) now.className = "error";
  } else {
    $("gameSteps").replaceChildren(...NEW_STEPS.map(([, label]) => stepItem(label, "ok")));
    const text = !r.in_game
      ? `Saved ${r.file}. The game loads characters from Custom Characters in its mods folder, so move it there to use it.`
      : r.loader
      ? `${r.name} is saved. ${r.running ? "Restart" : "Start"} the game, press F3 and open Custom Characters.${gameState.note || ""}`
      : `${r.name} is saved, but the part that loads new characters couldn't be put in place while the game is open. Close the game and save once more.`;
    savedOnes();
    const good = r.loader || !r.in_game;
    gameText(text, good ? "good" : "err");
    status(text, !good, good);
  }
  renderGame();
}
$("game").onclick = openGame;
$("gameNew").onclick = () => runGame("character", "This will take a couple of minutes. You can leave it running.");
$("gameOwn").onchange = renderGame;
$("gameName").oninput = () => {
  if (gameState.replace) gameText("");
  gameState.replace = "";
  renderGame();
};
$("gameClose").onclick = () => gameState.busy || gameBox.classList.remove("open");
$("gameGo").onclick = () => runGame("install", "This will take a couple of minutes. You can leave it running.");
$("gameNormal").onclick = () => {
  const s = gameState.last;
  // Only one character is kept: say so before another one is lost, and go ahead on a second click.
  if (s.shelf && !gameState.sure) {
    gameState.sure = true;
    $("gameNormal").textContent = `Yes, normal ${WHO[gameSlot()]}`;
    return gameText(`This keeps ${s.installed} and deletes ${s.shelf}. Click again to go ahead.`);
  }
  runGame("normal", `Putting ${WHO[gameSlot()]} back…`);
};
// Choosing a place fits the character to that place's skeleton.
for (const b of $("gameSlot").children)
  b.onclick = () => {
    if (gameState.busy || gameSlot() === b.dataset.slot) return;
    $("target").value = b.dataset.slot === "lucia" ? "female" : "male";
    $("target").onchange();
    gameText("");
    renderGame();
  };
for (const b of $("gameMode").children)
  b.onclick = () => {
    if (gameState.busy) return;
    gameState.mode = b.dataset.mode;
    gameState.replace = "";
    gameText("");
    renderGame();
  };
$("gameSwap").onclick = () => runGame("swap", "Changing the two over…");
if (host)
  host.onGameStep(({ step, text, part, of }) => {
    if (part !== undefined) return gamePart(of, part);
    gameStep(step);
    gameText(step === "wait" ? text : "This will take a couple of minutes. You can leave it running.");
  });

renderSlots();
updateLabels();

// Development: ?load=test-assets/model.glb opens a model served next to the page.
const param = new URLSearchParams(location.search).get("load");
if (param && !/^[a-z]+:/i.test(param)) {
  fetch(param)
    .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`${param}: ${r.status}`))))
    .then((b) => openFiles([new File([b], param.split("/").pop())]))
    .catch((e) => status(e.message, true));
}

// ---------- lights and keyboard shortcuts ----------
$("neon").onclick = () => {
  const on = !$("neon").classList.contains("on");
  $("neon").classList.toggle("on", on);
  viewer.setNeon(on);
};
$("gameLook").onclick = () => {
  const on = !$("gameLook").classList.contains("on");
  $("gameLook").classList.toggle("on", on);
  viewer.setGameLook(on);
  localStorage.setItem("cs-look", on ? "game" : "file");
};
if (localStorage.getItem("cs-look") === "file") $("gameLook").click();
keepButton("showBones", "cs-bones", true);
keepButton("showGame", "cs-skeleton", false);
keepButton("neon", "cs-neon", true);
const settings = settingsWindow({ host, viewer, targets: TARGETS, status });
state.settings = settings;
const helpBox = $("helpBox");
$("help").onclick = () => helpBox.classList.toggle("open");
helpBox.onclick = (e) => e.target === helpBox && helpBox.classList.remove("open");
const clickIf = (id) => !$(id).disabled && $(id).click();
window.addEventListener("keydown", (e) => {
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName);
  if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === "z" && !typing && !gameBox.classList.contains("open") && !settings.shown) {
    e.preventDefault();
    return rigger.shown ? rigger.undo() : textures.shown ? textures.undo() : undo();
  }
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  if ($("autoBox").classList.contains("open")) return e.key === "Escape" ? $("autoClose").click() : undefined;
  if (gameBox.classList.contains("open")) return e.key === "Escape" ? $("gameClose").click() : undefined;
  if (settings.shown) return e.key === "Escape" || (e.key === "," && !typing) ? settings.close() : undefined;
  if (typing) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (k === "r" || (k === "Enter" && rigger.shown)) return rigger.shown ? rigger.go() : clickIf("rigModel");
  if (rigger.shown && !"?hofltx".includes(k) && !helpBox.classList.contains("open")) return k === "Escape" ? rigger.close() : undefined;
  const views = { 1: "original", 2: "both", 3: "fitted" };
  if (k === "Escape") return helpBox.classList.contains("open") ? helpBox.classList.remove("open") : physics.shown ? physics.show(false) : tracker.shown ? tracker.show(false) : anims.shown ? showAnims(false) : textures.shown ? textures.close() : setPlacing(false);
  if (k === "?" || k === "h" || (k === "/" && e.shiftKey)) return helpBox.classList.toggle("open");
  if (k === "," && !helpBox.classList.contains("open")) return settings.open();
  if (k === "o") return $("fileInput").click();
  if (views[k]) return $("viewMode").querySelector(`[data-mode="${views[k]}"]`).click();
  if (k === " ") {
    e.preventDefault();
    return clickIf("motion");
  }
  if (k === "p") return clickIf("physics");
  if (k === "n") return $("tracker").classList.contains("hidden") ? undefined : clickIf("tracker");
  if (k === "a") return clickIf("loadAnim");
  if (k === "b") return clickIf("showBones");
  if (k === "j") return clickIf("place");
  if (k === "c") return clickIf("follow");
  if (k === "g") return clickIf("showGame");
  if (k === "l") return clickIf("neon");
  if (k === "x") return clickIf("fixTextures");
  if (k === "t") return clickIf("gameLook");
  if (k === "f") return viewer.frame();
  if (k === "e") return clickIf("export");
  if (k === "i") return clickIf("game");
});
updateSteps();
