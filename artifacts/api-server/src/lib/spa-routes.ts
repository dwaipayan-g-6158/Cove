/**
 * The pages the web app can draw, written as in artifacts/cove/src/App.tsx (wouter patterns). The server answers 404 for any
 * other path, still with the app shell, so the app draws its own "not found" page. spaRoutes.test.ts fails when App.tsx and this
 * list disagree, so a new page cannot start answering 404 on a hard reload without somebody noticing.
 */
export const SPA_ROUTES = [
  "/",
  "/home",
  "/inbox",
  "/library",
  "/collections",
  "/collections/:id",
  "/rediscover",
  "/health",
  "/assistant",
  "/restore",
  "/import",
  "/settings",
  "/vault",
  "/vault/bookmarks/:sel?",
  "/vault/audit",
  "/vault/users/:id",
  "/recover",
  "/sign-in/*?",
  "/sign-up/*?",
  "/__catalyst/*?",
  "/accounts/*?",
  "/welcome",
  "/invite/:code",
  "/s/:slug",
  "/spotlight",
];

/** "/a/:id/*?" becomes a regular expression: ":id" is one segment, ":id?" and "*?" are optional. A trailing slash is allowed. */
function toRegExp(pattern: string): RegExp {
  if (pattern === "/") return /^\/?$/;
  const body = pattern
    .split("/")
    .slice(1)
    .map((seg) => {
      if (seg === "*?") return "(?:/.*)?";
      if (seg.startsWith(":")) return seg.endsWith("?") ? "(?:/[^/]+)?" : "/[^/]+";
      return "/" + seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("");
  return new RegExp("^" + body + "/?$", "i"); // wouter matches without regard to case, so the server has to agree
}

const MATCHERS = SPA_ROUTES.map(toRegExp);

export function isSpaRoute(path: string): boolean {
  return MATCHERS.some((re) => re.test(path));
}
