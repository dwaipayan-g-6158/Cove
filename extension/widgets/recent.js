// "Jump back in": recently added and most visited links, from /library/summary.
import { card, dialRow, el, swr, MIN } from "./common.js";

export function mount(ctx) {
  const { root, head, body } = card({ id: "recent", label: "Jump back in", iconName: "rediscover" });
  let tab = "recent";
  let data = null;
  const seg = el("div", { className: "w-seg" });
  const buttons = [
    ["recent", "Added"],
    ["visited", "Visited"],
  ].map(([v, label]) => {
    const b = el("button", { type: "button", textContent: label });
    b.addEventListener("click", () => {
      tab = v;
      render();
    });
    b.dataset.v = v;
    seg.append(b);
    return b;
  });
  head.append(seg);

  function render() {
    buttons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === tab)));
    if (!data) return;
    const list = (tab === "recent" ? data.recentlyAdded : data.mostVisited) || [];
    if (!list.length) {
      body.replaceChildren(
        el("div", { className: "w-empty", textContent: tab === "recent" ? "Nothing saved yet." : "Open a few links and your favourites show up here." }),
      );
      return;
    }
    body.replaceChildren(el("ul", { className: "w-list" }, ...list.slice(0, 5).map((d) => dialRow(ctx, d))));
  }
  render();
  body.append(el("div", { className: "w-empty", textContent: "Loading…" }));

  swr(ctx, "w:summary", "/library/summary", 10 * MIN, (d, _cached, err) => {
    if (err) {
      body.replaceChildren(el("div", { className: "w-empty", textContent: "Couldn't load right now." }));
      return;
    }
    data = d;
    ctx.shareSummary?.(d);
    render();
  });
  return root;
}
