// Text folding and word splitting shared by the API server and the web app,
// so the instant (client) and deep (server) searches read text the same way.

const CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;
let segmenter: Intl.Segmenter | null = null;

/** Lower-cased, accent-folded text. */
export function fold(s: string | null | undefined): string {
  return (s ?? "").toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");
}

/** Lower-cased, accent-folded words. Chinese/Japanese/Korean text is split with Intl.Segmenter. */
export function words(s: string | null | undefined): string[] {
  const t = fold(s);
  if (!t) return [];
  if (CJK.test(t) && typeof Intl !== "undefined" && "Segmenter" in Intl) {
    segmenter ??= new Intl.Segmenter("zh", { granularity: "word" });
    const out: string[] = [];
    for (const seg of segmenter.segment(t)) if (seg.isWordLike) out.push(seg.segment);
    return out;
  }
  return t.split(/[^\p{L}\p{N}+#]+/u).filter((w) => w.length > 0);
}

/** Damerau-Levenshtein distance, giving up (returning max + 1) once it must exceed `max`. */
export function damerau(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2]![j - 2]! + 1);
      d[i]![j] = v;
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > max) return max + 1;
  }
  return d[a.length]![b.length]!;
}
