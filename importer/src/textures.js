// "Fix textures": puts images baked from the model's .blend file (electron/main.cjs, tools/blender/fix_textures.py) on
// the loaded model, in place of the colours its file lost.
import * as THREE from "three";
import { studyImage } from "./look.js";
import { loadPicture, matchPictures, nearPictures } from "./materials.js";

// A clear layer over something, such as the glass of a pair of goggles. The game draws everything solid, so a layer
// like this would hide what is under it.
export const isGlass = (m) => !!m && !m.map && !m.alphaMap && ((m.transmission ?? 0) > 0.5 || (m.transparent && (m.opacity ?? 1) < 0.6));
export const glassMeshes = (src) => src.meshes.filter((mesh) => [].concat(mesh.material).every(isGlass));

// How much of the model (0 to 1) is still white or grey for want of a picture. Parts with a colour of their own don't count.
export function stillBlank(src) {
  let blank = 0, all = 0;
  for (const mesh of src.meshes) {
    const list = [].concat(mesh.material), n = mesh.geometry.attributes.position.count;
    all += n;
    const bare = list.filter((m) => {
      if (!m?.color || hasPicture(m) || isGlass(m) || !mesh.geometry.attributes.uv) return false;
      const { r, g, b } = m.color;
      return Math.min(r, g, b) > 0.3 && Math.max(r, g, b) - Math.min(r, g, b) < 0.05;
    });
    blank += (n * bare.length) / list.length;
  }
  return all ? blank / all : 0;
}

// Do the model's texture coordinates count from the bottom, as in most formats, or from the top, as in glTF?
export const fromBottom = (src) => !/^(GLB|GLTF|VRM|BLEND)$/.test(src.format);

export const hasPicture = (m) => !!m.map?.image && !!(m.map.image.width || m.map.image.naturalWidth) && !studyImage(m.map).blank;

// What Blender needs to know: the names of the model's materials, which of them have no picture, and of its meshes.
export function fixJob(src) {
  const names = new Set(), lost = new Set();
  for (const mesh of src.meshes) for (const m of [].concat(mesh.material)) if (m?.name && !isGlass(m)) names.add(m.name) && !hasPicture(m) && lost.add(m.name);
  return { materials: [...names], lost: [...lost], meshes: src.meshes.map((m) => m.name).filter(Boolean) };
}

