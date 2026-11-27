import { getConfig, isConfigured, isSavable, request } from "./lib/api.js";

const $ = (id) => document.getElementById(id);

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

  const { lastGroupId } = await chrome.storage.local.get("lastGroupId");
  request(cfg, "/groups")
    .then((groups) => {
      const select = $("group");
      for (const g of groups.filter((x) => !x.isLocked)) {
        select.append(new Option(g.name, String(g.id), false, g.id === lastGroupId));
      }
    })
    .catch(() => {
      $("group").append(new Option("Default group", ""));
    });

  $("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("error").textContent = "";
    const url = $("url").value.trim();
    if (!url) {
      $("error").textContent = "Add a URL to save.";
      return;
    }
    const groupId = $("group").value ? Number($("group").value) : undefined;
    const body = { url };
    if ($("title").value.trim()) body.title = $("title").value.trim();
    if (groupId) body.groupId = groupId;
    $("save").disabled = true;
    $("save").textContent = "Saving…";
    try {
      const dial = await request(cfg, "/dials", { method: "POST", body: JSON.stringify(body) });
      if (groupId) chrome.storage.local.set({ lastGroupId: groupId });
      $("form").hidden = true;
      $("done").hidden = false;
      $("done-text").textContent = dial.groupName ? `${dial.title} is in ${dial.groupName}.` : dial.title;
      $("open-library").href = `${cfg.server}/library`;
      setTimeout(() => window.close(), 2200);
    } catch (err) {
      $("error").textContent = err.message || "Couldn't save that.";
      $("save").disabled = false;
      $("save").textContent = "Save";
    }
  });
}

init();
