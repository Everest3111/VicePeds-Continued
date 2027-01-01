// The ViceDynamics settings, as in the game's menu (F4, Addons, ViceDynamics): what is moved here counts at once for the test
// motion, and Save to game writes it where the mod reads it. They start as the game has them now.
import { SETTINGS, FLOATY, keyOf, normalOf, normalSettings } from "./vicephysics.js";
import { VALUES, NORMAL } from "./added.js";
const $ = (id) => document.getElementById(id);
const WHOSE = ["jason", "lucia", "custom"]; // the pages: who stands in a lead's place, and the characters somebody added
const PARTS = [["tail", "Tail"], ["ear", "Ears"], ["hair", "Hair"], ["added", "Added"]];

// app: { host, who() -> "jason" or "lucia", status(text, error, good), started() when a change should be seen }
export function physicsPanel(app) {
  const panel = $("physPanel"), normal = () => ({ ...Object.fromEntries(WHOSE.map((who) => [who, normalSettings(who)])), floaty: false }), now = normal();
  let saved = null, part = "tail", said = "", custom = false, which = 0;
  const whose = () => (custom ? "custom" : app.who());
  const all = (state) => Object.fromEntries([[FLOATY, state.floaty ? 1 : 0], ...WHOSE.flatMap((who) => SETTINGS.filter((s) => who !== "jason" || s.label !== "Front Hair Movement").map((s) => [keyOf(who, s), state[who][s.label]]))]);
  const changed = () => { const mine = all(now); return Object.keys(mine).filter((k) => mine[k] !== saved?.[k]); };
  const take = (values) => {
    for (const who of WHOSE) for (const s of SETTINGS) {
      const v = values[keyOf(who, s)];
      if (Number.isFinite(v)) now[who][s.label] = Math.max(s.low, Math.min(s.high, v));
    }
    if (Number.isFinite(values[FLOATY])) now.floaty = values[FLOATY] !== 0;
  };
  const say = (text) => ((said = text), render());

  function render() {
    const who = whose(), n = changed().length;
    $("physWho").options[0].textContent = app.who() === "lucia" ? "Lucia" : "Jason";
    $("physFloaty").checked = now.floaty;
    for (const b of $("physParts").children) b.classList.toggle("on", b.dataset.part === part);
    if (part === "added") return renderAdded();
    $("physRows").replaceChildren(...SETTINGS.filter((s) => s.part === part && (who !== "jason" || s.label !== "Front Hair Movement")).map((s) => {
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
  // The parts the user added: their sliders belong to the model and are saved with it, not with the game's settings.
  function renderAdded() {
    const list = app.added(), rows = [];
    which = Math.max(0, Math.min(which, list.length - 1));
    if (list.length) {
      const sel = document.createElement("select"), mine = list[which];
      sel.id = "physAdded";
      sel.append(...list.map((g, i) => new Option(g.name, String(i))));
      sel.value = String(which);
      sel.onchange = () => ((which = Number(sel.value)), render());
      rows.push(sel, ...VALUES.map((s, i) => {
        const row = document.createElement("label"), name = document.createElement("span"), value = document.createElement("b"), slider = document.createElement("input"), help = document.createElement("small");
        row.className = "physRow";
        name.textContent = s.label;
        Object.assign(slider, { type: "range", min: s.low, max: s.high, step: 1 });
        slider.value = mine.values[i];
        const show = () => { value.textContent = `${mine.values[i]}${s.unit}`; row.classList.toggle("moved", mine.values[i] !== s.normal); };
        slider.oninput = () => { mine.values[i] = Number(slider.value); show(); app.tuned(); app.started(); };
        slider.ondblclick = () => { mine.values[i] = s.normal; app.tuned(); render(); };
        slider.title = "Double-click: back to normal";
        help.textContent = s.what;
        show();
        row.append(name, value, slider, help);
        return row;
      }));
    }
    $("physRows").replaceChildren(...rows);
    foot();
  }
  function foot() {
    if (part === "added") {
      $("physSave").disabled = true;
      $("physNote").textContent = app.added().length ? "These are saved with your character. In the game they are under ViceDynamics, Added Parts." : "No added parts yet. Add one on the right, under Added parts.";
      return;
    }
    const n = changed().length;
    $("physSave").disabled = !app.host?.physics || !n;
    $("physNote").textContent = said || (!app.host?.physics ? "Saving to the game needs the desktop app." : !saved ? "" : n ? `${n} change${n === 1 ? "" : "s"} not saved to the game yet.` : "The same as in your game.");
  }
  async function load() {
    if (!app.host?.physics) return render();
    const r = await app.host.physics();
    saved = { ...all(normal()), ...(r.values || {}) };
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
  $("physWho").onchange = () => ((custom = $("physWho").value === "custom"), (said = ""), render(), app.started());
  $("physFloaty").onchange = () => ((now.floaty = $("physFloaty").checked), (said = ""), foot(), app.started());
  $("physNormal").onclick = () => {
    if (part === "added") {
      const mine = app.added()[which];
      if (mine) mine.values.splice(0, VALUES.length, ...NORMAL()), app.tuned();
      return render();
    }
    const who = whose();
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
    part(i) { part = "added"; which = i; render(); },
    get shown() { return !panel.classList.contains("hidden"); },
    render: () => !panel.classList.contains("hidden") && render(),
    // What the test motion moves the tail, ears and hair with.
    settings: () => {
      const values = { ...now[whose()] };
      if (custom && app.who() === "lucia") values["Hair Bounce"] *= normalOf("lucia", { label: "Hair Bounce" }) / 50; // short hair like hers bobs less, as in the plugin
      return { values, floaty: now.floaty, world: custom, level: app.who() === "lucia" ? 0.5 : 0 };
    },
  };
  load().catch((e) => say(e.message));
  return api;
}
