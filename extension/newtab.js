import { absolute, getConfig, isConfigured, request, sameUrlKey } from "./lib/api.js";
import { applyTheme, iconUri, isDarkFor, minimalThumbUri } from "./lib/cove-ui.js";

const $ = (id) => document.getElementById(id);
const ACCENTS = { lagoon: "#1D7A80", apricot: "#E07A4A", kelp: "#36775A", tide: "#3566A8", urchin: "#7D4F94", coral: "#C9404F" };
let settings = null;
const LOCK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';

let cfg;
let groups = [];
let activeGroupId = null;
let openKeys = new Set();
let results = [];
let activeResult = 0;

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  for (const c of children) if (c != null) node.append(c);
  return node;
};

// ------------------------------------------------------------ cache (instant paint)

async function cached(key) {
  return (await chrome.storage.local.get(key))[key];
}
function remember(key, value) {
  chrome.storage.local.set({ [key]: value });
}

// ------------------------------------------------------------ theme

function applySettings(s) {
  if (!s) return;
  settings = s;
  applyTheme(s);
  const accent = s.accent === "theme" ? null : ACCENTS[s.accent] || (/^#[0-9a-f]{6}$/i.test(s.accent || "") ? s.accent : null);
  if (accent) document.documentElement.style.setProperty("--primary", accent);
  const icon = iconUri(s);
  document.querySelectorAll("img.mark").forEach((m) => { m.src = icon; });
  $("grid").style.setProperty("--cols", String(Math.min(Math.max(Number(s.columns) || 6, 2), 10)));
  $("grid").classList.toggle("no-titles", s.showTitles === false);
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
  const userPicked = dial.thumbnailSource === "upload" || dial.thumbnailSource === "custom";
  if (!shot || !(userPicked || style === "picture")) return minimal;
  const img = el("img", { src: shot, alt: "", className, loading: "lazy" });
  img.addEventListener("error", () => img.replaceWith(minimal));
  return img;
}

function dialTile(dial) {
  const thumb = el("div", { className: "thumb" });
  thumb.append(thumbImg(dial));
  if (cfg.switchToOpenTab && openKeys.has(sameUrlKey(dial.url))) {
    thumb.append(el("span", { className: "open-badge", textContent: "open" }));
  }
  const a = el(
    "a",
    { className: "dial", href: dial.url, title: `${dial.title}\n${dial.url}` },
    thumb,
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
  const nav = $("tabs");
  nav.replaceChildren();
  for (const g of groups) {
    const btn = el("button", { className: "tab", role: "tab" });
    btn.setAttribute("aria-selected", String(g.id === activeGroupId));
    if (g.isLocked) btn.insertAdjacentHTML("beforeend", LOCK_SVG);
    btn.append(el("span", { textContent: g.name }), el("span", { className: "count", textContent: String(g.dialCount) }));
    btn.addEventListener("click", () => selectGroup(g.id));
    nav.append(btn);
  }
}

function renderDials(dials) {
  const grid = $("grid");
  grid.replaceChildren(...dials.map(dialTile));
  if (!dials.length) grid.replaceChildren(el("p", { className: "hint", textContent: "Nothing saved in this group yet. Right-click any page → Save page to Cove." }));
}

function renderSkeleton() {
  $("grid").replaceChildren(
    ...Array.from({ length: 12 }, () => el("div", { className: "dial skeleton" }, el("div", { className: "thumb" }))),
  );
}

function renderLocked(group) {
  const box = el("div", { className: "locked glass" });
  box.innerHTML = LOCK_SVG;
  box.append(
    el("h2", { textContent: `${group.name} is locked` }),
    el("p", { className: "hint", textContent: "Unlock it in Cove with its password. Locked groups never show on a shared screen." }),
  );
  const open = el("button", { className: "btn", textContent: "Open Cove" });
  open.addEventListener("click", () => (window.location.href = `${cfg.server}/home`));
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
    setStatus("");
  } catch (err) {
    if (!cachedDials) $("grid").replaceChildren();
    handleError(err);
  }
}

function setStatus(text) {
  $("status").textContent = text;
}

function handleError(err) {
  if (err.code === "unauthorized") setStatus("Your Cove token no longer works. Open the extension settings to reconnect.");
  else if (err.code === "inactive") setStatus("Your Cove account isn't activated yet. Redeem your invite in Cove first.");
  else if (err.code === "offline") setStatus("Offline: showing your last saved copy.");
  else setStatus(err.message || "Something went wrong.");
}

async function loadAll() {
  const [cachedGroups, cachedSettings, savedActive] = await Promise.all([cached("groups"), cached("settings"), cached("activeGroupId")]);
  applySettings(cachedSettings);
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

  try {
    const fresh = await request(cfg, "/groups");
    const changed = JSON.stringify(fresh.map((g) => [g.id, g.name, g.isLocked])) !== JSON.stringify(groups.map((g) => [g.id, g.name, g.isLocked]));
    groups = fresh;
    remember("groups", fresh);
    if (!groups.some((g) => g.id === activeGroupId)) activeGroupId = groups[0]?.id ?? null;
    renderTabs();
    if (changed && activeGroupId != null) selectGroup(activeGroupId);
    if (!groups.length) $("grid").replaceChildren(el("p", { className: "hint", textContent: "No groups yet. Create one in Cove." }));
  } catch (err) {
    handleError(err);
  }
}

// ------------------------------------------------------------ search

let searchTimer;
let searchSeq = 0;

function renderResults(data) {
  const box = $("results");
  box.replaceChildren();
  if (data.filters?.length) {
    box.append(el("div", { className: "chips" }, ...data.filters.map((f) => el("span", { className: "chip", textContent: f.label }))));
  }
  results = data.results.map((r) => r.dial);
  activeResult = 0;
  if (!results.length) {
    box.append(el("div", { className: "none", textContent: `Nothing washed up for “${data.query}”.` }));
    return;
  }
  results.forEach((dial, i) => {
    const thumb = el("div", { className: "r-thumb" }, thumbImg(dial));
    const row = el(
      "button",
      { className: "result", role: "option" },
      thumb,
      el(
        "div",
        { className: "r-text" },
        el("div", { className: "r-title", textContent: dial.title }),
        el("div", { className: "r-sub", textContent: [dial.domain, dial.groupName].filter(Boolean).join(" · ") }),
      ),
    );
    row.setAttribute("aria-selected", String(i === 0));
    row.addEventListener("click", (e) => openDial(dial, e));
    row.addEventListener("mousemove", () => highlight(i));
    box.append(row);
  });
}

function highlight(i) {
  activeResult = i;
  [...$("results").querySelectorAll(".result")].forEach((r, idx) => r.setAttribute("aria-selected", String(idx === i)));
}

function onSearchInput() {
  const q = $("q").value.trim();
  clearTimeout(searchTimer);
  if (!q) {
    $("results").hidden = true;
    $("grid").hidden = false;
    $("tabs").hidden = false;
    return;
  }
  searchTimer = setTimeout(async () => {
    const seq = ++searchSeq;
    try {
      const data = await request(cfg, `/search?q=${encodeURIComponent(q)}&limit=12`);
      if (seq !== searchSeq) return;
      renderResults(data);
      $("results").hidden = false;
      $("grid").hidden = true;
      $("tabs").hidden = true;
    } catch (err) {
      handleError(err);
    }
  }, 160);
}

$("q").addEventListener("input", onSearchInput);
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
    $("q").value = "";
    onSearchInput();
  }
});
document.addEventListener("keydown", (e) => {
  const typing = e.target instanceof HTMLInputElement;
  if (e.key === "/" && !typing) {
    e.preventDefault();
    $("q").focus();
  }
});

// ------------------------------------------------------------ boot

$("options").addEventListener("click", () => chrome.runtime.openOptionsPage());
$("connect-btn").addEventListener("click", () => chrome.runtime.openOptionsPage());

(async () => {
  cfg = await getConfig();
  if (!isConfigured(cfg)) {
    $("connect").hidden = false;
    $("tabs").hidden = true;
    document.querySelector(".search").hidden = true;
    return;
  }
  $("open-cove").href = `${cfg.server}/home`;
  await loadAll();
})();
