import { absolute, getConfig, isConfigured, request, sameUrlKey } from "./lib/api.js";
import { applyTheme, iconUri, isDarkFor, minimalThumbUri } from "./lib/cove-ui.js";
import { COVE_LINKS, appUrl, hydrateIcons, icon } from "./lib/links.js";
import { CALM_SCENES, clearScene, getScene, mountScene } from "./lib/calm.js";
import { getBgImage, getPrefs, onPrefsChange, setPrefs, storeBgImage } from "./lib/prefs.js";

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const ACCENTS = { lagoon: "#1D7A80", apricot: "#E07A4A", kelp: "#36775A", tide: "#3566A8", urchin: "#7D4F94", coral: "#C9404F" };
const WIDGETS = ["recent", "rediscover", "week", "weather", "scratch"];

let cfg;
let prefs;
let settings = null;
let me = null;
let groups = [];
let activeGroupId = null;
let openKeys = new Set();
let results = [];
let activeResult = 0;
let inboxTotal = null;
const inboxListeners = new Set();

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  for (const c of children) if (c != null && c !== false) node.append(c);
  return node;
};
const toCove = (path) => appUrl(cfg, path);

hydrateIcons();

// ------------------------------------------------------------ cache (instant paint)

async function cached(key) {
  return (await chrome.storage.local.get(key))[key];
}
function remember(key, value) {
  chrome.storage.local.set({ [key]: value });
}

// ------------------------------------------------------------ toast

let toastTimer;
function toast(text, action, ms = 3200) {
  const t = $("toast");
  t.replaceChildren(el("span", { textContent: text }));
  if (action) {
    const b = el("button", { type: "button", textContent: action.label });
    b.addEventListener("click", () => {
      t.classList.remove("show");
      action.run();
    });
    t.append(b);
  }
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), action ? Math.max(ms, 6000) : ms);
}

// ------------------------------------------------------------ theme + background

