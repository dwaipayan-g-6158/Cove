import { getConfig, normalizeOrigin, request } from "./lib/api.js";

const $ = (id) => document.getElementById(id);

async function renderFocus() {
  const { focus } = await chrome.storage.local.get("focus");
  const on = Boolean(focus?.active && focus.domains?.length);
  $("focus-pill").textContent = on ? "on" : "off";
  $("focus-pill").classList.toggle("off", !on);
  if (on) {
    $("focus-text").textContent = `${focus.domains.length} site${focus.domains.length === 1 ? "" : "s"} blocked right now. ${focus.reason || ""}`.trim();
  }
}

async function init() {
  const cfg = await getConfig();
  $("server").value = cfg.server;
  $("token").value = cfg.token;
  $("switch").checked = cfg.switchToOpenTab;
  $("disconnect").hidden = !cfg.token;
  if (cfg.server && cfg.token) {
    request(cfg, "/me")
      .then((me) => ($("status").textContent = `Connected as ${me.email}`))
      .catch((err) => ($("error").textContent = err.message));
  }
  renderFocus();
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
    const me = await request({ server, token }, "/me");
    await chrome.storage.local.set({ server, token });
    // Cached dials belong to whoever was connected before.
    await chrome.storage.local.remove(["groups", "settings", "activeGroupId", "lastGroupId"]);
    const all = await chrome.storage.local.get(null);
    await chrome.storage.local.remove(Object.keys(all).filter((k) => k.startsWith("dials:")));
    $("server").value = server;
    $("status").textContent = `Connected as ${me.email}`;
    $("disconnect").hidden = false;
    await chrome.runtime.sendMessage({ type: "sync-focus" });
    renderFocus();
  } catch (err) {
    $("error").textContent =
      err.code === "unauthorized" ? "That token wasn't accepted. Create a new one in Cove." : err.message || "Couldn't connect.";
  } finally {
    $("save").disabled = false;
  }
});

$("disconnect").addEventListener("click", async () => {
  await chrome.storage.local.clear();
  await chrome.runtime.sendMessage({ type: "sync-focus" });
  $("token").value = "";
  $("status").textContent = "Disconnected";
  $("disconnect").hidden = true;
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
