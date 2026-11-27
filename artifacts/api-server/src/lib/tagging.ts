import { logger } from "./logger";
import { domainOf } from "./urls";

// Auto-generates tags, a category and a content-type pill for each saved link.
// Uses the platform Requesty key when configured; otherwise (or on any AI
// failure) falls back to deterministic rules so saving never depends on AI.

export const CATEGORIES = [
  "Development",
  "Design",
  "AI & Data",
  "Business",
  "Productivity",
  "News & Media",
  "Learning",
  "Entertainment",
  "Shopping",
  "Finance",
  "Social",
  "Reference",
  "Travel",
  "Health",
  "Food",
  "Work",
  "Other",
] as const;

export const CONTENT_TYPES = [
  "Article",
  "Docs",
  "Video",
  "Repo",
  "Tool",
  "Course",
  "Podcast",
  "Paper",
  "Product",
  "Forum",
  "Social",
  "News",
  "Reference",
  "Dashboard",
  "Homepage",
  "PDF",
] as const;

export interface TagInput {
  url: string;
  title: string;
  description: string | null;
  siteName: string | null;
  keywords: string[];
  ogType: string | null;
  text: string | null;
  contentTypeHeader?: string | null;
}

export interface TagOutput {
  tags: string[];
  category: string;
  contentType: string;
}

const DEFAULT_REQUESTY_BASE_URL = "https://router.requesty.ai/v1";

/**
 * Requesty endpoint, overridable with REQUESTY_BASE_URL (e.g. a regional router).
 * Accepts "https://router.requesty.ai", ".../v1" or ".../v1/"; a bare host gets "/v1".
 */
export function requestyBaseUrl(): string {
  const raw = (process.env.REQUESTY_BASE_URL ?? "").trim();
  if (!raw) return DEFAULT_REQUESTY_BASE_URL;
  try {
    const u = new URL(raw);
    const path = u.pathname.replace(/\/+$/, "").replace(/\/chat\/completions$/, "");
    return `${u.origin}${path || "/v1"}`;
  } catch {
    return DEFAULT_REQUESTY_BASE_URL;
  }
}
export const taggingAvailable = (): boolean => Boolean(process.env.REQUESTY_API_KEY);

// ---------------------------------------------------------------- rules

type Rule = { category?: string; contentType?: string; tags?: string[] };

