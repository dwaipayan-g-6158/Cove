// Relevance gate: a fixed library and graded queries scored with NDCG@10 and MRR.
// If a ranking change drops the averages below the baselines, this test fails.
// Raise the baselines (on purpose) when ranking genuinely improves.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseQuery, rankDials } from "../search";
import { dial } from "./fixtures";

const NOW = new Date("2026-03-01");
const LIB = [
  dial({ title: "Use the index, Luke: SQL indexing and tuning", url: "https://use-the-index-luke.com", tags: ["sql", "performance"], pageText: "A guide to database performance for developers. B-tree indexes, query plans and tuning." }),
  dial({ title: "PostgreSQL EXPLAIN visualiser", url: "https://explain.dalibo.com", tags: ["postgres"], description: "Paste a query plan and see where time goes" }),
  dial({ title: "Rust by Example", url: "https://doc.rust-lang.org/rust-by-example", tags: ["rust", "learning"] }),
  dial({ title: "Tokio async runtime tutorial", url: "https://tokio.rs/tokio/tutorial", tags: ["rust", "async"] }),
  dial({ title: "React docs: Thinking in React", url: "https://react.dev/learn/thinking-in-react", tags: ["react", "frontend"] }),
  dial({ title: "Zustand state management", url: "https://github.com/pmndrs/zustand", tags: ["react", "state"] }),
  dial({ title: "Redux Toolkit quick start", url: "https://redux-toolkit.js.org/introduction/quick-start", tags: ["react", "state"] }),
  dial({ title: "Figma community UI kits", url: "https://www.figma.com/community", tags: ["design"], contentType: "tool" }),
  dial({ title: "Refactoring UI book", url: "https://www.refactoringui.com", tags: ["design", "book"], notes: "best practical design book" }),
  dial({ title: "Sourdough starter guide", url: "https://www.kingarthurbaking.com/sourdough", tags: ["cooking"], category: "Food" }),
  dial({ title: "Serious Eats: the best pizza dough", url: "https://www.seriouseats.com/pizza-dough", tags: ["cooking"], category: "Food" }),
  dial({ title: "Kubernetes basics", url: "https://kubernetes.io/docs/tutorials/kubernetes-basics", tags: ["devops"] }),
  dial({ title: "Docker compose reference", url: "https://docs.docker.com/compose", tags: ["devops"], visitCount: 40, lastVisitedAt: new Date("2026-02-25") }),
  dial({ title: "Hacker News", url: "https://news.ycombinator.com", tags: ["news"], visitCount: 300, lastVisitedAt: new Date("2026-02-28") }),
  dial({ title: "TypeScript handbook: generics", url: "https://www.typescriptlang.org/docs/handbook/2/generics.html", tags: ["typescript"] }),
  dial({ title: "Effective TypeScript book", url: "https://effectivetypescript.com", tags: ["typescript", "book"] }),
];
const id = (title: string) => LIB.find((d) => d.title.startsWith(title))!.id;

// query → { dial title prefix: grade 1-3 }
const GOLDEN: Array<[string, Record<string, number>]> = [
  ["sql index tuning", { "Use the index": 3, "PostgreSQL EXPLAIN": 1 }],
  ["postgres", { "PostgreSQL EXPLAIN": 3 }],
  ["rust", { "Rust by Example": 3, "Tokio": 2 }],
  ["rust async", { "Tokio": 3 }],
  ["tokoi", { "Tokio": 3 }],
  ["react state", { "Zustand": 3, "Redux Toolkit": 3, "React docs": 1 }],
  ["zustand OR redux", { "Zustand": 3, "Redux Toolkit": 3 }],
  ["react -redux -zustand", { "React docs": 3 }],
  ['"pizza dough"', { "Serious Eats": 3 }],
  ["sourdough", { "Sourdough": 3 }],
  ["design book", { "Refactoring UI": 3, "Figma": 1 }],
  ["practical design", { "Refactoring UI": 3 }],
  ["kubernetes", { "Kubernetes": 3 }],
  ["docker", { "Docker compose": 3 }],
  ["typescript generics", { "TypeScript handbook": 3, "Effective TypeScript": 1 }],
  ["typscript", { "TypeScript handbook": 2, "Effective TypeScript": 2 }],
  ["tag:cooking", { "Sourdough": 2, "Serious Eats": 2 }],
  ["site:github.com", { "Zustand": 3 }],
  ["hacker news", { "Hacker News": 3 }],
  ["query plan", { "PostgreSQL EXPLAIN": 3, "Use the index": 2 }],
];

const BASELINE_NDCG = 0.9;
const BASELINE_MRR = 0.9;

function ndcg(ranked: number[], grades: Map<number, number>, k = 10): number {
  const dcg = ranked.slice(0, k).reduce((s, d, i) => s + ((2 ** (grades.get(d) ?? 0) - 1) / Math.log2(i + 2)), 0);
  const ideal = [...grades.values()].sort((a, b) => b - a).slice(0, k).reduce((s, g, i) => s + ((2 ** g - 1) / Math.log2(i + 2)), 0);
  return ideal ? dcg / ideal : 0;
}

describe("search relevance", () => {
  it(`keeps NDCG@10 ≥ ${BASELINE_NDCG} and MRR ≥ ${BASELINE_MRR}`, () => {
    let nd = 0;
    let rr = 0;
    const weak: string[] = [];
    for (const [q, judged] of GOLDEN) {
      const grades = new Map(Object.entries(judged).map(([t, g]) => [id(t), g]));
      const ranked = rankDials(LIB, parseQuery(q, NOW), null, NOW).map((r) => r.dial.id);
      const n = ndcg(ranked, grades);
      const first = ranked.findIndex((d) => grades.has(d));
      nd += n;
      rr += first >= 0 ? 1 / (first + 1) : 0;
      if (n < 0.7) weak.push(`${q} (${n.toFixed(2)})`);
    }
    const meanNdcg = nd / GOLDEN.length;
    const mrr = rr / GOLDEN.length;
    console.log(`relevance: NDCG@10=${meanNdcg.toFixed(3)} MRR=${mrr.toFixed(3)}${weak.length ? ` weak: ${weak.join(", ")}` : ""}`);
    assert.ok(meanNdcg >= BASELINE_NDCG, `NDCG@10 ${meanNdcg.toFixed(3)} < ${BASELINE_NDCG}. Weak: ${weak.join(", ")}`);
    assert.ok(mrr >= BASELINE_MRR, `MRR ${mrr.toFixed(3)} < ${BASELINE_MRR}`);
  });
});
