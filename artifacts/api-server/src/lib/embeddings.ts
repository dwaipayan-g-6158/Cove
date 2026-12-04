// Text embeddings for meaning-based search. Off unless EMBEDDINGS_API_KEY is set.
// Works with any OpenAI-compatible /embeddings endpoint (OpenAI, Azure-compatible proxies,
// Ollama/LM Studio with an OpenAI shim, etc.). Vectors are stored as real[] (no pgvector needed).

const BASE = (process.env["EMBEDDINGS_BASE_URL"] ?? "https://api.openai.com/v1").replace(/\/+$/, "");
const MODEL = process.env["EMBEDDINGS_MODEL"] ?? "text-embedding-3-small";
const DIMS = process.env["EMBEDDINGS_DIMENSIONS"] ? Number(process.env["EMBEDDINGS_DIMENSIONS"]) : 256;

export function embeddingsEnabled(): boolean {
  return !!process.env["EMBEDDINGS_API_KEY"];
}

/** Embed up to 64 texts at once. Returns unit-length vectors in input order. */
export async function embed(texts: string[], timeoutMs = 15000): Promise<number[][]> {
  if (!embeddingsEnabled()) throw new Error("Embeddings are not configured");
  if (!texts.length) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}/embeddings`, {
      method: "POST",
      signal: controller.signal,
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env["EMBEDDINGS_API_KEY"]}` },
      body: JSON.stringify({ model: MODEL, input: texts.map((t) => t.slice(0, 2000)), ...(DIMS ? { dimensions: DIMS } : {}) }),
    });
    if (!res.ok) throw new Error(`Embeddings request failed (${res.status})`);
    const data = (await res.json()) as { data: Array<{ index: number; embedding: number[] }> };
    return data.data.sort((a, b) => a.index - b.index).map((d) => normalize(d.embedding));
  } finally {
    clearTimeout(timer);
  }
}

export function normalize(v: number[]): number[] {
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n) || 1;
  return v.map((x) => x / n);
}

/** Cosine similarity of two unit vectors. */
export function cosine(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let s = 0;
  for (let i = 0; i < len; i++) s += a[i]! * b[i]!;
  return s;
}

// Query embeddings are cached briefly: Spotlight sends the same text repeatedly while typing.
const cache = new Map<string, { v: number[]; at: number }>();
export async function embedQuery(text: string): Promise<number[] | null> {
  const key = text.trim().toLowerCase();
  if (!key || !embeddingsEnabled()) return null;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.v;
  try {
    const [v] = await embed([key], 4000);
    if (!v) return null;
    if (cache.size > 500) cache.delete(cache.keys().next().value!);
    cache.set(key, { v, at: Date.now() });
    return v;
  } catch {
    return null; // Fall back to keyword search.
  }
}
