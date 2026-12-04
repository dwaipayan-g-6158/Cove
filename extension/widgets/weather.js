// Weather for a city you type (no location permission). Data: Open-Meteo, free and keyless. Cached 30 min.
import { setPrefs } from "../lib/prefs.js";
import { icon } from "../lib/links.js";
import { card, el, MIN } from "./common.js";

const CACHE = "w:weather";

// WMO weather codes → label + icon.
function describe(code) {
  if (code === 0) return ["Clear", "sun"];
  if (code <= 2) return ["Partly cloudy", "cloud"];
  if (code === 3) return ["Overcast", "cloud"];
  if (code <= 48) return ["Fog", "fog"];
  if (code <= 67 || (code >= 80 && code <= 82)) return ["Rain", "rain"];
  if (code <= 77 || code === 85 || code === 86) return ["Snow", "snow"];
  if (code >= 95) return ["Thunderstorm", "storm"];
  return ["—", "cloud"];
}

function unitFor(pref) {
  if (pref === "c" || pref === "f") return pref;
  return /^en-(US|LR|MM)$/i.test(navigator.language) ? "f" : "c";
}

async function geocode(city) {
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&name=${encodeURIComponent(city)}`);
  const j = await r.json();
  const hit = j.results?.[0];
  if (!hit) throw new Error(`Couldn't find “${city}”.`);
  return { lat: hit.latitude, lon: hit.longitude, label: [hit.name, hit.country_code].filter(Boolean).join(", ") };
}

async function forecast(w, unit) {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${w.lat}&longitude=${w.lon}` +
    `&current=temperature_2m,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto` +
    (unit === "f" ? "&temperature_unit=fahrenheit" : "");
  const r = await fetch(url);
  if (!r.ok) throw new Error("Weather is unavailable right now.");
  const j = await r.json();
  return {
    temp: Math.round(j.current.temperature_2m),
    code: j.current.weather_code,
    isDay: j.current.is_day === 1,
    hi: Math.round(j.daily.temperature_2m_max[0]),
    lo: Math.round(j.daily.temperature_2m_min[0]),
  };
}

export function mount(ctx) {
  const w = ctx.prefs.weather || {};
  const { root, head, body } = card({ id: "weather", label: w.label || "Weather", iconName: "sun" });
  const unit = unitFor(w.unit);

  function askCity(message) {
    const input = el("input", { className: "input", placeholder: "Your city", value: w.city || "", autocomplete: "off" });
    const go = el("button", { className: "btn sm primary", type: "submit", textContent: "Set" });
    const form = el("form", { className: "w-form" }, input, go);
    const err = el("div", { className: "w-empty", textContent: message || "Type a city to see the weather. No location access needed." });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const city = input.value.trim();
      if (!city) return;
      go.disabled = true;
      try {
        const g = await geocode(city);
        await chrome.storage.local.remove(CACHE);
        await setPrefs({ weather: { city, label: g.label, lat: g.lat, lon: g.lon } }); // re-mounts the widget
      } catch (ex) {
        err.textContent = ex.message || "Couldn't find that place.";
        go.disabled = false;
      }
    });
    body.replaceChildren(el("div", { style: "display:grid;gap:8px" }, form, err));
    setTimeout(() => input.focus(), 0);
  }

  const change = el("button", { className: "link-btn", type: "button", textContent: "Change", style: "font-size:12px" });
  change.addEventListener("click", () => askCity());
  head.append(change);

  function render(d) {
    const [label, ico] = describe(d.code);
    const iconName = !d.isDay && ico === "sun" ? "moon" : ico;
    body.replaceChildren(
      el(
        "div",
        { className: "weather" },
        icon(iconName, "big"),
        el(
          "div",
          {},
          el("div", { className: "temp", textContent: `${d.temp}°` }),
          el("div", { className: "cond", textContent: label }),
          el("div", { className: "range", textContent: `H ${d.hi}°  ·  L ${d.lo}°` }),
        ),
      ),
    );
  }

  if (w.lat == null || w.lon == null) {
    askCity();
    return root;
  }
  (async () => {
    const key = `${w.lat},${w.lon},${unit}`;
    const cached = (await chrome.storage.local.get(CACHE))[CACHE];
    if (cached?.key === key) render(cached.data);
    else body.append(el("div", { className: "w-empty", textContent: "Checking the sky…" }));
    if (cached?.key === key && Date.now() - cached.at < 30 * MIN) return;
    try {
      const data = await forecast(w, unit);
      chrome.storage.local.set({ [CACHE]: { key, at: Date.now(), data } });
      render(data);
    } catch (ex) {
      if (cached?.key !== key) body.replaceChildren(el("div", { className: "w-empty", textContent: ex.message || "Weather is unavailable right now." }));
    }
  })();
  return root;
}
