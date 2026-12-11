import { absolute, getConfig, normalizeOrigin, request } from "./lib/api.js";
import { applyTheme, iconUri } from "./lib/cove-ui.js";
import { COVE_LINKS, appUrl, icon } from "./lib/links.js";
import { DEVICE_KEYS, getPrefs, onPrefsChange, setPrefs } from "./lib/prefs.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  for (const c of children) if (c != null) node.append(c);
  return node;
};

chrome.storage.local.get("settings").then(({ settings }) => {
  if (!settings) return;
  applyTheme(settings);
  document.querySelectorAll("img.mark").forEach((m) => { m.src = iconUri(settings); });
});

function setPill(text, kind) {
  $("conn-pill").textContent = text;
  $("conn-pill").className = `pill${kind ? ` ${kind}` : ""}`;
}

function showForm(show) {
  $("connect-card").hidden = !show;
}

function renderAccount(cfg, me) {
  $("account").hidden = false;
  const name = me?.name || me?.email || "Connected";
  $("who-name").textContent = name;
  $("who-server").textContent = `${me?.email && me?.name ? `${me.email} · ` : ""}${cfg.server}`;
  const av = $("avatar");
  av.replaceChildren();
  if (me?.imageUrl) {
    const img = el("img", { src: absolute(cfg.server, me.imageUrl), alt: "" });
    img.addEventListener("error", () => { av.textContent = name.slice(0, 1).toUpperCase(); });
    av.append(img);
  } else av.textContent = name.slice(0, 1).toUpperCase();
  $("links").replaceChildren(
    ...COVE_LINKS.map((l) => el("a", { href: appUrl(cfg, l.path), target: "_blank", rel: "noreferrer" }, icon(l.icon), el("span", { textContent: l.label }))),
  );
}

async function renderFocus() {
  const { focus } = await chrome.storage.local.get("focus");
  const on = Boolean(focus?.active && focus.domains?.length);
  $("focus-pill").textContent = on ? "on" : "off";
  $("focus-pill").classList.toggle("off", !on);
  $("focus-text").textContent = on
    ? `${focus.domains.length} site${focus.domains.length === 1 ? "" : "s"} blocked right now. ${focus.reason || ""}`.trim()
    : "Set up categories, sites and a schedule in Cove → Settings → Focus mode. This browser checks for changes every minute.";
}

async function renderShortcuts() {
  const cmds = await chrome.commands.getAll();
  const save = cmds.find((c) => c.name === "save-page")?.shortcut;
  const popup = cmds.find((c) => c.name === "_execute_action")?.shortcut;
  $("sc-save").textContent = save || "not set";
  $("sc-popup").textContent = popup || "not set";
}

// ------------------------------------------------------------ new-tab prefs

const getPath = (obj, path) => path.split(".").reduce((o, k) => o?.[k], obj);
const patchFor = (path, value) => path.split(".").reduceRight((acc, k) => ({ [k]: acc }), value);
function syncPrefs(p) {
  document.querySelectorAll("[data-pref]").forEach((input) => { input.checked = Boolean(getPath(p, input.dataset.pref)); });
}
document.querySelectorAll("[data-pref]").forEach((input) => {
  input.addEventListener("change", () => setPrefs(patchFor(input.dataset.pref, input.checked)));
});
onPrefsChange(syncPrefs);

// ------------------------------------------------------------ init

async function init() {
  const cfg = await getConfig();
  $("server").value = cfg.server;
  $("token").value = cfg.token;
  $("switch").checked = cfg.switchToOpenTab;
  syncPrefs(await getPrefs());
  renderFocus();
  renderShortcuts();
  if (cfg.server && cfg.token) {
    showForm(false);
    const { me: cachedMe } = await chrome.storage.local.get("me");
    renderAccount(cfg, cachedMe);
    setPill("checking…", "off");
    request(cfg, "/me")
      .then((me) => {
        chrome.storage.local.set({ me });
        renderAccount(cfg, me);
        setPill("connected");
      })
      .catch((err) => {
        if (err.code === "offline") setPill("offline", "off");
        else {
          setPill(err.code === "unauthorized" ? "token expired" : "problem", "bad");
          $("error").textContent = err.code === "unauthorized" ? "That token no longer works. Create a new one in Cove and paste it below." : err.message;
          showForm(true);
          $("cancel").hidden = false;
        }
      });
  } else {
    showForm(true);
  }
}

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("error").textContent = "";
  $("status").textContent = "";
  let server;
  try {
    server = normalizeOrigin($("server").value);
  } catch (err) {
    $("error").textContent = err.message || "That doesn't look like a web address.";
    return;
  }
  const token = $("token").value.trim();
  if (!server || !token) {
    $("error").textContent = "Add both the address and the token.";
    return;
  }
  $("save").disabled = true;
  try {
    // Host access lets the extension skip CORS preflights, which the Catalyst
    // gateway answers without CORS headers.
    const granted = await chrome.permissions.request({ origins: [`${server}/*`] }).catch(() => false);
    if (!granted) throw new Error(`Allow access to ${server} so the extension can reach your Cove.`);
    const me = await request({ server, token }, "/me");
    await chrome.storage.local.set({ server, token });
    // Cached data belongs to whoever was connected before.
    const all = await chrome.storage.local.get(null);
    await chrome.storage.local.remove([
      "groups", "settings", "activeGroupId", "lastGroupId", "me",
      ...Object.keys(all).filter((k) => k.startsWith("dials:") || k.startsWith("w:")),
    ]);
    await chrome.storage.local.set({ me });
    $("server").value = server;
    const cfg = await getConfig();
    renderAccount(cfg, me);
    setPill("connected");
    showForm(false);
    await chrome.runtime.sendMessage({ type: "sync-focus" });
    renderFocus();
  } catch (err) {
    $("error").textContent =
      err.code === "unauthorized" ? "That token wasn't accepted. Create a new one in Cove." : err.message || "Couldn't connect.";
  } finally {
    $("save").disabled = false;
  }
});

$("reconnect").addEventListener("click", () => {
  showForm(true);
  $("cancel").hidden = false;
  $("token").focus();
  $("token").select();
});
$("cancel").addEventListener("click", () => {
  showForm(false);
  $("error").textContent = "";
});

$("disconnect").addEventListener("click", async () => {
  // Keep this device's new-tab look (background, widgets, scratchpad); drop everything account-related.
  const keep = await chrome.storage.local.get(DEVICE_KEYS);
  await chrome.storage.local.clear();
  await chrome.storage.local.set(keep);
  await chrome.runtime.sendMessage({ type: "sync-focus" });
  $("token").value = "";
  $("account").hidden = true;
  $("cancel").hidden = true;
  showForm(true);
  setPill("not connected", "off");
  $("status").textContent = "Disconnected";
  renderFocus();
});

$("switch").addEventListener("change", () => chrome.storage.local.set({ switchToOpenTab: $("switch").checked }));

$("focus-sync").addEventListener("click", async () => {
  $("focus-sync").disabled = true;
  await chrome.runtime.sendMessage({ type: "sync-focus" });
  await renderFocus();
  $("focus-sync").disabled = false;
});

$("shortcuts").addEventListener("click", () => chrome.tabs.create({ url: "chrome://extensions/shortcuts" }));

init();
