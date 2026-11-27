// Cove service worker: context menu + shortcut saving, and Focus Mode rules.
import { CoveError, api, getConfig, isConfigured, isSavable, saveUrl } from "./lib/api.js";

const FOCUS_ALARM = "cove-focus-sync";
const FOCUS_RULE_ID = 1;
const OK_COLOR = "#1D7A80";
const ERR_COLOR = "#C9404F";

// ------------------------------------------------------------ setup

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: "save-page", title: "Save page to Cove", contexts: ["page"] });
    chrome.contextMenus.create({ id: "save-link", title: "Save link to Cove", contexts: ["link"] });
  });
  await ensureAlarm();
  if (reason === "install") chrome.runtime.openOptionsPage();
  await syncFocus();
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureAlarm();
  await syncFocus();
});

async function ensureAlarm() {
  const existing = await chrome.alarms.get(FOCUS_ALARM);
  if (!existing) await chrome.alarms.create(FOCUS_ALARM, { periodInMinutes: 1 });
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === FOCUS_ALARM) syncFocus();
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "sync-focus") {
    syncFocus().then(() => sendResponse({ ok: true }));
    return true;
  }
  return false;
});

// ------------------------------------------------------------ saving

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "save-link" && info.linkUrl) save(info.linkUrl, undefined, tab);
  else if (info.menuItemId === "save-page" && tab?.url) save(tab.url, tab.title, tab);
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== "save-page") return;
  const target = tab ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  if (target?.url) save(target.url, target.title, target);
});

async function flash(tabId, text, color) {
  if (tabId === undefined) return;
  try {
    await chrome.action.setBadgeBackgroundColor({ color, tabId });
    await chrome.action.setBadgeText({ text, tabId });
    setTimeout(() => chrome.action.setBadgeText({ text: "", tabId }).catch(() => {}), 2500);
  } catch {
    // Tab closed meanwhile.
  }
}

async function save(url, title, tab) {
  const tabId = tab?.id;
  if (!isSavable(url)) {
    flash(tabId, "!", ERR_COLOR);
    return;
  }
  try {
    await saveUrl(url, title);
    flash(tabId, "✓", OK_COLOR);
  } catch (err) {
    flash(tabId, "!", ERR_COLOR);
    if (err instanceof CoveError && (err.code === "not_configured" || err.code === "unauthorized")) {
      chrome.runtime.openOptionsPage();
    }
  }
}

// ------------------------------------------------------------ Focus Mode

const DOMAIN_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

function cleanDomains(domains) {
  const out = new Set();
  for (const d of domains || []) {
    const host = String(d).trim().toLowerCase().replace(/^\*\./, "").replace(/^www\./, "");
    if (DOMAIN_RE.test(host)) out.add(host);
  }
  return [...out];
}

async function applyRules(domains) {
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const addRules = domains.length
    ? [
        {
          id: FOCUS_RULE_ID,
          priority: 1,
          action: { type: "block" },
          // requestDomains also covers subdomains (m.youtube.com, old.reddit.com, …).
          condition: { requestDomains: domains, resourceTypes: ["main_frame", "sub_frame"] },
        },
      ]
    : [];
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: existing.map((r) => r.id), addRules });
}

async function syncFocus() {
  const cfg = await getConfig();
  let focus = { active: false, domains: [], reason: "", syncedAt: Date.now() };
  if (isConfigured(cfg)) {
    try {
      const list = await api("/focus/blocklist");
      focus = { active: list.active, domains: list.active ? cleanDomains(list.domains) : [], reason: list.reason, syncedAt: Date.now() };
    } catch (err) {
      // A short outage shouldn't switch Focus Mode off; a revoked token should.
      if (!(err instanceof CoveError) || (err.code !== "unauthorized" && err.code !== "inactive")) return;
    }
  }
  try {
    await applyRules(focus.domains);
  } catch (err) {
    console.warn("Cove: could not apply Focus Mode rules", err);
    return;
  }
  await chrome.storage.local.set({ focus });
}

// Show a calm Cove page instead of the browser's "blocked" error.
chrome.webNavigation.onErrorOccurred.addListener(async (details) => {
  if (details.frameId !== 0 || details.error !== "net::ERR_BLOCKED_BY_CLIENT") return;
  let host;
  try {
    host = new URL(details.url).hostname.replace(/^www\./, "");
  } catch {
    return;
  }
  const { focus } = await chrome.storage.local.get("focus");
  const hit = focus?.domains?.find((d) => host === d || host.endsWith(`.${d}`));
  if (!hit) return;
  const page = chrome.runtime.getURL(`blocked.html?site=${encodeURIComponent(hit)}`);
  chrome.tabs.update(details.tabId, { url: page }).catch(() => {});
});
