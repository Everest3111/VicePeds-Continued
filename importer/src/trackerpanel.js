// The ankle tracker's sliders. It sits on the shin by itself; here it can be moved, turned, sized or left out.
import { SLIDERS, START, settings, isStart, TrackerView } from "./tracker.js";
const $ = (id) => document.getElementById(id);

// app: { fitted(), lucia(), status(text, error), changed() after a slider was moved }
export function trackerPanel(app) {
  let want = { ...START }, view = null, held = 0, look = false;
  const note = (text) => ($("trackNote").textContent = text);
  function show() {
    if (held || !api.shown || view || !app.fitted() || !app.lucia()) return;
    app.atRest();
    view = new TrackerView(app.fitted());
    apply();
    if (look) app.look(view.bone);
    look = false;
    app.again();
  }
  function apply() {
    if (view && !view.update(want)) return note("No shin was found on this character, so the tracker stays where the game has it.");
    note(want.hide ? "The tracker is left out of the game for this character." : isStart(want) ? "Placed by itself." : "Placed by hand.");
  }
  function drop() {
    view?.dispose();
    view = null;
  }
  function rows() {
    $("trackHide").checked = want.hide;
    $("trackRows").replaceChildren(...SLIDERS.map((s) => {
      const row = document.createElement("label"), name = document.createElement("span"), value = document.createElement("b"), slider = document.createElement("input"), help = document.createElement("small");
      row.className = "physRow";
      name.textContent = s.label;
      Object.assign(slider, { type: "range", min: s.low, max: s.high, step: s.step, disabled: want.hide, title: "Double-click: back to normal" });
      slider.value = want[s.id] * s.per;
      const say = () => ((value.textContent = `${Math.round(want[s.id] * s.per * 10) / 10}${s.unit}`), row.classList.toggle("moved", want[s.id] !== START[s.id]));
      const to = (v) => ((want = settings({ ...want, [s.id]: v / s.per })), say(), apply(), app.changed());
      slider.oninput = () => to(Number(slider.value));
      slider.ondblclick = () => (to(s.normal), (slider.value = s.normal));
      help.textContent = s.what;
      say();
      row.append(name, value, slider, help);
      return row;
    }));
  }
  $("trackHide").onchange = () => ((want = { ...want, hide: $("trackHide").checked }), rows(), apply(), app.changed());
  $("trackNormal").onclick = () => ((want = { ...START }), rows(), apply(), app.changed());
  $("trackClose").onclick = () => api.show(false);
  const api = {
    get shown() { return !$("trackPanel").classList.contains("hidden"); },
    show(on) {
      on = on && app.lucia();
      $("trackPanel").classList.toggle("hidden", !on);
      $("tracker").classList.toggle("on", on);
      if (!on) return drop(), app.away();
      look = true;
      rows();
      if (!app.fitted()) note("Open a character first.");
      show();
    },
    // Another fit, or none: the tracker comes back on the new one.
    refit() { drop(); if (api.shown) show(); },
    get want() { return want; },
    set want(given) { want = settings(given); if (api.shown) rows(), apply(); },
    // What goes into the model for the build; nothing when it sits by itself.
    chosen: () => (app.lucia() && !isStart(want) ? { ...want } : undefined),
    // Runs F with the tracker off the model: it is the game's, and never goes into a file.
    async without(f) {
      held++; // nor does one come back while the file is written
      drop();
      try { return await f(); } finally { if (!--held) show(); }
    },
  };
  return api;
}
