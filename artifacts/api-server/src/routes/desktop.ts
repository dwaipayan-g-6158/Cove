import { Router, type IRouter } from "express";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { logger } from "../lib/logger";

// Desktop app (tray) installers, offered as downloads in Settings → Spotlight & desktop.
// Drop the files built by GitHub Actions (or `npm run build` in desktop/) into
// DESKTOP_DOWNLOADS_DIR (default: <repo>/.data/downloads). The newest file of each
// kind is offered. DESKTOP_RELEASES_URL (optional) links to a releases page as well.

// Fallback when DESKTOP_RELEASES_URL is unset: latest published GitHub release.
const DEFAULT_RELEASES_URL = "https://github.com/dwaipayan-g-6158/Cove/releases/latest";

type Kind = { ext: string; platform: "windows" | "mac"; label: string };
const KINDS: Kind[] = [
  { ext: ".exe", platform: "windows", label: "Windows installer (.exe)" },
  { ext: ".msi", platform: "windows", label: "Windows installer (.msi)" },
  { ext: ".dmg", platform: "mac", label: "macOS, Apple Silicon and Intel (.dmg)" },
];

function downloadsDir(): string {
  const configured = process.env.DESKTOP_DOWNLOADS_DIR;
  if (configured) return path.resolve(configured);
  return path.resolve(process.cwd(), "..", "..", ".data", "downloads");
}

function kindOf(name: string): Kind | undefined {
  const ext = path.extname(name).toLowerCase();
  return KINDS.find((k) => k.ext === ext);
}

async function installers() {
  const dir = downloadsDir();
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return [];
  }
  const newest = new Map<string, { name: string; size: number; updatedAt: Date; kind: Kind }>();
  for (const name of names) {
    const kind = kindOf(name);
    if (!kind) continue;
    const info = await stat(path.join(dir, name)).catch(() => null);
    if (!info?.isFile()) continue;
    const prev = newest.get(kind.ext);
    if (!prev || info.mtime > prev.updatedAt) newest.set(kind.ext, { name, size: info.size, updatedAt: info.mtime, kind });
  }
  return KINDS.flatMap((k) => {
    const f = newest.get(k.ext);
    return f ? [{ name: f.name, platform: k.platform, label: k.label, size: f.size, updatedAt: f.updatedAt }] : [];
  });
}

// Fallback when no local installer exists (e.g. on Catalyst): assets of the latest GitHub release.
const GITHUB_LATEST_API = process.env.DESKTOP_RELEASES_API?.trim() || "https://api.github.com/repos/dwaipayan-g-6158/Cove/releases/latest";
type RemoteFile = { name: string; platform: "windows" | "mac"; label: string; size: number; updatedAt: string; url: string };
const versionOf = (name: string): number[] => (name.match(/(\d+)\.(\d+)\.(\d+)/)?.slice(1) ?? []).map(Number);
function compareVersions(a: number[], b: number[]): number {
  for (let i = 0; i < 3; i++) {
    const d = (a[i] ?? -1) - (b[i] ?? -1);
    if (d) return d;
  }
  return 0;
}
let remoteCache: { at: number; files: RemoteFile[] } | null = null;

async function releaseInstallers(): Promise<RemoteFile[]> {
  if (remoteCache && Date.now() - remoteCache.at < 10 * 60_000) return remoteCache.files;
  try {
    const r = await fetch(GITHUB_LATEST_API, { headers: { Accept: "application/vnd.github+json", "User-Agent": "cove-server" }, signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(String(r.status));
    const rel = (await r.json()) as { assets?: { name: string; size: number; updated_at: string; browser_download_url: string }[] };
    const files = KINDS.flatMap((k) => {
      // A release can hold stale assets from older builds (upload time isn't reliable);
      // offer the highest version in the file name, then the most recent upload.
      const a = (rel.assets ?? [])
        .filter((x) => path.extname(x.name).toLowerCase() === k.ext)
        .sort((x, y) => compareVersions(versionOf(y.name), versionOf(x.name)) || Date.parse(y.updated_at) - Date.parse(x.updated_at))[0];
      return a ? [{ name: a.name, platform: k.platform, label: k.label, size: a.size, updatedAt: a.updated_at, url: a.browser_download_url }] : [];
    });
    remoteCache = { at: Date.now(), files };
    return files;
  } catch (err) {
    logger.warn({ err: String(err) }, "desktop: GitHub release lookup failed");
    if (remoteCache?.files.length) return remoteCache.files;
    // The API is rate-limited per IP (shared on Catalyst, so it often answers 403).
    // The public releases page isn't: follow its redirect to the tag and build the
    // asset URLs from the version, using the file names the desktop workflow produces.
    const files = await releaseInstallersFromTag().catch((e) => {
      logger.warn({ err: String(e) }, "desktop: GitHub release tag lookup failed");
      return [] as RemoteFile[];
    });
    if (files.length) remoteCache = { at: Date.now(), files };
    return files;
  }
}

async function releaseInstallersFromTag(): Promise<RemoteFile[]> {
  const latest = process.env.DESKTOP_RELEASES_URL?.trim() || DEFAULT_RELEASES_URL;
  const r = await fetch(latest, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(5000) });
  const tagUrl = r.headers.get("location") ?? "";
  const m = tagUrl.match(/\/releases\/tag\/([^/?#]+)$/);
  const version = m ? decodeURIComponent(m[1]).match(/(\d+\.\d+\.\d+)/)?.[1] : undefined;
  if (!m || !version) throw new Error(`no release tag (${r.status})`);
  const base = tagUrl.replace("/releases/tag/", "/releases/download/");
  const names: Record<string, string> = {
    ".exe": `Cove_${version}_x64-setup.exe`,
    ".msi": `Cove_${version}_x64_en-US.msi`,
    ".dmg": `Cove_${version}_universal.dmg`,
  };
  return KINDS.map((k) => ({ name: names[k.ext], platform: k.platform, label: k.label, size: 0, updatedAt: "", url: `${base}/${names[k.ext]}` }));
}

const router: IRouter = Router();

router.get("/desktop/downloads", async (_req, res) => {
  const local = await installers();
  const files = local.length > 0 ? local : await releaseInstallers();
  res.json({ files, releasesUrl: process.env.DESKTOP_RELEASES_URL?.trim() || DEFAULT_RELEASES_URL });
});

router.get("/desktop/downloads/:name", async (req, res) => {
  const name = String(req.params.name ?? "");
  // Only files we list: no paths, no other file types.
  const offered = (await installers()).some((f) => f.name === name);
  if (!offered || path.basename(name) !== name) {
    res.status(404).json({ error: "That download isn't available." });
    return;
  }
  // `root` keeps the hidden-file check on the file name only; the default folder is `.data/…`.
  res.download(name, name, { root: downloadsDir(), dotfiles: "deny" });
});

export default router;
