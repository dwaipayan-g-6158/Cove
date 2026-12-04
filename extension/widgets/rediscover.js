// Rediscover: one forgotten, never-opened or "on this day" link, picked per day, with "Another".
import { icon } from "../lib/links.js";
import { ago, card, el, swr, HOUR } from "./common.js";

export function mount(ctx) {
  const { root, body } = card({
    id: "rediscover",
    label: "Rediscover",
    iconName: "assistant",
    link: ctx.appUrl("/rediscover"),
    linkLabel: "See all",
  });
  body.append(el("div", { className: "w-empty", textContent: "Looking for something you forgot…" }));
  let pool = [];
  let index = 0;

  function render() {
    if (!pool.length) {
      body.replaceChildren(el("div", { className: "w-empty", textContent: "Nothing forgotten yet. Links you haven't opened in a while appear here." }));
      return;
    }
    const { dial, why } = pool[index % pool.length];
    const thumb = el("div", { className: "p-thumb" }, ctx.thumbImg(dial, ""));
    const pick = el(
      "a",
      { className: "pick", href: dial.url, title: dial.url },
      thumb,
      el("div", {}, el("div", { className: "p-title", textContent: dial.title }), el("div", { className: "p-why", textContent: why })),
    );
    pick.addEventListener("click", (e) => {
      e.preventDefault();
      ctx.openDial(dial, e);
    });
    const open = el("button", { className: "btn sm primary", type: "button" }, icon("external"), "Open");
    open.addEventListener("click", (e) => ctx.openDial(dial, e));
    const another = el("button", { className: "btn sm", type: "button" }, icon("refresh"), "Another");
    another.addEventListener("click", () => {
      index += 1;
      render();
    });
    another.disabled = pool.length < 2;
    body.replaceChildren(el("div", { style: "display:flex;flex-direction:column;gap:12px;height:100%" }, pick, el("div", { className: "w-actions" }, open, another)));
  }

  swr(ctx, "w:rediscover", "/rediscover", 6 * HOUR, (d, _cached, err) => {
    if (err || !d) {
      body.replaceChildren(el("div", { className: "w-empty", textContent: "Couldn't load right now." }));
      return;
    }
    const year = (iso) => new Date(iso).getFullYear();
    pool = [
      ...(d.onThisDay || []).map((dial) => ({ dial, why: `Saved on this day in ${year(dial.createdAt)}` })),
      ...(d.forgotten || []).map((dial) => ({ dial, why: `Last opened ${ago(dial.lastVisitedAt)}` })),
      ...(d.neverOpened || []).map((dial) => ({ dial, why: `Saved ${ago(dial.createdAt)}, never opened` })),
    ];
    // Same pick all day, a different one tomorrow.
    index = pool.length ? Math.floor(Date.now() / 86_400_000) % pool.length : 0;
    render();
  });
  return root;
}