const DOMAIN_RULES: Record<string, Rule> = {
  "github.com": { category: "Development", contentType: "Repo", tags: ["github"] },
  "gitlab.com": { category: "Development", contentType: "Repo", tags: ["gitlab"] },
  "bitbucket.org": { category: "Development", contentType: "Repo" },
  "stackoverflow.com": { category: "Development", contentType: "Forum", tags: ["q&a"] },
  "npmjs.com": { category: "Development", contentType: "Reference", tags: ["npm", "javascript"] },
  "pypi.org": { category: "Development", contentType: "Reference", tags: ["python"] },
  "developer.mozilla.org": { category: "Development", contentType: "Docs", tags: ["web"] },
  "dev.to": { category: "Development", contentType: "Article" },
  "medium.com": { contentType: "Article" },
  "substack.com": { contentType: "Article", tags: ["newsletter"] },
  "youtube.com": { category: "Entertainment", contentType: "Video", tags: ["youtube"] },
  "youtu.be": { category: "Entertainment", contentType: "Video", tags: ["youtube"] },
  "vimeo.com": { contentType: "Video" },
  "netflix.com": { category: "Entertainment", contentType: "Video" },
  "twitch.tv": { category: "Entertainment", contentType: "Video", tags: ["streaming"] },
  "spotify.com": { category: "Entertainment", contentType: "Podcast", tags: ["music"] },
  "figma.com": { category: "Design", contentType: "Tool", tags: ["figma"] },
  "dribbble.com": { category: "Design", contentType: "Reference", tags: ["inspiration"] },
  "behance.net": { category: "Design", contentType: "Reference", tags: ["inspiration"] },
  "notion.so": { category: "Productivity", contentType: "Tool", tags: ["notion"] },
  "notion.site": { category: "Productivity", contentType: "Docs" },
  "docs.google.com": { category: "Productivity", contentType: "Docs", tags: ["google-docs"] },
  "drive.google.com": { category: "Productivity", contentType: "Tool" },
  "mail.google.com": { category: "Productivity", contentType: "Tool", tags: ["email"] },
  "calendar.google.com": { category: "Productivity", contentType: "Tool", tags: ["calendar"] },
  "trello.com": { category: "Productivity", contentType: "Tool" },
  "slack.com": { category: "Work", contentType: "Tool", tags: ["chat"] },
  "atlassian.net": { category: "Work", contentType: "Tool", tags: ["atlassian"] },
  "atlassian.com": { category: "Work", contentType: "Tool", tags: ["atlassian"] },
  "linear.app": { category: "Work", contentType: "Tool" },
  "zoho.com": { category: "Business", contentType: "Tool", tags: ["zoho"] },
  "salesforce.com": { category: "Business", contentType: "Tool" },
  "linkedin.com": { category: "Social", contentType: "Social", tags: ["linkedin"] },
  "x.com": { category: "Social", contentType: "Social", tags: ["x"] },
  "twitter.com": { category: "Social", contentType: "Social", tags: ["x"] },
  "facebook.com": { category: "Social", contentType: "Social" },
  "instagram.com": { category: "Social", contentType: "Social" },
  "reddit.com": { category: "Social", contentType: "Forum", tags: ["reddit"] },
  "news.ycombinator.com": { category: "News & Media", contentType: "Forum", tags: ["hacker-news"] },
  "wikipedia.org": { category: "Reference", contentType: "Reference", tags: ["wikipedia"] },
  "arxiv.org": { category: "AI & Data", contentType: "Paper", tags: ["research"] },
  "huggingface.co": { category: "AI & Data", contentType: "Reference", tags: ["ml"] },
  "openai.com": { category: "AI & Data", tags: ["ai"] },
  "anthropic.com": { category: "AI & Data", tags: ["ai"] },
  "kaggle.com": { category: "AI & Data", tags: ["data-science"] },
  "coursera.org": { category: "Learning", contentType: "Course" },
  "udemy.com": { category: "Learning", contentType: "Course" },
  "edx.org": { category: "Learning", contentType: "Course" },
  "khanacademy.org": { category: "Learning", contentType: "Course" },
  "amazon.com": { category: "Shopping", contentType: "Product" },
  "amazon.in": { category: "Shopping", contentType: "Product" },
  "flipkart.com": { category: "Shopping", contentType: "Product" },
  "etsy.com": { category: "Shopping", contentType: "Product" },
  "ebay.com": { category: "Shopping", contentType: "Product" },
  "bbc.com": { category: "News & Media", contentType: "News" },
  "bbc.co.uk": { category: "News & Media", contentType: "News" },
  "nytimes.com": { category: "News & Media", contentType: "News" },
  "theguardian.com": { category: "News & Media", contentType: "News" },
  "reuters.com": { category: "News & Media", contentType: "News" },
  "bloomberg.com": { category: "Finance", contentType: "News" },
  "economictimes.indiatimes.com": { category: "Finance", contentType: "News" },
  "moneycontrol.com": { category: "Finance", contentType: "News" },
  "tradingview.com": { category: "Finance", contentType: "Tool", tags: ["markets"] },
  "booking.com": { category: "Travel", contentType: "Tool" },
  "airbnb.com": { category: "Travel", contentType: "Tool" },
  "tripadvisor.com": { category: "Travel", contentType: "Reference" },
  "makemytrip.com": { category: "Travel", contentType: "Tool" },
  "allrecipes.com": { category: "Food", contentType: "Reference", tags: ["recipes"] },
  "replit.com": { category: "Development", contentType: "Tool", tags: ["replit"] },
  "vercel.com": { category: "Development", contentType: "Tool" },
  "aws.amazon.com": { category: "Development", contentType: "Docs", tags: ["aws", "cloud"] },
  "cloud.google.com": { category: "Development", contentType: "Docs", tags: ["gcp", "cloud"] },
  "learn.microsoft.com": { category: "Development", contentType: "Docs", tags: ["microsoft"] },
  "chatgpt.com": { category: "AI & Data", contentType: "Tool", tags: ["ai", "chat"] },
  "claude.ai": { category: "AI & Data", contentType: "Tool", tags: ["ai", "chat"] },
};

