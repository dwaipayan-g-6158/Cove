import type { Request, Response } from "express";
import type { ZodType } from "zod";

/** Validate input with a generated zod schema; sends a 400 and returns null when invalid. */
export function validate<T>(schema: ZodType<T>, input: unknown, res: Response): T | null {
  const parsed = schema.safeParse(input ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path?.length ? `${issue.path.join(".")}: ` : "";
    res.status(400).json({ error: `${where}${issue?.message ?? "Invalid request"}` });
    return null;
  }
  return parsed.data;
}

export function idParam(req: Request, res: Response, name = "id"): number | null {
  const raw = req.params[name];
  const n = Number.parseInt(String(raw), 10);
  if (!Number.isFinite(n) || n <= 0) {
    res.status(400).json({ error: "Invalid id" });
    return null;
  }
  return n;
}

/** Data Store ROWIDs exceed Number.MAX_SAFE_INTEGER, so they stay strings of digits. */
export function rowIdParam(req: Request, res: Response, name = "id"): string | null {
  const raw = String(req.params[name] ?? "");
  if (!/^[1-9]\d{0,19}$/.test(raw)) {
    res.status(400).json({ error: "Invalid id" });
    return null;
  }
  return raw;
}

export function notFound(res: Response, what = "Not found"): void {
  res.status(404).json({ error: what });
}

/** Unlock token for a password-protected group, from query or header. */
export function unlockTokenOf(req: Request): string | null {
  const q = req.query.unlockToken;
  if (typeof q === "string" && q) return q;
  const h = req.headers["x-cove-unlock"];
  return typeof h === "string" && h ? h : null;
}

export function queryBool(v: unknown): boolean | undefined {
  if (v === "true" || v === "1") return true;
  if (v === "false" || v === "0") return false;
  return undefined;
}

export function cleanTags(tags: string[]): string[] {
  const out = new Set<string>();
  for (const t of tags) {
    const s = t
      .toLowerCase()
      .trim()
      .replace(/^#/, "")
      .replace(/[^a-z0-9 +#.&-]/g, "")
      .replace(/\s+/g, "-");
    if (s.length >= 1 && s.length <= 32) out.add(s);
  }
  return [...out].slice(0, 20);
}
