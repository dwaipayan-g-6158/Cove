/**
 * Reciprocal rank fusion of several ranked lists. An item near the top of any list rises; one that
 * appears in several rises more. `weights` lets a trusted list count for more. When `stableTopId`
 * is still present in the merged list it stays first, so the top result doesn't jump while typing.
 */
export function rrfMerge<T>(
  lists: readonly (readonly T[])[],
  key: (item: T) => string | number,
  opts: { k?: number; weights?: readonly number[]; stableTopId?: string | number | null; limit?: number } = {},
): T[] {
  const k = opts.k ?? 60;
  const score = new Map<string | number, number>();
  const first = new Map<string | number, T>();
  lists.forEach((list, li) => {
    const w = opts.weights?.[li] ?? 1;
    list.forEach((item, i) => {
      const id = key(item);
      score.set(id, (score.get(id) ?? 0) + w / (k + i + 1));
      if (!first.has(id)) first.set(id, item);
    });
  });
  const order = [...score.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  if (opts.stableTopId != null) {
    const at = order.indexOf(opts.stableTopId);
    if (at > 0) order.unshift(...order.splice(at, 1));
  }
  const out = order.map((id) => first.get(id)!);
  return opts.limit ? out.slice(0, opts.limit) : out;
}