const KEYWORD_TAGS: Array<[RegExp, string, string?]> = [
  [/\breact(\.js)?\b/i, "react", "Development"],
  [/\b(typescript|ts)\b/i, "typescript", "Development"],
  [/\bjavascript\b|\bnode\.?js\b/i, "javascript", "Development"],
  [/\bpython\b/i, "python", "Development"],
  [/\brust\b/i, "rust", "Development"],
  [/\bgolang\b|\bgo language\b/i, "go", "Development"],
  [/\bjava\b(?!script)/i, "java", "Development"],
  [/\bkubernetes|k8s|docker|container/i, "devops", "Development"],
  [/\bapi\b|\brest\b|graphql/i, "api", "Development"],
  [/\bdatabase|postgres|mysql|sql\b|mongodb/i, "database", "Development"],
  [/\bcss|tailwind|frontend|front-end/i, "frontend", "Development"],
  [/\bsecurity|vulnerab|cve-|zero trust/i, "security", "Development"],
  [/\bcloud\b|\baws\b|azure|gcp/i, "cloud", "Development"],
  [/\barchitecture|enterprise architecture|togaf|system design/i, "architecture", "Work"],
  [/\b(ai|artificial intelligence)\b/i, "ai", "AI & Data"],
  [/\bmachine learning|\bml\b|deep learning|neural/i, "machine-learning", "AI & Data"],
  [/\bllm|gpt|claude|gemini|prompt/i, "llm", "AI & Data"],
  [/\bdata (science|engineering|analytics)|analytics|dashboard/i, "data", "AI & Data"],
  [/\bux\b|\bui\b|user experience|design system|typography/i, "design", "Design"],
  [/\bfigma|sketch|illustrator|photoshop/i, "design-tools", "Design"],
  [/\bicons?\b/i, "icons", "Design"],
  [/\bfonts?\b/i, "fonts", "Design"],
  [/\bstartup|founder|venture|saas/i, "startups", "Business"],
  [/\bmarketing|seo\b|growth/i, "marketing", "Business"],
  [/\bproduct management|roadmap|okr/i, "product", "Business"],
  [/\bleadership|management|manager/i, "leadership", "Work"],
  [/\bproductivity|workflow|notes|todo/i, "productivity", "Productivity"],
  [/\binvest|stock|market|crypto|bitcoin|mutual fund|finance/i, "finance", "Finance"],
  [/\brecipe|cooking|kitchen/i, "recipes", "Food"],
  [/\btravel|flight|hotel|trip\b/i, "travel", "Travel"],
  [/\bhealth|fitness|workout|nutrition|medical/i, "health", "Health"],
  [/\btutorial|guide|how to|learn\b|course/i, "tutorial", "Learning"],
  [/\bpodcast\b/i, "podcast", "Entertainment"],
  [/\bmusic|album|song/i, "music", "Entertainment"],
  [/\bgame|gaming/i, "games", "Entertainment"],
  [/\bmovie|film|series|tv show/i, "movies", "Entertainment"],
];

function matchDomainRule(domain: string): Rule | null {
  if (DOMAIN_RULES[domain]) return DOMAIN_RULES[domain]!;
  const parts = domain.split(".");
  for (let i = 1; i < parts.length - 1; i++) {
    const parent = parts.slice(i).join(".");
    if (DOMAIN_RULES[parent]) return DOMAIN_RULES[parent]!;
  }
  return null;
}

