/**
 * The hidden-site entry that covers a link's domain, or null. The domain itself or a parent counts (hiding
 * example.com also hides docs.example.com): the rule the server applies to search results.
 */
export function hiddenBy(domain: string, hidden: readonly string[]): string | null {
  return hidden.find((b) => domain === b || domain.endsWith(`.${b}`)) ?? null;
}
