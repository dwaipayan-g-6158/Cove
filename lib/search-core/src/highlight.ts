import { fold } from "./tokenize";

export interface Range {
  start: number;
  end: number;
}

const WORD = /[\p{L}\p{N}+#]+/gu;

/**
 * Character ranges of `text` to highlight for the query words: the start of a word that begins
 * with the query word, or (3+ letters) the matching piece inside a word. A single letter only
 * counts for the last word, and two or more consecutive word starts match initials ("gd" → "Google Drive").
 */
export function highlightRanges(text: string, tokens: readonly string[]): Range[] {
  if (!text || !tokens.length) return [];
  const spans: Array<{ start: number; end: number; folded: string }> = [];
  for (const m of text.matchAll(WORD)) spans.push({ start: m.index!, end: m.index! + m[0].length, folded: fold(m[0]) });
  const out: Range[] = [];
  const add = (r: Range) => {
    if (r.end > r.start && !out.some((x) => x.start === r.start && x.end === r.end)) out.push(r);
  };
  const last = tokens.length - 1;
  tokens.forEach((token, ti) => {
    if (!token || (token.length === 1 && ti !== last)) return;
    let hit = false;
    for (const s of spans) {
      if (s.folded.startsWith(token)) {
        add({ start: s.start, end: Math.min(s.end, s.start + token.length) });
        hit = true;
      }
    }
    if (hit) return;
    if (token.length >= 3) {
      for (const s of spans) {
        const at = s.folded.indexOf(token);
        if (at >= 0) {
          add({ start: s.start + at, end: Math.min(s.end, s.start + at + token.length) });
          hit = true;
        }
      }
    }
    if (hit || token.length < 2 || token.length > 4) return;
    for (let i = 0; i + token.length <= spans.length; i++) {
      if ([...token].every((ch, j) => spans[i + j]!.folded.startsWith(ch))) {
        for (let j = 0; j < token.length; j++) add({ start: spans[i + j]!.start, end: spans[i + j]!.start + 1 });
        break;
      }
    }
  });
  return out.sort((a, b) => a.start - b.start);
}
