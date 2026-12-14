// Built-in assistant model: a Catalyst QuickML LLM Serving endpoint (GLM-4.7 Flash).
// Called over REST (the SDKs have no GenAI methods) with a Self Client OAuth token that
// carries the QuickML.deployment.READ scope. The endpoint is single-shot: it accepts only
// { prompt }, so the system text and recent history are folded into that one prompt.

import type { ChatTurn } from "./ai";
import { cacheGet, cacheSet } from "./cache";

export class QuickmlError extends Error {
  constructor(
    message: string,
    public status = 502,
  ) {
    super(message);
  }
}

const REQUIRED = ["QUICKML_ENDPOINT_KEY", "QUICKML_LLM_URL", "APP_SELF_CLIENT_ID", "APP_SELF_CLIENT_SECRET", "APP_SELF_CLIENT_REFRESH_TOKEN"] as const;

export function quickmlConfigured(): boolean {
  return REQUIRED.every((k) => !!process.env[k]?.trim());
}

let cached: { token: string; expiresAt: number } | null = null;

async function accessToken(): Promise<string> {
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
  const accounts = process.env["APP_ACCOUNTS_URL"] ?? "https://accounts.zoho.in";
  const res = await fetch(`${accounts}/oauth/v2/token`, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: process.env["APP_SELF_CLIENT_ID"]!,
      client_secret: process.env["APP_SELF_CLIENT_SECRET"]!,
      refresh_token: process.env["APP_SELF_CLIENT_REFRESH_TOKEN"]!,
    }),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
  if (!res.ok || !body.access_token) throw new QuickmlError("The built-in AI couldn't sign in to Catalyst. Try again shortly.", 502);
  cached = { token: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 };
  return cached.token;
}

/** Fold system text and the conversation into the single prompt the endpoint accepts. */
export function buildPrompt(system: string, messages: ChatTurn[]): string {
  const turns = messages.map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.content}`).join("\n\n");
  return `${system}\n\n--- Conversation ---\n${turns}\n\nAssistant:`;
}

export async function quickmlComplete(system: string, messages: ChatTurn[]): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90_000);
  try {
    const send = async (token: string) =>
      fetch(process.env["QUICKML_LLM_URL"]!, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Zoho-oauthtoken ${token}`,
          Environment: process.env["APP_CATALYST_ENV"] ?? "Development",
          "x-quickml-endpoint-key": process.env["QUICKML_ENDPOINT_KEY"]!,
          "CATALYST-ORG": process.env["APP_CATALYST_ORG_ID"] ?? "60066539659",
        },
        body: JSON.stringify({ prompt: buildPrompt(system, messages) }),
      });
    let res = await send(await accessToken());
    if (res.status === 401) {
      cached = null; // token may have been revoked or expired early
      res = await send(await accessToken());
    }
    const text = await res.text();
    if (res.status === 401 || res.status === 403) throw new QuickmlError("The built-in AI isn't authorised yet. An admin needs to grant the QuickML scope.", 503);
    if (res.status === 429) throw new QuickmlError("The built-in AI is busy. Try again in a moment.", 429);
    if (!res.ok) throw new QuickmlError(`The built-in AI returned an error (${res.status}).`, 502);
    const data = JSON.parse(text) as { data?: Array<{ data?: string }> };
    return (data.data?.[0]?.data ?? "").trim();
  } catch (err) {
    if ((err as Error).name === "AbortError") throw new QuickmlError("The built-in AI took too long to answer. Try again.", 504);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// Per-user daily question cap, kept in Catalyst Cache so restarts and extra instances don't reset it.
export function dailyLimit(): number {
  const n = Number(process.env["QUICKML_DAILY_LIMIT"]);
  return Number.isFinite(n) && n > 0 ? n : 50;
}

/** Hours left until the next UTC midnight (rounded up, at least 1), used as the counter's TTL. */
export function hoursUntilUtcMidnight(now = new Date()): number {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - now.getTime()) / 3_600_000));
}

// Cache has no atomic increment; serialise read-modify-write per user within this instance.
const chains = new Map<string, Promise<unknown>>();

export function takeQuota(userId: string, now = new Date()): Promise<boolean> {
  const key = `aiq:${userId}:${now.toISOString().slice(0, 10)}`;
  const run = (chains.get(userId) ?? Promise.resolve()).then(async () => {
    const used = Number((await cacheGet(key)) ?? 0) || 0;
    if (used >= dailyLimit()) return false;
    await cacheSet(key, String(used + 1), hoursUntilUtcMidnight(now));
    return true;
  });
  const tracked = run.catch(() => true); // never block a user because the counter store failed
  chains.set(userId, tracked);
  void tracked.finally(() => {
    if (chains.get(userId) === tracked) chains.delete(userId);
  });
  return tracked;
}