async function picture(bytes, colour, upsideDown) {
  const url = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
  try {
    // An <img>, as WebGL can't turn the other kind of picture (ImageBitmap) over for FBX models.
    const image = new Image();
    image.src = url;
    await image.decode();
    const t = new THREE.Texture(image);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.flipY = upsideDown;
    t.needsUpdate = true;
    return t;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// RESULT: { baked: { material name: { colour, normal } }, images: { file: bytes } }. Returns how many materials changed.
export async function applyFix(src, result) {
  const fbx = fromBottom(src);
  const pictures = new Map();
  for (const { colour, normal } of Object.values(result.baked)) {
    if (colour) pictures.set(colour, await picture(result.images[colour], true, fbx));
    if (normal) pictures.set(normal, await picture(result.images[normal], false, fbx));
  }
  const made = new Map(), changed = new Set(), gone = new Set();
  const swap = (m) => {
    const files = m && result.baked[m.name];
    if (!files || isGlass(m)) return m;
    if (!made.has(m)) {
      const s = new THREE.MeshStandardMaterial({ name: m.name, side: m.side, roughness: 0.7, metalness: 0, map: pictures.get(files.colour) });
      // No detail in the .blend file either: keep what the model has.
      s.normalMap = files.normal ? pictures.get(files.normal) : m.normalMap || null;
      if (m.normalScale) s.normalScale.copy(m.normalScale);
      // three.js turns green round for glTF meshes without tangents; a strength meant for the old image doesn't count.
      if (files.normal) s.normalScale.set(1, !fbx && m.normalMap && m.normalScale ? Math.sign(m.normalScale.y) || 1 : fbx ? 1 : -1);
      made.set(m, s);
      changed.add(m.name);
      gone.add(m);
    }
    return made.get(m);
  };
  for (const mesh of src.meshes) mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
  const used = new Set();
  for (const mesh of src.meshes) for (const m of [].concat(mesh.material)) for (const v of Object.values(m || {})) if (v?.isTexture) used.add(v);
  for (const m of gone) {
    for (const v of Object.values(m)) if (v?.isTexture && !used.has(v)) v.dispose();
    m.dispose();
  }
  return changed.size;
}

// A clear dome over an eye that is only there to shine. Its file often says neither that it's clear nor has a picture for it,
// so its name has to do. The game would draw it solid, and the eye would be gone.
const SHINE = /^(eyes?|m|mat|material)?(specular|cornea|(eyes?)(shine|shiny|gloss|glossy|reflect|reflection|reflections))(eyes?|l|r|left|right|mat|material)?\d*$/;
export const isShine = (m) => !!m && !hasPicture(m) && SHINE.test(String(m.name || "").toLowerCase().replace(/[^a-z0-9]/g, ""));

// GEO without what the groups with the numbers in OUT draw, points and all.
function without(geo, out) {
  const made = new THREE.BufferGeometry(), keep = [], stay = [...new Set(geo.groups.map((g) => g.materialIndex))].filter((i) => !out.has(i));
  const number = (i) => i - [...out].filter((o) => o < i).length;
  for (const g of geo.groups) {
    if (!stay.includes(g.materialIndex)) continue;
    made.addGroup(keep.length, g.count, number(g.materialIndex));
    for (let i = g.start; i < g.start + g.count; i++) keep.push(geo.index ? geo.index.getX(i) : i);
  }
  const place = new Map(), from = [];
  const order = keep.map((v) => {
    if (!place.has(v)) place.set(v, from.push(v) - 1);
    return place.get(v);
  });
  const pick = (a) => {
    const n = a.itemSize, array = new a.array.constructor(from.length * n);
    from.forEach((v, i) => { for (let k = 0; k < n; k++) array[i * n + k] = a.array[v * n + k]; });
    return new a.constructor(array, n, a.normalized);
  };
  for (const [key, a] of Object.entries(geo.attributes)) made.setAttribute(key, pick(a));
  for (const [key, list] of Object.entries(geo.morphAttributes)) made.morphAttributes[key] = list.map((a) => Object.assign(pick(a), { name: a.name }));
  made.morphTargetsRelative = geo.morphTargetsRelative;
  if (geo.index) made.setIndex(order);
  made.name = geo.name;
  return made;
}

// Parts the character does without: src.out is the list of their materials. They can come back, so the whole meshes are kept
// in src.whole: mesh -> { geometry, slots: its materials, out: the numbers of those left out, many: does it have a list of them }.
function cut(src, mesh) {
  const w = src.whole.get(mesh), stay = w.slots.filter((_, i) => !w.out.has(i));
  mesh.visible = stay.length > 0;
  if (!stay.length) return;
  mesh.geometry = w.out.size ? without(w.geometry, w.out) : w.geometry;
  mesh.material = w.many ? stay : stay[0];
}
function change(src, material, leave) {
  src.whole ||= new Map(src.meshes.map((m) => [m, { geometry: m.geometry, slots: [].concat(m.material), out: new Set(), many: Array.isArray(m.material) }]));
  for (const [mesh, w] of src.whole) {
    // Other pictures may have been put on meanwhile.
    const now = [].concat(mesh.material);
    if (mesh.visible) w.slots.map((_, i) => i).filter((i) => !w.out.has(i)).forEach((i, k) => (w.slots[i] = now[k] || w.slots[i]));
    let touched = false;
    w.slots.forEach((m, i) => {
      if (m === material && leave !== w.out.has(i)) touched = !!(leave ? w.out.add(i) : w.out.delete(i));
    });
    if (touched) cut(src, mesh);
  }
  src.meshes = [...src.whole.keys()].filter((m) => src.whole.get(m).out.size < src.whole.get(m).slots.length);
  src.out = [...new Set([...src.whole.values()].flatMap((w) => [...w.out].map((i) => w.slots[i])))];
}
// Can MATERIAL's part be left out? Not when nothing else would remain, or when the file keeps its points in a mixed form.
export function canLeave(src, material) {
  if (!src.meshes.some((mesh) => [].concat(mesh.material).some((m) => m !== material))) return false;
  return src.meshes.every((mesh) => !Array.isArray(mesh.material) || !mesh.material.includes(material) || Object.values(mesh.geometry.attributes).every((a) => !a.isInterleavedBufferAttribute));
}
export const leaveOut = (src, material) => canLeave(src, material) && (change(src, material, true), true);
export const bringBack = (src, material) => change(src, material, false);

// A layer nobody can see: a lens over the eyes, say. Only glTF files are to be believed here; an FBX often calls a solid part clear.
const isNothing = (m) => !!m && !m.map && !m.alphaMap && m.transparent && (m.opacity ?? 1) <= 0.1;
// Leaves the shine of the eyes, and layers that can't be seen, out of a model just read. Returns the names of what is gone.
export function leaveShine(src, format = "") {
  const sure = /^(GLB|GLTF|VRM)$/.test(format), shine = [...new Set(src.meshes.flatMap((mesh) => [].concat(mesh.material)))].filter((m) => isShine(m) || (sure && isNothing(m)));
  return shine.filter((m) => leaveOut(src, m)).map((m) => m.name);
}

// Pictures for materials that have none, from the files beside the model, by name and only where the name says it clearly.
// Returns how many materials got one.
export async function dressBare(root, files, modelName, bottom) {
  const bare = new Map(); // material -> its names
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes.uv) return;
    for (const m of [].concat(o.material)) {
      if (!m?.color || hasPicture(m) || isGlass(m) || isShine(m)) continue;
      const { r, g, b } = m.color;
      if (Math.min(r, g, b) <= 0.3 || Math.max(r, g, b) - Math.min(r, g, b) >= 0.05) continue; // it has a colour of its own
      const names = bare.get(m) || bare.set(m, new Set([m.name])).get(m);
      if (![].concat(o.material)[1]) names.add(o.name);
    }
  });
  const list = [...bare.keys()];
  const match = matchPictures(nearPictures(files, modelName), list.map((m, id) => ({ id, names: [...bare.get(m)], bare: true })), true);
  const read = new Map(), get = (f, colour) => (read.has(f) ? read : read.set(f, loadPicture(f, colour))).get(f);
  let done = 0;
  for (const [id, { colour, normal }] of match.parts) {
    const m = list[id], [c, n] = await Promise.all([colour && get(colour, true), normal && get(normal, false)]);
    if (!c) continue;
    for (const t of [c, n]) if (t) (t.flipY = bottom), (t.needsUpdate = true);
    m.map = c;
    m.color.setRGB(1, 1, 1);
    if (n && !m.normalMap) m.normalMap = n;
    m.needsUpdate = true;
    done++;
  }
  return done;
}

// Takes the clear layers off the model. Returns their names.
export function dropGlass(src) {
  const glass = glassMeshes(src);
  if (!glass.length || glass.length === src.meshes.length) return [];
  for (const mesh of glass) {
    mesh.visible = false;
    if (!mesh.children.length) mesh.removeFromParent();
  }
  src.meshes = src.meshes.filter((m) => !glass.includes(m));
  return glass.map((m) => m.name || "a clear part");
}
