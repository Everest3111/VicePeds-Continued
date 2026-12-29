// A project: the model as it is now (rigged here, textures put right) with everything chosen for it, in one file that needs
// nothing beside it. "VPIMPORT", the length of the choices, the choices as JSON, then the model as a .glb.
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { resetSource } from "./fit.js";
import { uprightPixels } from "./exporters/glb.js";

export const PROJECT_EXT = "vpproject";
const MAGIC = "VPIMPORT";

// The model in its rest pose. How strong its bumps are, and which way round, is kept beside them: glTF has one number for it.
export async function modelBytes(src) {
  const { norm } = src, keep = [norm.position.clone(), norm.quaternion.clone(), norm.scale.clone()], marked = new Set();
  const materials = new Set(src.meshes.flatMap((m) => [].concat(m.material)).filter(Boolean));
  for (const m of materials) if (m.normalScale) (m.userData.vpBumps = m.normalScale.toArray()), marked.add(m);
  const pixels = uprightPixels(norm);
  try {
    resetSource(src);
    return new Uint8Array(await new GLTFExporter().parseAsync(norm, { binary: true, onlyVisible: false }));
  } finally {
    pixels();
    for (const m of marked) delete m.userData.vpBumps;
    norm.position.copy(keep[0]);
    norm.quaternion.copy(keep[1]);
    norm.scale.copy(keep[2]);
    norm.updateMatrixWorld(true);
  }
}
export function restoreBumps(root) {
  root.traverse((o) => {
    for (const m of [].concat(o.material || [])) if (Array.isArray(m?.userData?.vpBumps) && m.normalScale) m.normalScale.fromArray(m.userData.vpBumps), delete m.userData.vpBumps;
  });
}
// Says whether the model itself is another one than before: its shapes and the pictures on it.
export const looksOf = (src) => src.norm.uuid + src.meshes.map((m) => m.geometry.uuid + [].concat(m.material).map((x) => x && [x.uuid, x.version, x.color?.getHex(), x.map?.uuid, x.map?.version, x.normalMap?.uuid, x.normalMap?.version, x.normalScale?.toArray()].join()).join()).join("|");

export function pack(choices, model) {
  const words = new TextEncoder().encode(JSON.stringify(choices)), out = new Uint8Array(12 + words.length + model.length);
  out.set(new TextEncoder().encode(MAGIC));
  new DataView(out.buffer).setUint32(8, words.length, true);
  out.set(words, 12);
  out.set(model, 12 + words.length);
  return out;
}
export function unpack(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < 32 || new TextDecoder().decode(b.subarray(0, 8)) !== MAGIC) throw new Error("That isn't a VicePeds Continued Importer project.");
  const n = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(8, true);
  if (12 + n + 20 > b.length) throw new Error("This project file is damaged or was cut off.");
  let choices;
  try {
    choices = JSON.parse(new TextDecoder().decode(b.subarray(12, 12 + n)));
  } catch {
    throw new Error("This project file is damaged.");
  }
  const model = b.slice(12 + n);
  if (new TextDecoder().decode(model.subarray(0, 4)) !== "glTF" || new DataView(model.buffer).getUint32(8, true) !== model.length) throw new Error("The model in this project file is damaged or was cut off.");
  if (!(choices.version <= 1)) throw new Error("This project was made with a newer importer.");
  return { choices, model };
}
