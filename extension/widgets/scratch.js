// Scratchpad: one quick note, saved on this device as you type. Syncs across open new tabs.
import { SCRATCH_KEY } from "../lib/prefs.js";
import { card, el } from "./common.js";

export function mount() {
  const { root, head, body } = card({ id: "scratch", label: "Scratchpad", iconName: "note" });
  const status = el("span", { className: "hint", style: "font-size:11px" });
  head.append(status);
  const area = el("textarea", { className: "scratch", placeholder: "Jot something down…", spellcheck: true });
  area.setAttribute("aria-label", "Scratchpad");
  body.append(area);

  chrome.storage.local.get(SCRATCH_KEY).then((r) => {
    area.value = r[SCRATCH_KEY] || "";
  });
  let timer;
  area.addEventListener("input", () => {
    clearTimeout(timer);
    status.textContent = "";
    timer = setTimeout(async () => {
      await chrome.storage.local.set({ [SCRATCH_KEY]: area.value });
      status.textContent = "Saved";
    }, 400);
  });
  chrome.storage.onChanged.addListener((changes, area_) => {
    if (area_ === "local" && changes[SCRATCH_KEY] && document.activeElement !== area) area.value = changes[SCRATCH_KEY].newValue || "";
  });
  return root;
}