// The theme's colours, then the accent the user picked, if any. Runs again when the background changes:
// over a dark picture a light theme takes its dark palette's accent (see applyTheme), unless the user picked one.
function paintTheme() {
  if (!settings) return;
  const accent = settings.accent === "theme" ? null : ACCENTS[settings.accent] || (/^#[0-9a-f]{6}$/i.test(settings.accent || "") ? settings.accent : null);
  applyTheme(settings, root, { onPhoto: !accent && root.classList.contains("on-photo") });
  if (accent) root.style.setProperty("--primary", accent);
}

function applySettings(s) {
  if (!s) return;
  settings = s;
  paintTheme();
  const iconSrc = iconUri(s);
  document.querySelectorAll("img.mark").forEach((m) => { m.src = iconSrc; });
  $("grid").style.setProperty("--cols", String(Math.min(Math.max(Number(s.columns) || 6, 2), 10)));
  $("grid").classList.toggle("no-titles", s.showTitles === false);
  $("grid").classList.toggle("spotlight-grid", dialStyle() === "spotlight");
  syncDrawerServer();
}

function luminance(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// Sample wallpapers: layered gradients, so they are crisp at any size, work offline and need no downloads.
const WALLPAPERS = [
  { id: "lagoon", name: "Lagoon", base: "#0b2e36", art: "radial-gradient(ellipse at 20% 15%, #2fa7a0cc, transparent 55%), radial-gradient(ellipse at 85% 80%, #1d5f8acc, transparent 60%), linear-gradient(160deg, #0b2e36, #071a22)" },
  { id: "dawn", name: "Dawn", base: "#3a1f3d", art: "radial-gradient(ellipse at 75% 10%, #ffb47acc, transparent 50%), radial-gradient(ellipse at 15% 90%, #c9404fcc, transparent 55%), linear-gradient(180deg, #5b2a55, #1f1230)" },
  { id: "aurora", name: "Aurora", base: "#06141f", art: "radial-gradient(ellipse 80% 40% at 30% 25%, #3ce0a0aa, transparent 70%), radial-gradient(ellipse 60% 35% at 70% 40%, #7d4fd4aa, transparent 70%), linear-gradient(180deg, #06141f, #0d0a24)" },
  { id: "dune", name: "Dune", base: "#7a4a2a", art: "radial-gradient(ellipse 120% 50% at 50% 110%, #4a2614, transparent 60%), radial-gradient(ellipse 120% 40% at 30% 80%, #b8693acc, transparent 60%), linear-gradient(180deg, #f2c48d, #c47a45 55%, #7a4a2a)" },
  { id: "forest", name: "Forest", base: "#12261c", art: "radial-gradient(ellipse at 50% 0%, #6fae7a99, transparent 55%), radial-gradient(ellipse at 10% 100%, #0a1a12, transparent 60%), linear-gradient(170deg, #2b5a3e, #12261c 70%)" },
  { id: "dusk", name: "Dusk", base: "#1b1d3a", art: "radial-gradient(circle at 70% 65%, #ff8a5c 0 6%, #ff8a5c55 9%, transparent 26%), linear-gradient(180deg, #2a2f6b, #7a3e6e 60%, #e07a4a)" },
  { id: "graphite", name: "Graphite", base: "#16181c", art: "radial-gradient(ellipse at 30% 20%, #3a3f48, transparent 60%), radial-gradient(ellipse at 80% 90%, #22262d, transparent 60%), linear-gradient(160deg, #1f2227, #0e0f12)" },
  { id: "blossom", name: "Blossom", base: "#e9c6d3", art: "radial-gradient(ellipse at 20% 20%, #fff1f5, transparent 55%), radial-gradient(ellipse at 80% 70%, #c98bb0cc, transparent 55%), linear-gradient(150deg, #f4d9e2, #b98ab6)" },
];

function renderWallpapers() {
  const box = $("bg-samples");
  if (box.childElementCount) return;
  for (const w of WALLPAPERS) {
    const b = el("button", { type: "button", className: "wp", title: w.name });
    b.dataset.v = w.id;
    b.style.backgroundColor = w.base;
    b.style.backgroundImage = w.art;
    b.setAttribute("aria-label", `${w.name} wallpaper`);
    b.addEventListener("click", () => setPrefs({ background: { kind: "sample", sample: w.id } }));
    box.append(b);
  }
}

function renderCalmScenes() {
  const box = $("calm-scenes");
  if (box.childElementCount) return;
  for (const s of CALM_SCENES) {
    const b = el("button", { type: "button", className: "wp", title: `${s.name} scene` });
    b.dataset.v = s.id;
    b.style.backgroundColor = s.base;
    b.style.backgroundImage = s.art;
    b.setAttribute("aria-label", `${s.name} scene`);
    b.addEventListener("click", () => setPrefs({ background: { kind: "calm", scene: s.id } }));
    box.append(b);
  }
}

async function applyBackground(p) {
  const bg = $("bg");
  const b = p.background || {};
  bg.style.backgroundImage = "";
  bg.style.backgroundColor = "";
  bg.style.filter = "";
  bg.style.setProperty("--dim", "0");
  if (b.kind !== "calm") clearScene(bg);
  let custom = false;
  let onPhoto = false;
  if (b.kind === "solid") {
    custom = true;
    bg.style.backgroundColor = b.color || "#12303a";
    bg.style.setProperty("--dim", String(b.dim ?? 0));
    onPhoto = luminance(b.color) * (1 - (b.dim ?? 0)) < 0.18;
  } else if (b.kind === "sample") {
    const w = WALLPAPERS.find((x) => x.id === b.sample) || WALLPAPERS[0];
    custom = true;
    onPhoto = true;
    bg.style.backgroundColor = w.base;
    bg.style.backgroundImage = w.art;
    bg.style.setProperty("--dim", String(b.dim ?? 0.15));
  } else if (b.kind === "calm") {
    const scene = getScene(b.scene);
    custom = true;
    onPhoto = true;
    bg.style.backgroundColor = scene.base;
    bg.style.setProperty("--dim", String(b.dim ?? 0.15));
    mountScene(bg, scene.id);
  } else if (b.kind === "image") {
    const img = await getBgImage();
    if (img) {
      custom = true;
      onPhoto = true;
      bg.style.backgroundImage = `url("${img}")`;
      bg.style.setProperty("--dim", String(b.dim ?? 0.3));
      bg.style.filter = b.blur ? `blur(${b.blur}px)` : "";
    }
  }
  // Paint the page itself too, so overscroll never shows the theme colour behind a custom background.
  root.style.backgroundColor = !custom ? "" : b.kind === "solid" ? b.color || "#12303a" : b.kind === "sample" || b.kind === "calm" ? bg.style.backgroundColor : "#000";
  root.classList.toggle("custom-bg", custom);
  root.classList.toggle("on-photo", onPhoto);
  paintTheme();
}

// ------------------------------------------------------------ clock + greeting

let clockTimer;
function pad(n) {
  return String(n).padStart(2, "0");
}
function renderClock() {
  const now = new Date();
  const c = $("clock");
  if (!prefs.showClock) c.replaceChildren();
  else {
    let h = now.getHours();
    let ampm = "";
    if (!prefs.clock24) {
      ampm = h < 12 ? "AM" : "PM";
      h = h % 12 || 12;
    }
    c.replaceChildren(
      ...[
        document.createTextNode(`${prefs.clock24 ? pad(h) : h}:${pad(now.getMinutes())}`),
        prefs.showSeconds ? el("span", { className: "sec", textContent: pad(now.getSeconds()) }) : null,
        ampm ? el("span", { className: "ampm", textContent: ampm }) : null,
      ].filter(Boolean),
    );
    c.setAttribute("aria-label", now.toLocaleTimeString());
  }
  const g = $("greeting");
  if (!prefs.showGreeting) g.replaceChildren();
  else {
    const h = now.getHours();
    const part = h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
    const first = (me?.name || "").trim().split(/\s+/)[0];
    const date = now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
    g.replaceChildren(
      ...[document.createTextNode(`${part}${first ? ", " : ""}`), first ? el("b", { textContent: first }) : null, document.createTextNode(` · ${date}`)].filter(Boolean),
    );
  }
}
function startClock() {
  clearTimeout(clockTimer);
  renderClock();
  const step = prefs.showSeconds ? 1000 : 60_000;
  const now = Date.now();
  clockTimer = setTimeout(startClock, step - (now % step) + 20);
}

// ------------------------------------------------------------ header: app menu, inbox

function buildMenus() {
  const menu = $("apps-menu");
  menu.replaceChildren();
  for (const link of COVE_LINKS) {
    const a = el("a", { href: toCove(link.path), role: "menuitem" }, el("span", { className: "tile-ico" }, icon(link.icon)), el("span", { textContent: link.label }));
    if (link.id === "inbox") a.append(el("span", { className: "badge", id: "menu-inbox-badge", hidden: true }));
    menu.append(a);
  }
  const host = (() => {
    try {
      return new URL(cfg.server).host;
    } catch {
      return cfg.server;
    }
  })();
  menu.append(el("div", { className: "menu-foot" }, el("span", { textContent: host, title: host }), el("a", { href: toCove("/home"), textContent: "Open Cove ↗" })));

  const quick = $("quick-links");
  quick.replaceChildren(
    ...COVE_LINKS.filter((l) => ["library", "collections", "rediscover", "assistant"].includes(l.id)).map((l) =>
      el("a", { href: toCove(l.path) }, icon(l.icon), el("span", { textContent: l.label })),
    ),
  );
  $("brand").href = toCove("/home");
  $("tabs-manage").href = toCove("/home");
  $("inbox-btn").href = toCove("/inbox");
  $("nudge").href = toCove("/inbox");
}

function setMenu(open) {
  $("apps-menu").hidden = !open;
  $("apps-btn").setAttribute("aria-expanded", String(open));
  if (open) $("apps-menu").querySelector("a")?.focus();
}
$("apps-btn").addEventListener("click", (e) => {
  e.stopPropagation();
  setMenu($("apps-menu").hidden);
});
document.addEventListener("click", (e) => {
  if (!$("apps-menu").hidden && !$("apps-menu").contains(e.target)) setMenu(false);
});
$("apps-menu").addEventListener("keydown", (e) => {
  const items = [...$("apps-menu").querySelectorAll("a")];
  const i = items.indexOf(document.activeElement);
  const move = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 3, ArrowUp: -3 }[e.key];
  if (move) {
    e.preventDefault();
    items[Math.min(Math.max(i + move, 0), items.length - 1)]?.focus();
  } else if (e.key === "Escape") {
    setMenu(false);
    $("apps-btn").focus();
  }
});

function setInboxTotal(n) {
  inboxTotal = n;
  const label = n > 99 ? "99+" : String(n);
  for (const id of ["inbox-badge", "menu-inbox-badge"]) {
    const b = $(id);
    if (!b) continue;
    b.hidden = !n;
    b.textContent = label;
  }
  $("inbox-btn").title = n ? `Inbox · ${n} waiting` : "Inbox";
  renderNudge();
  inboxListeners.forEach((cb) => cb(n));
}

function renderNudge() {
  const show = Boolean(prefs.showInboxNudge && inboxTotal);
  $("nudge").hidden = !show;
  if (show) $("nudge-text").textContent = `${inboxTotal} link${inboxTotal === 1 ? "" : "s"} waiting in your Inbox`;
}

async function loadInbox() {
  const c = await cached("w:inbox");
  if (c?.data) setInboxTotal(c.data.total ?? 0);
  if (c?.at && Date.now() - c.at < 60_000) return;
  try {
    // A page of items too, so the popup can tell when a page is already sitting in the Inbox.
    const page = await request(cfg, "/dials?inbox=true&sort=recent&limit=100");
    remember("w:inbox", { at: Date.now(), data: page });
    setInboxTotal(page.total ?? page.items.length);
  } catch {
    // The badge simply stays as it was.
  }
}

// ------------------------------------------------------------ opening

async function refreshOpenTabs() {
  const tabs = await chrome.tabs.query({});
  openKeys = new Set(tabs.filter((t) => t.url).map((t) => sameUrlKey(t.url)));
}

async function openDial(dial, event) {
  request(cfg, `/dials/${dial.id}/visit`, { method: "POST" }).catch(() => {});
  const background = event && (event.ctrlKey || event.metaKey || event.button === 1);
  if (background) {
    chrome.tabs.create({ url: dial.url, active: false });
    return;
  }
  if (cfg.switchToOpenTab) {
    const key = sameUrlKey(dial.url);
    const [current, tabs] = await Promise.all([chrome.tabs.getCurrent(), chrome.tabs.query({})]);
    const existing = tabs.find((t) => t.id !== current?.id && t.url && sameUrlKey(t.url) === key);
    if (existing) {
      await chrome.tabs.update(existing.id, { active: true });
      await chrome.windows.update(existing.windowId, { focused: true });
      if (current?.id) chrome.tabs.remove(current.id);
      return;
    }
  }
  window.location.href = dial.url;
}

// ------------------------------------------------------------ rendering

function faviconImg(dial, className = "") {
  const src = absolute(cfg.server, dial.faviconUrl);
  if (!src) return null;
  const img = el("img", { src, alt: "", className, loading: "lazy" });
  img.addEventListener("error", () => img.remove());
  return img;
}

/** Tile picture: the calm, text-free page drawing unless the user picked a picture (or chose "Page picture"). */
function thumbImg(dial, className = "shot") {
  const minimal = el("img", { src: minimalThumbUri(dial.domain, dial.contentType, isDarkFor(settings), dial.siteColor, dial.siteDark, { url: dial.url, layout: dial.siteLayout }), alt: "", className, draggable: false });
  const shot = absolute(cfg.server, dial.thumbnailUrl);
  const style = settings?.thumbStyle ?? "minimal";
  const userPicked = dial.thumbnailSource === "upload" || dial.thumbnailSource === "custom" || dial.thumbnailSource === "capture";
  if (!shot || !(userPicked || style === "picture")) return minimal;
  const img = el("img", { src: shot, alt: "", className, loading: "lazy" });
  img.addEventListener("error", () => img.replaceWith(minimal));
  return img;
}

/** Framed: the site's logo (or its first letter) centred on white, for a link with no picture. */
function frameLogo(dial) {
  const letter = el("span", { className: "letter", textContent: (dial.title || dial.domain || "?").trim().charAt(0).toUpperCase() });
  const box = layer("center frame-logo");
  const src = absolute(cfg.server, dial.faviconUrl);
  if (!src) box.append(letter);
  else {
    const img = el("img", { src, alt: "", loading: "lazy", draggable: false });
    img.addEventListener("error", () => img.replaceWith(letter));
    box.append(img);
  }
  return box;
}

/** Framed: always the real page picture, whatever Tile pictures is set to; the logo when there is none. */
function framedPicture(dial) {
  const shot = absolute(cfg.server, dial.thumbnailUrl);
  if (!shot) return frameLogo(dial);
  const img = el("img", { src: shot, alt: "", className: "shot", loading: "lazy" });
  img.addEventListener("error", () => img.replaceWith(frameLogo(dial)));
  return img;
}

function tileAction(name, label, run) {
  const b = el("button", { type: "button", title: label }, icon(name));
  b.setAttribute("aria-label", label);
  b.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    run();
  });
  return b;
}