export function ruleTags(input: TagInput): TagOutput {
  const domain = domainOf(input.url);
  const rule = matchDomainRule(domain);
  const tags = new Set<string>(rule?.tags ?? []);
  const haystack = `${input.title} ${input.description ?? ""} ${input.keywords.join(" ")} ${(input.text ?? "").slice(0, 600)}`;
  const categoryVotes = new Map<string, number>();
  for (const [re, tag, cat] of KEYWORD_TAGS) {
    if (re.test(haystack)) {
      tags.add(tag);
      if (cat) categoryVotes.set(cat, (categoryVotes.get(cat) ?? 0) + 1);
    }
  }
  for (const k of input.keywords.slice(0, 4)) if (/^[a-z0-9][a-z0-9 .+#-]{1,24}$/.test(k)) tags.add(k.replace(/\s+/g, "-"));

  let path = "";
  try {
    path = new URL(input.url).pathname.toLowerCase();
  } catch {
    /* ignore */
  }
  let contentType = rule?.contentType;
  if (!contentType) {
    if (path.endsWith(".pdf") || input.contentTypeHeader?.includes("pdf")) contentType = "PDF";
    else if (/^docs?\.|developer\.|devdocs/.test(domain) || /\/(docs?|documentation|reference|api)(\/|$)/.test(path)) contentType = "Docs";
    else if (/\/(blog|posts?|articles?|p)\//.test(path) || input.ogType === "article") contentType = "Article";
    else if (/\/(watch|video|videos)\b/.test(path) || input.ogType?.startsWith("video")) contentType = "Video";
    else if (/news/.test(domain)) contentType = "News";
    else if (/^app\.|dashboard|console\./.test(domain) || /\/(dashboard|app|console)(\/|$)/.test(path)) contentType = "Dashboard";
    else if (path === "/" || path === "") contentType = "Homepage";
    else contentType = "Article";
  }

  let category = rule?.category;
  if (!category) {
    const best = [...categoryVotes.entries()].sort((a, b) => b[1] - a[1])[0];
    category = best ? best[0] : contentType === "Docs" || contentType === "Repo" ? "Development" : "Reference";
  }
  return { tags: [...tags].slice(0, 6), category, contentType };
}

// ---------------------------------------------------------------- AI (Requesty)

function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("No JSON in AI response");
  return JSON.parse(text.slice(start, end + 1));
}

function cleanTag(t: unknown): string | null {
  if (typeof t !== "string") return null;
  const s = t
    .toLowerCase()
    .trim()
    .replace(/^#/, "")
    .replace(/[^a-z0-9 +#.&-]/g, "")
    .replace(/\s+/g, "-");
  return s.length >= 2 && s.length <= 28 ? s : null;
}

async function aiTagBatch(items: TagInput[], knownTags: string[]): Promise<TagOutput[]> {
  const key = process.env.REQUESTY_API_KEY!;
  const model = process.env.COVE_TAGGING_MODEL || "openai/gpt-4o-mini";
  const payload = items.map((it, i) => ({
    i,
    url: it.url,
    title: it.title,
    description: it.description?.slice(0, 300) ?? "",
    site: it.siteName ?? "",
    excerpt: (it.text ?? "").slice(0, 400),
  }));
  const system = [
    "You organise a person's saved web links. For each link return 2-5 short lowercase topic tags (single words or hyphenated, e.g. 'react', 'design-systems', 'personal-finance'),",
    `one category from: ${CATEGORIES.join(", ")};`,
    `and one contentType from: ${CONTENT_TYPES.join(", ")}.`,
    "Prefer reusing these existing tags when they fit:",
    knownTags.slice(0, 80).join(", ") || "(none yet)",
    'Reply with JSON only: {"items":[{"i":0,"tags":["..."],"category":"...","contentType":"..."}]}',
  ].join(" ");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  try {
    const res = await fetch(`${requestyBaseUrl()}/chat/completions`, {
      method: "POST",
      signal: controller.signal,
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 2000,
        messages: [
          { role: "system", content: system },
          { role: "user", content: JSON.stringify(payload) },
        ],
      }),
    });
    if (!res.ok) throw new Error(`Requesty ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const content = data.choices?.[0]?.message?.content ?? "";
    const parsed = extractJson(content) as { items?: Array<{ i: number; tags?: unknown[]; category?: string; contentType?: string }> };
    const byIndex = new Map((parsed.items ?? []).map((x) => [x.i, x]));
    return items.map((it, i) => {
      const fallback = ruleTags(it);
      const got = byIndex.get(i);
      if (!got) return fallback;
      const tags = (got.tags ?? []).map(cleanTag).filter((t): t is string => !!t);
      return {
        tags: tags.length ? [...new Set(tags)].slice(0, 6) : fallback.tags,
        category: (CATEGORIES as readonly string[]).includes(got.category ?? "") ? got.category! : fallback.category,
        contentType: (CONTENT_TYPES as readonly string[]).includes(got.contentType ?? "") ? got.contentType! : fallback.contentType,
      };
    });
  } finally {
    clearTimeout(timer);
  }
}

/** Tag many links; AI in batches of 15 when available, rules otherwise. Never throws. */
export async function tagLinks(items: TagInput[], knownTags: string[]): Promise<TagOutput[]> {
  if (!items.length) return [];
  if (!taggingAvailable()) return items.map(ruleTags);
  const out: TagOutput[] = [];
  for (let i = 0; i < items.length; i += 15) {
    const batch = items.slice(i, i + 15);
    try {
      out.push(...(await aiTagBatch(batch, knownTags)));
    } catch (err) {
      logger.warn({ err: (err as Error).message }, "AI tagging failed; using rule-based tags");
      out.push(...batch.map(ruleTags));
    }
  }
  return out;
}
