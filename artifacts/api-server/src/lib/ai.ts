import { REQUESTY_BASE_URL } from "./tagging";

// Chat providers for the "Ask your library" assistant. Users bring their own key.

export type ChatProvider = "anthropic" | "requesty";
export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export const DEFAULT_MODELS: Record<ChatProvider, string> = {
  anthropic: "claude-sonnet-5-5",
  requesty: "anthropic/claude-sonnet-5-5",
};

export class AiError extends Error {
  constructor(
    message: string,
    public status = 502,
  ) {
    super(message);
  }
}

function explain(provider: ChatProvider, status: number, body: string): AiError {
  const name = provider === "anthropic" ? "Claude" : "Requesty";
  if (status === 401 || status === 403) return new AiError(`${name} rejected the API key. Check it in Settings → AI.`, 400);
  if (status === 404) return new AiError(`${name} doesn't recognise the model. Pick another model in Settings → AI.`, 400);
  if (status === 429) return new AiError(`${name} is rate-limiting this key or the account is out of credit. Try again shortly.`, 429);
  if (status === 400 && /credit|balance|billing/i.test(body)) return new AiError(`Your ${name} account is out of credit.`, 400);
  return new AiError(`${name} returned an error (${status}). ${body.slice(0, 160)}`, 502);
}

async function withTimeout<T>(ms: number, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fn(controller.signal);
  } catch (err) {
    if ((err as Error).name === "AbortError") throw new AiError("The AI provider took too long to answer. Try again.", 504);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function chatComplete(opts: {
  provider: ChatProvider;
  apiKey: string;
  model?: string | null;
  system: string;
  messages: ChatTurn[];
  maxTokens?: number;
}): Promise<string> {
  const model = opts.model || DEFAULT_MODELS[opts.provider];
  const maxTokens = opts.maxTokens ?? 1500;
  return withTimeout(90_000, async (signal) => {
    if (opts.provider === "anthropic") {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        signal,
        headers: {
          "content-type": "application/json",
          "x-api-key": opts.apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({ model, max_tokens: maxTokens, system: opts.system, messages: opts.messages }),
      });
      const text = await res.text();
      if (!res.ok) throw explain("anthropic", res.status, text);
      const data = JSON.parse(text) as { content?: Array<{ type: string; text?: string }> };
      return (data.content ?? [])
        .filter((c) => c.type === "text")
        .map((c) => c.text ?? "")
        .join("")
        .trim();
    }
    const res = await fetch(`${REQUESTY_BASE_URL}/chat/completions`, {
      method: "POST",
      signal,
      headers: { "content-type": "application/json", authorization: `Bearer ${opts.apiKey}` },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        messages: [{ role: "system", content: opts.system }, ...opts.messages],
      }),
    });
    const text = await res.text();
    if (!res.ok) throw explain("requesty", res.status, text);
    const data = JSON.parse(text) as { choices?: Array<{ message?: { content?: string } }> };
    return (data.choices?.[0]?.message?.content ?? "").trim();
  });
}

export function keyHint(key: string): string {
  return key.slice(-4);
}
