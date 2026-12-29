// The ViceDynamics settings, as in the game's menu (F4, Addons, ViceDynamics): what is moved here counts at once for the test
// motion, and Save to game writes it where the mod reads it. They start as the game has them now.
import { SETTINGS, FLOATY, keyOf, normalOf, normalSettings } from "./vicephysics.js";
const $ = (id) => document.getElementById(id);
const PARTS = [["tail", "Tail"], ["ear", "Ears"], ["hair", "Hair"]];

// app: { host, who() -> "jason" or "lucia", status(text, error, good), started() when a change should be seen }
export function physicsPanel(app) {
  const panel = $("physPanel"), now = { jason: normalSettings("jason"), lucia: normalSettings("lucia"), floaty: false };
  let saved = null, part = "tail", said = "";
  const all = (state) => Object.fromEntries([[FLOATY, state.floaty ? 1 : 0], ...["jason", "lucia"].flatMap((who) => SETTINGS.filter((s) => who === "lucia" || s.label !== "Front Hair Movement").map((s) => [keyOf(who, s), state[who][s.label]]))]);
  const changed = () => { const mine = all(now); return Object.keys(mine).filter((k) => mine[k] !== saved?.[k]); };
  const take = (values) => {
    for (const who of ["jason", "lucia"]) for (const s of SETTINGS) {
      const v = values[keyOf(who, s)];
      if (Number.isFinite(v)) now[who][s.label] = Math.max(s.low, Math.min(s.high, v));
    }
    if (Number.isFinite(values[FLOATY])) now.floaty = values[FLOATY] !== 0;
  };
  const say = (text) => ((said = text), render());

  function render() {
    const who = app.who(), n = changed().length;
    $("physWho").textContent = who === "lucia" ? "Lucia" : "Jason";
    $("physFloaty").checked = now.floaty;
    for (const b of $("physParts").children) b.classList.toggle("on", b.dataset.part === part);
    $("physRows").replaceChildren(...SETTINGS.filter((s) => s.part === part && (who === "lucia" || s.label !== "Front Hair Movement")).map((s) => {
      const row = document.createElement("label"), name = document.createElement("span"), value = document.createElement("b"), slider = document.createElement("input"), help = document.createElement("small");
      row.className = "physRow";
      name.textContent = who === "jason" && s.part === "hair" ? s.label.replace("Hair", "Mane") : s.label;
      Object.assign(slider, { type: "range", min: s.low, max: s.high, step: s.step });
      slider.value = now[who][s.label];
      const show = () => { value.textContent = `${now[who][s.label]}${s.unit}`; row.classList.toggle("moved", now[who][s.label] !== normalOf(who, s)); };
      slider.oninput = () => { now[who][s.label] = Number(slider.value); said = ""; show(); foot(); app.started(); };
      slider.ondblclick = () => { now[who][s.label] = normalOf(who, s); render(); };
      slider.title = "Double-click: back to normal";
      help.textContent = s.what;
      show();
      row.append(name, value, slider, help);
      return row;
    }));
    foot();
  }
  function foot() {
    const n = changed().length;
    $("physSave").disabled = !app.host?.physics || !n;
    $("physNote").textContent = said || (!app.host?.physics ? "Saving to the game needs the desktop app." : !saved ? "" : n ? `${n} change${n === 1 ? "" : "s"} not saved to the game yet.` : "The same as in your game.");
  }
  async function load() {
    if (!app.host?.physics) return render();
    const r = await app.host.physics();
    saved = { ...all({ jason: normalSettings("jason"), lucia: normalSettings("lucia"), floaty: false }), ...(r.values || {}) };
    take(r.values || {});
    render();
  }
  for (const [id, label] of PARTS) {
    const b = document.createElement("button");
    b.textContent = label;
    b.dataset.part = id;
    b.onclick = () => ((part = id), render());
    $("physParts").append(b);
  }
  $("physFloaty").onchange = () => ((now.floaty = $("physFloaty").checked), (said = ""), foot(), app.started());
  $("physNormal").onclick = () => {
    const who = app.who();
    for (const s of SETTINGS) if (s.part === part) now[who][s.label] = normalOf(who, s);
    said = "";
    render();
  };
  $("physSave").onclick = async () => {
    const mine = all(now), r = await app.host.physics(Object.fromEntries(changed().map((k) => [k, mine[k]])));
    if (r.error) return say(r.error), app.status(r.error, true);
    saved = { ...saved, ...r.values };
    say("");
    app.status("Saved. The game uses these ViceDynamics settings from its next start.", false, true);
  };
  $("physClose").onclick = () => api.show(false);
  const api = {
    show(on) {
      panel.classList.toggle("hidden", !on);
      $("physics").classList.toggle("on", on);
      if (on) render();
    },
    get shown() { return !panel.classList.contains("hidden"); },
    render: () => !panel.classList.contains("hidden") && render(),
    // What the test motion moves the tail, ears and hair with.
    settings: () => ({ values: now[app.who()], floaty: now.floaty }),
  };
  load().catch((e) => say(e.message));
  return api;
}