// Tile styles, matching the Cove web app's DialFace (Settings → Tile style).
const DIAL_STYLES = [
  ["flip", "Flip card"],
  ["logo", "Logo first"],
  ["badge", "Corner badge"],
  ["reveal", "Hover reveal"],
  ["spotlight", "Spotlight"],
  ["classic", "Classic"],
  ["frame", "Framed"],
];
const dialStyle = () => (DIAL_STYLES.some(([id]) => id === settings?.dialStyle) ? settings.dialStyle : "flip");

/** The site's colour: what Cove read from the page, else one derived from the domain. */
function brandColor(dial) {
  if (/^#[0-9a-f]{6}$/i.test(dial.siteColor || "")) return dial.siteColor;
  let h = 0;
  for (const c of dial.domain || "") h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360} 55% 45%)`;
}
function inkFor(bg) {
  if (!bg.startsWith("#")) return "#fff";
  const n = parseInt(bg.slice(1), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.62 ? "#111" : "#fff";
}
function logoEl(dial, size) {
  const box = el("span", { className: `logo ${size}` });
  const letter = el("span", { className: "letter", textContent: (dial.title || dial.domain || "?").trim().charAt(0).toUpperCase() });
  const src = absolute(cfg.server, dial.faviconUrl);
  if (!src) box.append(letter);
  else {
    const img = el("img", { src, alt: "", loading: "lazy", draggable: false });
    img.addEventListener("error", () => img.replaceWith(letter));
    box.append(img);
  }
  return box;
}
const layer = (cls, ...kids) => el("div", { className: `face ${cls}` }, ...kids);

/** Fills `.thumb` with the tile face for the chosen style. */
function dialFace(dial, thumb) {
  const style = dialStyle();
  const bg = brandColor(dial);
  thumb.dataset.style = style;
  thumb.style.setProperty("--brand", bg);
  thumb.style.setProperty("--brand-ink", inkFor(bg));
  const domain = () => el("span", { className: "domain", textContent: dial.domain || "" });
  switch (style) {
    case "classic":
      thumb.append(thumbImg(dial));
      break;
    case "frame":
      thumb.append(framedPicture(dial));
      break;
    case "reveal":
      thumb.append(layer("pic", thumbImg(dial)), layer("center reveal-logo", logoEl(dial, "lg")));
      break;
    case "badge":
      thumb.append(layer("pic", thumbImg(dial)), layer("brand-fill"), el("div", { className: "badge" }, logoEl(dial, "fill")));
      break;
    case "logo":
      thumb.append(layer("center brand-grad", logoEl(dial, "md"), domain()), layer("pic hover-show", thumbImg(dial)));
      break;
    case "spotlight":
      thumb.append(layer("center spot-glow", logoEl(dial, "lg")), layer("pic hover-show delayed", thumbImg(dial)));
      break;
    default:
      thumb.append(
        el(
          "div",
          { className: "flipper" },
          layer("center flip-front", el("div", { className: "flip-wash" }), el("div", { className: "flip-bar" }), logoEl(dial, "md"), domain()),
          layer("flip-back", thumbImg(dial)),
        ),
      );
  }
}

function dialTile(dial) {
  const thumb = el("div", { className: "thumb" });
  dialFace(dial, thumb);
  if (cfg.switchToOpenTab && openKeys.has(sameUrlKey(dial.url))) {
    thumb.append(el("span", { className: "open-badge", textContent: "open" }));
  }
  const actions = el(
    "div",
    { className: "actions" },
    tileAction("external", "Open in a background tab", () => {
      request(cfg, `/dials/${dial.id}/visit`, { method: "POST" }).catch(() => {});
      chrome.tabs.create({ url: dial.url, active: false });
      toast("Opened in a background tab");
    }),
    tileAction("copy", "Copy link", async () => {
      await navigator.clipboard.writeText(dial.url);
      toast("Link copied");
    }),
    tileAction("cove", "Show in Cove", () => (window.location.href = toCove("/home"))),
  );
  const a = el(
    "a",
    { className: dialStyle() === "frame" ? "dial framed" : "dial", href: dial.url, title: `${dial.title}\n${dial.url}` },
    thumb,
    actions,
    el("div", { className: "meta" }, faviconImg(dial), el("span", { textContent: dial.title })),
  );
  a.addEventListener("click", (e) => {
    e.preventDefault();
    openDial(dial, e);
  });
  a.addEventListener("auxclick", (e) => {
    if (e.button !== 1) return;
    e.preventDefault();
    openDial(dial, e);
  });
  return a;
}

function renderTabs() {
  const strip = $("tabs-scroll");
  strip.replaceChildren();
  groups.forEach((g, i) => {
    const btn = el("button", { className: "tab", role: "tab", title: i < 9 ? `${g.name} (${i + 1})` : g.name });
    btn.setAttribute("aria-selected", String(g.id === activeGroupId));
    if (g.isLocked) btn.append(icon("lock"));
    btn.append(el("span", { textContent: g.name }), el("span", { className: "count", textContent: String(g.dialCount ?? "") }));
    btn.addEventListener("click", () => selectGroup(g.id));
    strip.append(btn);
  });
  $("tabs").hidden = !groups.length;
  syncTabFades();
  revealActiveTab();
}

/** Soft fade on whichever edge of the group strip has more tabs hidden past it. */
function syncTabFades() {
  const s = $("tabs-scroll");
  s.classList.toggle("fade-l", s.scrollLeft > 1);
  s.classList.toggle("fade-r", s.scrollLeft + s.clientWidth < s.scrollWidth - 1);
}

/** Keep the active group in view without a glide: only when it is within 32px of an edge or past it, and then by the least that works. */
function revealActiveTab() {
  const s = $("tabs-scroll");
  const t = s.querySelector('[aria-selected="true"]');
  if (!t || s.scrollWidth <= s.clientWidth) return;
  const sr = s.getBoundingClientRect();
  const tr = t.getBoundingClientRect();
  // Out of view altogether (on load, after Zen): centre it. Partly or nearly under a fade edge: nudge it just clear.
  const gone = tr.right <= sr.left || tr.left >= sr.right;
  const delta = gone ? tr.left + tr.width / 2 - (sr.left + sr.width / 2) : tr.left < sr.left + 32 ? tr.left - (sr.left + 32) : tr.right > sr.right - 32 ? tr.right - (sr.right - 32) : 0;
  if (!delta) return;
  s.scrollTo({ left: s.scrollLeft + delta, behavior: "auto" });
  syncTabFades();
}

$("tabs-scroll").addEventListener("scroll", syncTabFades, { passive: true });
// The strip has no width while Zen mode (or not being connected) hides it, and it changes with the window. Keep the fade
// edges right, and when it shows again after being hidden, put the active group back in view.
let tabsShownWidth = 0;
new ResizeObserver(([entry]) => {
  const w = entry.contentRect.width;
  syncTabFades();
  if (w && !tabsShownWidth) revealActiveTab();
  tabsShownWidth = w;
}).observe($("tabs-scroll"));
// A vertical wheel over the strip scrolls it sideways while it can still move that way; at either end the page scrolls as usual.
$("tabs-scroll").addEventListener(
  "wheel",
  (e) => {
    const s = e.currentTarget;
    if (e.ctrlKey) return; // Ctrl+wheel is the browser's zoom: leave it alone
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    if (e.deltaY > 0 ? s.scrollLeft >= s.scrollWidth - s.clientWidth - 1 : s.scrollLeft <= 0) return;
    e.preventDefault();
    s.scrollLeft += e.deltaY;
  },
  { passive: false },
);

function renderDials(dials) {
  const grid = $("grid");
  if (!dials.length) {
    grid.replaceChildren(
      el(
        "div",
        { className: "empty-group" },
        el("b", { textContent: "Nothing here yet" }),
        document.createTextNode("Click the Cove button in your toolbar on any page, or press Alt+Shift+S to save it."),
      ),
    );
    return;
  }
  grid.replaceChildren(...dials.map(dialTile));
}

function renderSkeleton() {
  const cols = Number(getComputedStyle($("grid")).getPropertyValue("--cols")) || 6;
  $("grid").replaceChildren(...Array.from({ length: cols * 2 }, () => el("div", { className: "dial skeleton" }, el("div", { className: "thumb" }))));
}

function renderLocked(group) {
  const box = el("div", { className: "locked glass" }, icon("lock"));
  box.append(
    el("h2", { textContent: `${group.name} is locked` }),
    el("p", { className: "hint", textContent: "Unlock it in Cove with its password. Locked groups never show on a shared screen." }),
  );
  const open = el("a", { className: "btn", href: toCove("/home"), textContent: "Open Cove" });
  box.append(open);
  $("grid").replaceChildren(box);
}

// ------------------------------------------------------------ data

async function selectGroup(id) {
  activeGroupId = id;
  remember("activeGroupId", id);
  renderTabs();
  const group = groups.find((g) => g.id === id);
  if (group?.isLocked) {
    renderLocked(group);
    return;
  }
  const key = `dials:${id}`;
  const cachedDials = await cached(key);
  if (cachedDials) renderDials(cachedDials);
  else renderSkeleton();
  try {
    const page = await request(cfg, `/dials?groupId=${id}&sort=manual&limit=500`);
    if (activeGroupId !== id) return;
    remember(key, page.items);
    renderDials(page.items);
  } catch (err) {
    if (!cachedDials) $("grid").replaceChildren();
    handleError(err);
  }
}

let lastErrorCode = null;
function handleError(err) {
  if (err.code === lastErrorCode) return;
  lastErrorCode = err.code;
  const reconnect = { label: "Reconnect", run: () => chrome.runtime.openOptionsPage() };
  if (err.code === "unauthorized") toast("Your Cove token no longer works.", reconnect);
  else if (err.code === "inactive") toast("Your Cove account isn't activated yet.", { label: "Open Cove", run: () => (window.location.href = toCove("/home")) });
  else if (err.code === "offline") toast("Offline · showing your last saved copy", { label: "Retry", run: () => { lastErrorCode = null; loadAll(); } });
  else toast(err.message || "Something went wrong.");
}

async function loadAll() {
  const [cachedGroups, cachedSettings, savedActive, cachedMe] = await Promise.all([cached("groups"), cached("settings"), cached("activeGroupId"), cached("me")]);
  applySettings(cachedSettings);
  if (cachedMe) {
    me = cachedMe;
    renderClock();
  }
  if (cachedGroups) groups = cachedGroups;
  activeGroupId = savedActive ?? null;
  await refreshOpenTabs();
  if (groups.length) {
    if (!groups.some((g) => g.id === activeGroupId)) activeGroupId = groups[0].id;
    selectGroup(activeGroupId);
  } else {
    renderSkeleton();
  }

  request(cfg, "/settings")
    .then((s) => {
      remember("settings", s);
      applySettings(s);
    })
    .catch(() => {});
  request(cfg, "/me")
    .then((m) => {
      me = m;
      remember("me", m);
      renderClock();
    })
    .catch(() => {});
  loadInbox();

  try {
    const fresh = await request(cfg, "/groups");
    const sig = (list) => JSON.stringify(list.map((g) => [g.id, g.name, g.isLocked]));
    const changed = sig(fresh) !== sig(groups);
    groups = fresh;
    remember("groups", fresh);
    if (!groups.some((g) => g.id === activeGroupId)) activeGroupId = groups[0]?.id ?? null;
    renderTabs();
    if (changed && activeGroupId != null) selectGroup(activeGroupId);
    if (!groups.length) {
      $("grid").replaceChildren(
        el("div", { className: "empty-group" }, el("b", { textContent: "No groups yet" }), el("a", { href: toCove("/home"), textContent: "Create your first group in Cove →" })),
      );
    }
  } catch (err) {
    handleError(err);
  }
}

// ------------------------------------------------------------ widgets

const mounted = new Map();
let widgetSig = "";

async function mountWidgets() {
  const sig = JSON.stringify([prefs.widgets, prefs.weather]);
  if (sig === widgetSig) return;
  widgetSig = sig;
  const box = $("widgets");
  const ctx = {
    cfg,
    prefs,
    appUrl: toCove,
    absolute: (p) => absolute(cfg.server, p),
    openDial,
    thumbImg,
    getInboxTotal: () => inboxTotal,
    onInboxTotal: (cb) => inboxListeners.add(cb),
  };
  const enabled = WIDGETS.filter((w) => prefs.widgets?.[w]);
  for (const [name, node] of mounted) if (!enabled.includes(name)) { node.remove(); mounted.delete(name); }
  const nodes = await Promise.all(
    enabled.map(async (name) => {
      // Weather re-mounts when its city changes; the rest stay as they are.
      if (mounted.has(name) && name !== "weather") return mounted.get(name);
      try {
        const mod = await import(`./widgets/${name}.js`);
        const node = mod.mount(ctx);
        mounted.set(name, node);
        return node;
      } catch (err) {
        console.warn(`Cove widget ${name} failed`, err);
        return null;
      }
    }),
  );
  box.replaceChildren(...nodes.filter(Boolean));
}

// ------------------------------------------------------------ search

let searchTimer;
let searchSeq = 0;

// Instant results from the links already cached on this device (every group's tiles), so the first
// letters show something before the server answers. The server's answer replaces it.
let localPool = null;
async function loadLocalPool() {
  const all = await chrome.storage.local.get(null);
  const seen = new Map();
  for (const [key, list] of Object.entries(all)) {
    if (key.startsWith("dials:") && Array.isArray(list)) for (const d of list) seen.set(d.id, d);
  }
  for (const d of all["w:inbox"]?.data?.items || []) seen.set(d.id, d);
  localPool = [...seen.values()];
}
const fold = (s) => (s || "").toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");
const wordsOf = (s) => fold(s).split(/[^\p{L}\p{N}+#]+/u).filter(Boolean);

function localScore(tokens, d) {
  const fields = [
    [3, d.title], [2.2, d.domain], [2, (d.tags || []).join(" ")], [1.6, d.groupName], [1.8, d.notes], [1, d.description],
  ].map(([w, t]) => ({ w, words: wordsOf(t), text: fold(t) }));
  let total = 0;
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    let best = 0;
    for (const f of fields) {
      let s = 0;
      if (f.words.includes(tok)) s = 1;
      else if (f.words.some((x) => x.startsWith(tok)) && (tok.length >= 2 || i === tokens.length - 1)) s = tok.length >= 2 ? 0.85 : 0.75;
      else if (tok.length >= 2 && tok.length <= 4 && f.words.map((x) => x[0]).join("").startsWith(tok)) s = 0.65;
      else if (tok.length >= 3 && f.text.includes(tok)) s = 0.6;
      best = Math.max(best, s * f.w);
    }
    if (!best) {
      if (tok.length === 1 && i < tokens.length - 1) continue;
      return 0;
    }
    total += best;
  }
  return total + Math.log1p(d.visitCount || 0) * 0.35;
}

function localSearch(q) {
  if (!localPool || /["|]|(^|\s)-\S|:|\bOR\b/.test(q)) return null;
  const tokens = wordsOf(q);
  if (!tokens.length) return null;
  return localPool
    .map((d) => ({ d, s: localScore(tokens, d) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, 12)
    .map((x) => ({ dial: x.d }));
}

function resultsFoot() {
  return el(
    "div",
    { className: "results-foot" },
    el("span", {}, el("kbd", { className: "kbd", textContent: "↑↓" }), " move  ", el("kbd", { className: "kbd", textContent: "↵" }), " open  ", el("kbd", { className: "kbd", textContent: "Ctrl ↵" }), " background"),
    el("a", { href: toCove("/library") }, el("span", { textContent: "Browse the library in Cove" }), icon("arrow")),
  );
}

function renderResults(data) {
  const box = $("results");
  box.replaceChildren();
  if (data.filters?.length) {
    box.append(el("div", { className: "chips" }, ...data.filters.map((f) => el("span", { className: "chip", textContent: f.label }))));
  }
  results = data.results.map((r) => r.dial);
  activeResult = 0;
  if (!results.length) {
    box.append(
      el("div", { className: "none" }, el("b", { textContent: `Nothing washed up for “${data.query}”` }), document.createTextNode("Try fewer words, a site like site:github.com, or a time like “saved this week”.")),
      resultsFoot(),
    );
    return;
  }
  results.forEach((dial, i) => {
    const thumb = el("div", { className: "r-thumb" }, thumbImg(dial));
    const row = el(
      "button",
      { className: "result", role: "option", type: "button" },
      thumb,
      el(
        "div",
        { className: "r-text" },
        el("div", { className: "r-title", textContent: dial.title }),
        el("div", { className: "r-sub", textContent: [dial.domain, dial.groupName || (dial.inbox ? "Inbox" : "")].filter(Boolean).join(" · ") }),
      ),
      el("kbd", { className: "kbd r-enter", textContent: "↵" }),
    );
    row.setAttribute("aria-selected", String(i === 0));
    row.addEventListener("click", (e) => openDial(dial, e));
    row.addEventListener("mousemove", () => highlight(i));
    box.append(row);
  });
  box.append(resultsFoot());
}

function highlight(i) {
  activeResult = i;
  const rows = [...$("results").querySelectorAll(".result")];
  rows.forEach((r, idx) => r.setAttribute("aria-selected", String(idx === i)));
  rows[i]?.scrollIntoView({ block: "nearest" });
}

function showResults(on) {
  $("results").hidden = !on;
  $("grid").hidden = on;
  $("tabs").hidden = on || !groups.length;
  $("widgets").hidden = on;
  root.classList.toggle("searching", on);
}

function onSearchInput() {
  const q = $("q").value.trim();
  clearTimeout(searchTimer);
  if (!q) {
    searchSeq++;
    showResults(false);
    return;
  }
  // Instant: what's cached on this device, with no waiting.
  const instant = localSearch(q);
  if (instant?.length) {
    renderResults({ query: q, filters: [], results: instant });
    showResults(true);
  }
  searchTimer = setTimeout(async () => {
    const seq = ++searchSeq;
    try {
      const data = await request(cfg, `/search?q=${encodeURIComponent(q)}&limit=12`);
      if (seq !== searchSeq) return;
      renderResults(data);
      showResults(true);
    } catch (err) {
      // Offline or the server is down: keep the instant results if there are any.
      if (!instant?.length) handleError(err);
    }
  }, 120);
}

$("q").addEventListener("input", onSearchInput);
$("q").addEventListener("focus", () => void loadLocalPool());
$("q").addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") {
    e.preventDefault();
    highlight(Math.min(activeResult + 1, results.length - 1));
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    highlight(Math.max(activeResult - 1, 0));
  } else if (e.key === "Enter" && results[activeResult]) {
    e.preventDefault();
    openDial(results[activeResult], e);
  } else if (e.key === "Escape") {
    if ($("q").value) {
      $("q").value = "";
      onSearchInput();
    } else $("q").blur();
  }
});

// ------------------------------------------------------------ keyboard

document.addEventListener("keydown", (e) => {
  const t = e.target;
  const typing = t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || t?.isContentEditable;
  if (e.key === "Escape") {
    if ($("drawer").classList.contains("open")) setDrawer(false);
    else if (!$("apps-menu").hidden) setMenu(false);
    return;
  }
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "/") {
    e.preventDefault();
    $("q").focus();
  } else if (e.key === ",") {
    e.preventDefault();
    setDrawer(!$("drawer").classList.contains("open"));
  } else if (e.key === "z" || e.key === "Z") {
    setPrefs({ zen: !prefs.zen });
  } else if (/^[1-9]$/.test(e.key) && !prefs.zen) {
    const g = groups[Number(e.key) - 1];
    if (g) selectGroup(g.id);
  }
});

window.addEventListener("scroll", () => $("top").classList.toggle("scrolled", window.scrollY > 8), { passive: true });

// ------------------------------------------------------------ customize drawer

function setDrawer(open) {
  const d = $("drawer");
  d.classList.toggle("open", open);
  d.toggleAttribute("inert", !open);
  d.setAttribute("aria-hidden", String(!open));
  $("scrim").hidden = !open;
  $("customize-btn").setAttribute("aria-expanded", String(open));
  if (open) setTimeout(() => $("drawer-close").focus(), 50);
  else if (d.contains(document.activeElement)) $("customize-btn").focus();
}
$("customize-btn").addEventListener("click", () => setDrawer(true));
$("drawer-close").addEventListener("click", () => setDrawer(false));
$("scrim").addEventListener("click", () => setDrawer(false));
$("more-settings").addEventListener("click", () => chrome.runtime.openOptionsPage());

const getPath = (obj, path) => path.split(".").reduce((o, k) => o?.[k], obj);
const patchFor = (path, value) => path.split(".").reduceRight((acc, k) => ({ [k]: acc }), value);

document.querySelectorAll("[data-pref]").forEach((input) => {
  input.addEventListener("change", () => setPrefs(patchFor(input.dataset.pref, input.checked)));
});

function segment(id, onPick) {
  $(id).querySelectorAll("button").forEach((b) => b.addEventListener("click", () => onPick(b.dataset.v)));
}
function setSeg(id, value) {
  $(id).querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === value)));
}
segment("clock-fmt", (v) => setPrefs({ clock24: v === "24" }));
segment("bg-kind", async (v) => {
  if (v === "image" && !(await getBgImage())) {
    setPrefs({ background: { kind: "image" } });
    $("bg-file").click();
    return;
  }
  setPrefs({ background: { kind: v } });
});
$("bg-color").addEventListener("input", (e) => {
  prefs.background.color = e.target.value;
  applyBackground(prefs);
});
$("bg-color").addEventListener("change", (e) => setPrefs({ background: { color: e.target.value } }));
for (const [id, key] of [["bg-dim", "dim"], ["bg-blur", "blur"]]) {
  $(id).addEventListener("input", (e) => {
    prefs.background[key] = Number(e.target.value);
    applyBackground(prefs);
  });
  $(id).addEventListener("change", (e) => setPrefs({ background: { [key]: Number(e.target.value) } }));
}
$("bg-pick").addEventListener("click", () => $("bg-file").click());
$("bg-file").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    await storeBgImage(file);
    await setPrefs({ background: { kind: "image" } });
    toast("Background updated");
  } catch {
    toast("That picture couldn't be used. Try a JPEG or PNG.");
  }
  e.target.value = "";
});

// Server-backed tile options (shared with the Cove web app).
let settingsTimer;
function patchServerSettings(patch) {
  settings = { ...(settings || {}), ...patch };
  applySettings(settings);
  remember("settings", settings);
  clearTimeout(settingsTimer);
  settingsTimer = setTimeout(() => {
    request(cfg, "/settings", { method: "PATCH", body: JSON.stringify(patch) }).catch((err) => handleError(err));
  }, 350);
}
$("cols").addEventListener("input", (e) => {
  $("cols-out").value = e.target.value;
  patchServerSettings({ columns: Number(e.target.value) });
});
$("titles").addEventListener("change", (e) => patchServerSettings({ showTitles: e.target.checked }));
$("dial-style").replaceChildren(...DIAL_STYLES.map(([id, label]) => {
  const b = el("button", { type: "button", textContent: label });
  b.dataset.v = id;
  return b;
}));
segment("dial-style", (v) => {
  if (v === dialStyle()) return;
  patchServerSettings({ dialStyle: v });
  if (activeGroupId != null) selectGroup(activeGroupId);
});
$("switch-open").addEventListener("change", async (e) => {
  await chrome.storage.local.set({ switchToOpenTab: e.target.checked });
  cfg.switchToOpenTab = e.target.checked;
  if (activeGroupId != null) selectGroup(activeGroupId);
});

function syncDrawerServer() {
  const cols = Math.min(Math.max(Number(settings?.columns) || 6, 2), 10);
  $("cols").value = String(cols);
  $("cols-out").value = String(cols);
  $("titles").checked = settings?.showTitles !== false;
  setSeg("dial-style", dialStyle());
}

function syncDrawer() {
  document.querySelectorAll("[data-pref]").forEach((input) => { input.checked = Boolean(getPath(prefs, input.dataset.pref)); });
  setSeg("clock-fmt", prefs.clock24 ? "24" : "12");
  setSeg("bg-kind", prefs.background.kind);
  renderWallpapers();
  renderCalmScenes();
  setSeg("bg-samples", prefs.background.kind === "sample" ? prefs.background.sample || WALLPAPERS[0].id : "");
  setSeg("calm-scenes", prefs.background.kind === "calm" ? getScene(prefs.background.scene).id : "");
  $("bg-color").value = prefs.background.color || "#12303a";
  $("bg-dim").value = String(prefs.background.dim ?? 0.3);
  $("bg-blur").value = String(prefs.background.blur ?? 0);
  document.querySelectorAll("[data-show-if]").forEach((n) => { n.hidden = !prefs[n.dataset.showIf]; });
  document.querySelectorAll("[data-show-if-bg]").forEach((n) => { n.hidden = !n.dataset.showIfBg.split(" ").includes(prefs.background.kind); });
  if (cfg) $("switch-open").checked = cfg.switchToOpenTab;
}

// ------------------------------------------------------------ prefs → page

function applyPrefs(next, why) {
  prefs = next;
  root.classList.toggle("zen", Boolean(prefs.zen));
  $("quick").hidden = !prefs.showQuickLinks;
  applyBackground(prefs);
  startClock();
  renderNudge();
  syncDrawer();
  if (why !== "image" && cfg && isConfigured(cfg)) mountWidgets();
}

// ------------------------------------------------------------ boot

$("connect-btn").addEventListener("click", () => chrome.runtime.openOptionsPage());

(async () => {
  [cfg, prefs] = await Promise.all([getConfig(), getPrefs()]);
  applyPrefs(prefs, "boot");
  onPrefsChange((p, why) => applyPrefs(p, why));
  if (!isConfigured(cfg)) {
    root.classList.add("not-connected");
    $("connect").hidden = false;
    $("quick").hidden = true;
    return;
  }
  buildMenus();
  mountWidgets();
  void loadLocalPool();
  await loadAll();
})();
