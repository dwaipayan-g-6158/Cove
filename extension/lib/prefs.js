// New-tab preferences, kept on this device only (chrome.storage.local).
// The background picture lives under its own key so ordinary preference writes stay small.

export const PREFS_KEY = "ntPrefs";
export const BG_IMAGE_KEY = "ntBgImage";
export const SCRATCH_KEY = "ntScratch";
/** Keys that survive "Disconnect" (they aren't tied to a Cove account). */
export const DEVICE_KEYS = [PREFS_KEY, BG_IMAGE_KEY, SCRATCH_KEY];

export const DEFAULT_PREFS = {
  showClock: true,
  showGreeting: true,
  clock24: true,
  showSeconds: false,
  showInboxNudge: true,
  showQuickLinks: true,
  zen: false,
  widgets: { recent: true, rediscover: true, week: true, weather: false, scratch: false },
  background: { kind: "cove", color: "#12303a", dim: 0.3, blur: 0 },
  weather: { city: "", label: "", lat: null, lon: null, unit: "auto" },
};

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);

export function mergePrefs(base, patch) {
  const out = { ...base };
  for (const [k, v] of Object.entries(patch || {})) {
    out[k] = isObj(v) && isObj(base?.[k]) ? mergePrefs(base[k], v) : v;
  }
  return out;
}

export async function getPrefs() {
  const stored = (await chrome.storage.local.get(PREFS_KEY))[PREFS_KEY];
  return mergePrefs(DEFAULT_PREFS, stored);
}

export async function setPrefs(patch) {
  const next = mergePrefs(await getPrefs(), patch);
  await chrome.storage.local.set({ [PREFS_KEY]: next });
  return next;
}

/** Calls back with fresh prefs whenever any open page changes them. */
export function onPrefsChange(cb) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes[PREFS_KEY]) cb(mergePrefs(DEFAULT_PREFS, changes[PREFS_KEY].newValue), "prefs");
    else if (changes[BG_IMAGE_KEY]) getPrefs().then((p) => cb(p, "image"));
  });
}

export async function getBgImage() {
  return (await chrome.storage.local.get(BG_IMAGE_KEY))[BG_IMAGE_KEY] || null;
}

/** Shrinks a picked picture to at most 2560px (JPEG) so it fits comfortably in local storage. */
export async function storeBgImage(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2560 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
  await chrome.storage.local.set({ [BG_IMAGE_KEY]: dataUrl });
  return dataUrl;
}
