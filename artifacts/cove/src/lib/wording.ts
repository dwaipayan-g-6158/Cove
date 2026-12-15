/** "1 link", "3 links". */
export function plural(n: number, word: string, many = `${word}s`): string {
  return `${n} ${n === 1 ? word : many}`;
}

/** A token's stored prefix with exactly one trailing ellipsis (the server already appends one). */
export function tokenPrefixLabel(prefix: string): string {
  return prefix.endsWith("…") ? prefix : `${prefix}…`;
}
