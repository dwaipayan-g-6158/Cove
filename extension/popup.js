import { absolute, findSavedByUrl, getConfig, isConfigured, isSavable, request } from "./lib/api.js";
import { applyTheme, iconUri } from "./lib/cove-ui.js";
import { COVE_LINKS, appUrl, hydrateIcons, icon } from "./lib/links.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  for (const c of children) if (c != null) node.append(c);
  return node;
};

hydrateIcons();

// Same theme as the new tab page (settings are cached there).
chrome.storage.local.get("settings").then(({ settings }) => {
  applyTheme(settings);
  document.querySelectorAll("img.mark").forEach((m) => { m.src = iconUri(settings); });
});

/** Links open in a new tab and close the popup. */
function openLink(href) {
  chrome.tabs.create({ url: href });
  window.close();
}
document.addEventListener("click", (e) => {
  const a = e.target.closest?.("a[href]");
  if (!a || a.getAttribute("href") === "#") return;
  e.preventDefault();
  openLink(a.href);
});

function renderFooter(cfg) {
  const foot = $("foot");
  const ids = ["home", "inbox", "library", "collections", "settings"];
  foot.replaceChildren(
    ...COVE_LINKS.filter((l) => ids.includes(l.id)).map((l) => {
      const a = el("a", { href: appUrl(cfg, l.path), title: `Open ${l.label} in Cove` }, icon(l.icon), el("span", { textContent: l.label }));
      if (l.id === "inbox") a.append(el("span", { className: "badge", id: "inbox-badge", hidden: true }));
      return a;
    }),
  );
  foot.hidden = false;
  chrome.storage.local.get("w:inbox").then((r) => {
    const n = r["w:inbox"]?.data?.total;
    if (n) {
      $("inbox-badge").hidden = false;
      $("inbox-badge").textContent = n > 99 ? "99+" : String(n);
    }
  });
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

async function renderDashboard(cfg) {
  $("dash").hidden = false;
  const r = await chrome.storage.local.get("w:summary");
  const list = r["w:summary"]?.data?.recentlyAdded?.slice(0, 4) || [];
  if (!list.length) return;
  $("dash-recent").replaceChildren(
    ...list.map((d) => {
      const src = absolute(cfg.server, d.faviconUrl);
      const fav = src ? el("img", { src, alt: "" }) : el("span", { className: "ph" });
      fav.addEventListener?.("error", () => fav.replaceWith(el("span", { className: "ph" })));
      return el("li", {}, el("a", { href: d.url, title: d.url }, fav, el("span", { className: "t", textContent: d.title }), el("span", { className: "d", textContent: d.domain || "" })));
    }),
  );
  $("dash-recent-wrap").hidden = false;
}

async function init() {
  const cfg = await getConfig();
  if (!isConfigured(cfg)) {
    $("connect").hidden = false;
    $("connect-btn").addEventListener("click", () => chrome.runtime.openOptionsPage());
    return;
  }
  $("open-cove").href = appUrl(cfg, "/home");
  $("open-cove").hidden = false;
  renderFooter(cfg);

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!isSavable(tab?.url)) {
    renderDashboard(cfg);
    return;
  }

  const url = tab.url;
  $("title").value = tab.title || "";
  $("title").title = tab.title || "";
  $("domain").textContent = hostOf(url) + (new URL(url).pathname.length > 1 ? new URL(url).pathname : "");
  $("domain").title = url;
  const fav = $("fav");
  fav.src = tab.favIconUrl || "icons/32.png";
  fav.addEventListener("error", () => { fav.src = "icons/32.png"; });
  $("form").hidden = false;
  $("save").focus();

  // Already saved? Uses the links cached on this device, so it's instant and offline-safe.
  findSavedByUrl(url).then((dial) => {
    if (!dial) return;
    const where = dial.inbox ? "your Inbox" : dial.groupName || "Cove";
    $("already-text").textContent = `Already in ${where}`;
    $("already-open").href = appUrl(cfg, dial.inbox ? "/inbox" : "/home");
    $("already").hidden = false;
    $("save-label").textContent = "Save again";
  });

  // Links go to the Inbox by default so the speed dial stays tidy; the last group is remembered.
  const { lastGroupId, groups: cachedGroups } = await chrome.storage.local.get(["lastGroupId", "groups"]);
  const select = $("group");
  const fill = (groups) => {
    select.replaceChildren(new Option("Inbox · sort later", "inbox", false, !lastGroupId));
    for (const g of groups.filter((x) => !x.isLocked)) select.append(new Option(g.name, String(g.id), false, String(g.id) === String(lastGroupId)));
  };
  fill(cachedGroups || []);
  request(cfg, "/groups")
    .then((groups) => {
      const keep = select.value;
      fill(groups);
      if ([...select.options].some((o) => o.value === keep)) select.value = keep;
    })
    .catch(() => {});

  $("add-note").addEventListener("click", () => {
    $("add-note").hidden = true;
    $("note").hidden = false;
    $("note").focus();
  });
  $("note").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) $("form").requestSubmit();
  });

  let savedDial = null;
  let closeTimer;
  const scheduleClose = () => {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => window.close(), 2600);
  };
  document.body.addEventListener("mouseenter", () => clearTimeout(closeTimer));
  document.body.addEventListener("mouseleave", () => savedDial && scheduleClose());

  $("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("error").textContent = "";
    const toInbox = select.value === "inbox";
    const groupId = !toInbox && select.value ? String(select.value) : undefined;
    const body = { url };
    const title = $("title").value.trim();
    if (title) body.title = title;
    if ($("note").value.trim()) body.notes = $("note").value.trim();
    if (toInbox) body.inbox = true;
    if (groupId) body.groupId = groupId;
    $("save").disabled = true;
    $("save-label").textContent = "Saving…";
    try {
      savedDial = await request(cfg, "/dials", { method: "POST", body: JSON.stringify(body) });
      chrome.storage.local.set({ lastGroupId: groupId ?? null });
      // Let the new tab show fresh data next time.
      chrome.storage.local.remove(["w:summary", "w:inbox", ...(groupId ? [`dials:${groupId}`] : [])]);
      $("form").hidden = true;
      $("done").hidden = false;
      $("undo").disabled = false;
      $("done-text").textContent = savedDial.inbox ? `“${savedDial.title}” is in your Inbox.` : `“${savedDial.title}” is in ${savedDial.groupName || "Cove"}.`;
      $("done-open").href = appUrl(cfg, savedDial.inbox ? "/inbox" : "/home");
      $("done-open").focus();
      if (!document.body.matches(":hover")) scheduleClose();
    } catch (err) {
      $("error").textContent = err.message || "Couldn't save that.";
      $("save").disabled = false;
      $("save-label").textContent = "Save to Cove";
    }
  });

  $("undo").addEventListener("click", async () => {
    if (!savedDial) return;
    clearTimeout(closeTimer);
    $("undo").disabled = true;
    try {
      await request(cfg, `/dials/${savedDial.id}`, { method: "DELETE" });
      chrome.storage.local.remove(["w:summary", "w:inbox"]);
      savedDial = null;
      $("done").hidden = true;
      $("form").hidden = false;
      $("save").disabled = false;
      $("save-label").textContent = "Save to Cove";
      $("error").textContent = "";
      $("save").focus();
    } catch (err) {
      $("undo").disabled = false;
      $("done-text").textContent = err.message || "Couldn't undo that.";
    }
  });
}

init();
