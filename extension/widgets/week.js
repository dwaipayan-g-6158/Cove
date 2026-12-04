// This week: saves, visits, links waiting in the Inbox, and broken links. Each number opens Cove.
import { card, el, swr, MIN } from "./common.js";

export function mount(ctx) {
  const { root, body } = card({ id: "week", label: "This week", iconName: "health", link: ctx.appUrl("/library"), linkLabel: "Library" });
  const stat = (n, l, path, warn = false) =>
    el("a", { className: `stat${warn ? " warn" : ""}`, href: ctx.appUrl(path) }, el("div", { className: "n", textContent: String(n) }), el("div", { className: "l", textContent: l }));
  let summary = null;
  let inbox = null;

  function render() {
    if (!summary) return;
    inbox = ctx.getInboxTotal?.() ?? inbox;
    body.replaceChildren(
      el(
        "div",
        { className: "stats" },
        stat(summary.addedThisWeek ?? 0, "saved", "/library"),
        stat(summary.visitsThisWeek ?? 0, "visits", "/library"),
        stat(inbox ?? "–", "in Inbox", "/inbox"),
        stat(summary.healthIssues ?? 0, summary.healthIssues ? "need a look" : "broken links", "/health", summary.healthIssues > 0),
      ),
    );
  }
  body.append(el("div", { className: "w-empty", textContent: "Counting…" }));
  ctx.onInboxTotal?.((n) => {
    inbox = n;
    render();
  });
  swr(ctx, "w:summary", "/library/summary", 10 * MIN, (d, _c, err) => {
    if (err || !d) {
      body.replaceChildren(el("div", { className: "w-empty", textContent: "Couldn't load right now." }));
      return;
    }
    summary = d;
    render();
  });
  return root;
}
