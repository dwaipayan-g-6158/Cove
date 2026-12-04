import { getConfig, isConfigured, isSavable, request } from "./lib/api.js";
import { applyTheme, iconUri } from "./lib/cove-ui.js";

const $ = (id) => document.getElementById(id);

// Same theme as the new tab page (settings are cached there).
chrome.storage.local.get("settings").then(({ settings }) => {
  applyTheme(settings);
  document.querySelectorAll("img.mark").forEach((m) => { m.src = iconUri(settings); });
});

async function init() {
  const cfg = await getConfig();
  if (!isConfigured(cfg)) {
    $("connect").hidden = false;
    $("connect-btn").addEventListener("click", () => chrome.runtime.openOptionsPage());
    return;
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  $("title").value = tab?.title || "";
  $("url").value = isSavable(tab?.url) ? tab.url : "";
  $("form").hidden = false;
  (isSavable(tab?.url) ? $("title") : $("url")).focus();

  // Links go to the Inbox by default so the speed dial stays tidy; pick a group to file it now.
  const { lastGroupId } = await chrome.storage.local.get("lastGroupId");
  const select = $("group");
  select.append(new Option("Inbox (sort later)", "inbox", false, !lastGroupId));
  request(cfg, "/groups")
    .then((groups) => {
      for (const g of groups.filter((x) => !x.isLocked)) {
        select.append(new Option(g.name, String(g.id), false, g.id === lastGroupId));
      }
    })
    .catch(() => {});

  $("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("error").textContent = "";
    const url = $("url").value.trim();
    if (!url) {
      $("error").textContent = "Add a URL to save.";
      return;
    }
    const toInbox = $("group").value === "inbox";
    const groupId = !toInbox && $("group").value ? Number($("group").value) : undefined;
    const body = { url };
    if ($("title").value.trim()) body.title = $("title").value.trim();
    if ($("note").value.trim()) body.notes = $("note").value.trim();
    if (toInbox) body.inbox = true;
    if (groupId) body.groupId = groupId;
    $("save").disabled = true;
    $("save").textContent = "Saving…";
    try {
      const dial = await request(cfg, "/dials", { method: "POST", body: JSON.stringify(body) });
      chrome.storage.local.set({ lastGroupId: groupId ?? null });
      $("form").hidden = true;
      $("done").hidden = false;
      $("done-text").textContent = dial.inbox ? `${dial.title} is in your Inbox.` : dial.groupName ? `${dial.title} is in ${dial.groupName}.` : dial.title;
      $("open-library").textContent = dial.inbox ? "Open Inbox" : "Open library";
      $("open-library").href = `${cfg.server}/${dial.inbox ? "inbox" : "library"}`;
      setTimeout(() => window.close(), 2200);
    } catch (err) {
      $("error").textContent = err.message || "Couldn't save that.";
      $("save").disabled = false;
      $("save").textContent = "Save";
    }
  });
}

init();
