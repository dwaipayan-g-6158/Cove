import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { MemoryStore, runWithStore, T } from "@workspace/datastore";
import { backfillWeakFavicons, fetchRootIcon, googleFaviconUrl, isWeakFavicon, probeImage, resolveFavicon, type Probe, type ProbeResult, type RootIcon } from "../favicon";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** A probe that answers from a table and records what it was asked, in order. */
function fakeProbe(answers: Record<string, ProbeResult>) {
  const asked: string[] = [];
  const probe: Probe = async (url) => {
    asked.push(url);
    return answers[url] ?? "none";
  };
  return { probe, asked };
}

/** The front-page lookup, answering "nothing named" without touching the network. */
const NO_ROOT: RootIcon = async () => null;

const WEAK = "https://www.google.com/s2/favicons?domain=keep.example.com&sz=128";
const GOOD = googleFaviconUrl("keep.example.com");

describe("googleFaviconUrl", () => {
  it("asks Google by address (domain_url), which finds sites the bare name does not", () => {
    assert.equal(GOOD, "https://www.google.com/s2/favicons?domain_url=https%3A%2F%2Fkeep.example.com&sz=128");
  });
});

describe("isWeakFavicon", () => {
  it("flags the bare-name form that answers a default globe with HTTP 404", () => {
    assert.equal(isWeakFavicon(WEAK), true);
  });
  it("does not flag the address form, a site's own icon, or a missing icon", () => {
    assert.equal(isWeakFavicon(GOOD), false);
    assert.equal(isWeakFavicon("https://example.com/apple-touch-icon.png"), false);
    assert.equal(isWeakFavicon(null), false);
    assert.equal(isWeakFavicon("not a url"), false);
  });
});

describe("resolveFavicon", () => {
  const PAGE = "https://keep.example.com/some/page?x=1";
  const DIRECT = "https://keep.example.com/favicon.ico";

  it("uses the icon the page names, without probing anything", async () => {
    const { probe, asked } = fakeProbe({});
    const out = await resolveFavicon({ pageIcon: "https://example.com/icon.png", stored: WEAK, pageUrl: PAGE }, probe, NO_ROOT);
    assert.equal(out, "https://example.com/icon.png");
    assert.deepEqual(asked, []);
  });

  it("never replaces a stored site icon (not served by Google) with a weaker source", async () => {
    const { probe, asked } = fakeProbe({});
    const out = await resolveFavicon({ pageIcon: null, stored: "https://example.com/own.png", pageUrl: PAGE }, probe, NO_ROOT);
    assert.equal(out, "https://example.com/own.png");
    assert.deepEqual(asked, []);
  });

  it("keeps a stored Google icon that loads, rather than swapping it for a smaller /favicon.ico", async () => {
    const { probe, asked } = fakeProbe({ [WEAK]: "image", [DIRECT]: "image" });
    assert.equal(await resolveFavicon({ pageIcon: null, stored: WEAK, pageUrl: PAGE }, probe, NO_ROOT), WEAK);
    assert.deepEqual(asked, [WEAK]);
  });

  it("keeps a stored Google icon when the check could not tell (timeout, network error)", async () => {
    const { probe, asked } = fakeProbe({ [WEAK]: "unknown" });
    assert.equal(await resolveFavicon({ pageIcon: null, stored: WEAK, pageUrl: PAGE }, probe, NO_ROOT), WEAK);
    assert.deepEqual(asked, [WEAK]);
  });

  it("replaces a stored Google icon that answers 404 with the site's own /favicon.ico when it has one", async () => {
    const { probe, asked } = fakeProbe({ [DIRECT]: "image" });
    assert.equal(await resolveFavicon({ pageIcon: null, stored: WEAK, pageUrl: PAGE }, probe, NO_ROOT), DIRECT);
    assert.deepEqual(asked, [WEAK, DIRECT]);
  });

  it("falls through to Google by address when the site has no /favicon.ico", async () => {
    const { probe, asked } = fakeProbe({ [GOOD]: "image" });
    assert.equal(await resolveFavicon({ pageIcon: null, stored: WEAK, pageUrl: PAGE }, probe, NO_ROOT), GOOD);
    assert.deepEqual(asked, [WEAK, DIRECT, GOOD]);
  });

  it("answers null (the letter avatar, not a default globe) when nothing has an icon", async () => {
    const { probe } = fakeProbe({});
    assert.equal(await resolveFavicon({ pageIcon: null, stored: WEAK, pageUrl: PAGE }, probe, NO_ROOT), null);
  });

  it("verifies the address-form placeholder a new link starts with, so an unknown host ends up with no icon", async () => {
    const { probe, asked } = fakeProbe({});
    assert.equal(await resolveFavicon({ pageIcon: null, stored: GOOD, pageUrl: PAGE }, probe, NO_ROOT), null);
    assert.deepEqual(asked, [GOOD, DIRECT], "the placeholder is not probed a second time");
  });

  it("keeps the placeholder once Google has answered for it", async () => {
    const { probe, asked } = fakeProbe({ [GOOD]: "image" });
    assert.equal(await resolveFavicon({ pageIcon: null, stored: GOOD, pageUrl: PAGE }, probe, NO_ROOT), GOOD);
    assert.deepEqual(asked, [GOOD]);
  });

  it("with nothing stored and no answer from the probes, uses the address form unprobed", async () => {
    const { probe } = fakeProbe({ [DIRECT]: "unknown", [GOOD]: "unknown" });
    assert.equal(await resolveFavicon({ pageIcon: null, stored: null, pageUrl: PAGE }, probe, NO_ROOT), GOOD);
  });

  it("with a broken stored icon and no answer from the other probes, tries the address form rather than the broken one", async () => {
    const { probe } = fakeProbe({ [DIRECT]: "unknown", [GOOD]: "unknown" });
    assert.equal(await resolveFavicon({ pageIcon: null, stored: WEAK, pageUrl: PAGE }, probe, NO_ROOT), GOOD);
  });

  it("keeps whatever is stored when the address cannot be parsed", async () => {
    const { probe, asked } = fakeProbe({});
    assert.equal(await resolveFavicon({ pageIcon: null, stored: WEAK, pageUrl: "not a url" }, probe, NO_ROOT), WEAK);
    assert.equal(await resolveFavicon({ pageIcon: null, stored: null, pageUrl: "not a url" }, probe, NO_ROOT), null);
    assert.deepEqual(asked, []);
  });
});

describe("resolveFavicon: the site's front page", () => {
  const PAGE = "https://keep.example.com/app/tab/home?org=1";
  const DIRECT = "https://keep.example.com/favicon.ico";
  const FRONT = "https://static.example.com/favicon.ico";
  function fakeRoot(icon: string | null) {
    const asked: string[] = [];
    const rootIcon: RootIcon = async (origin) => {
      asked.push(origin);
      return icon;
    };
    return { rootIcon, asked };
  }

  it("takes the icon the site's front page names when the page itself names none and /favicon.ico is empty", async () => {
    const { probe, asked } = fakeProbe({});
    const { rootIcon, asked: roots } = fakeRoot(FRONT);
    assert.equal(await resolveFavicon({ pageIcon: null, stored: WEAK, pageUrl: PAGE }, probe, rootIcon), FRONT);
    assert.deepEqual(roots, ["https://keep.example.com"], "asked for the origin, never the page's own address (it can carry an account id)");
    assert.deepEqual(asked, [WEAK, DIRECT], "Google is not asked once the front page has answered");
  });

  it("works for a link with nothing stored too", async () => {
    const { probe } = fakeProbe({});
    const { rootIcon } = fakeRoot(FRONT);
    assert.equal(await resolveFavicon({ pageIcon: null, stored: null, pageUrl: PAGE }, probe, rootIcon), FRONT);
  });

  it("falls through to Google by address when the front page names nothing", async () => {
    const { probe, asked } = fakeProbe({ [GOOD]: "image" });
    const { rootIcon, asked: roots } = fakeRoot(null);
    assert.equal(await resolveFavicon({ pageIcon: null, stored: WEAK, pageUrl: PAGE }, probe, rootIcon), GOOD);
    assert.equal(roots.length, 1);
    assert.deepEqual(asked, [WEAK, DIRECT, GOOD]);
  });

  it("is not read when an earlier source already has an icon", async () => {
    for (const [label, input, answers] of [
      ["the page's own icon", { pageIcon: "https://example.com/i.png", stored: WEAK }, {}],
      ["a stored icon that is not Google's", { pageIcon: null, stored: "https://example.com/own.png" }, {}],
      ["a stored Google icon that loads", { pageIcon: null, stored: WEAK }, { [WEAK]: "image" }],
      ["the site's own /favicon.ico", { pageIcon: null, stored: WEAK }, { [DIRECT]: "image" }],
    ] as const) {
      const { probe } = fakeProbe(answers as Record<string, ProbeResult>);
      const { rootIcon, asked } = fakeRoot(FRONT);
      await resolveFavicon({ ...input, pageUrl: PAGE }, probe, rootIcon);
      assert.deepEqual(asked, [], `front page read although ${label} was enough`);
    }
  });
});

describe("fetchRootIcon", () => {
  const html = (icon: string) => new Response(`<html><head><link rel="icon" href="${icon}"></head></html>`, { status: 200, headers: { "content-type": "text/html" } });

  it("returns the icon the front page names, resolved against where the page ended up after a redirect", async () => {
    const seen: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      seen.push(url);
      if (url === "https://app.example.com/") return new Response(null, { status: 302, headers: { location: "https://www.example.com/en/product/" } });
      return html("/static/favicon.ico");
    }) as typeof fetch;
    assert.equal(await fetchRootIcon("https://app.example.com"), "https://www.example.com/static/favicon.ico");
    assert.equal(seen[0], "https://app.example.com/");
  });

  it("returns null when the front page names no icon, cannot be reached, or is not a page", async () => {
    globalThis.fetch = (async () => new Response("<html><head><title>x</title></head></html>", { status: 200, headers: { "content-type": "text/html" } })) as typeof fetch;
    assert.equal(await fetchRootIcon("https://app.example.com"), null);
    globalThis.fetch = (async () => {
      throw new Error("socket hang up");
    }) as typeof fetch;
    assert.equal(await fetchRootIcon("https://app.example.com"), null);
    globalThis.fetch = (async () => new Response("x", { status: 200, headers: { "content-type": "image/png" } })) as typeof fetch;
    assert.equal(await fetchRootIcon("https://app.example.com"), null);
  });

  it("refuses an address that is not on the public internet", async () => {
    globalThis.fetch = (async () => {
      throw new Error("must not be fetched");
    }) as typeof fetch;
    assert.equal(await fetchRootIcon("http://localhost"), null);
  });
});

describe("probeImage", () => {
  function net(res: Response | Error) {
    globalThis.fetch = (async () => {
      if (res instanceof Error) throw res;
      return res;
    }) as typeof fetch;
  }

  it("accepts a 200 image", async () => {
    net(new Response("x", { status: 200, headers: { "content-type": "image/png" } }));
    assert.equal(await probeImage("https://example.com/favicon.ico"), "image");
  });
  it("rejects a 200 that is not an image (a soft-404 page)", async () => {
    net(new Response("<html>", { status: 200, headers: { "content-type": "text/html" } }));
    assert.equal(await probeImage("https://example.com/favicon.ico"), "none");
  });
  it("rejects an empty image", async () => {
    net(new Response(null, { status: 200, headers: { "content-type": "image/x-icon", "content-length": "0" } }));
    assert.equal(await probeImage("https://example.com/favicon.ico"), "none");
  });
  it("says none for a 404 (Google answers a default globe with HTTP 404)", async () => {
    net(new Response("x", { status: 404, headers: { "content-type": "image/png" } }));
    assert.equal(await probeImage("https://example.com/favicon.ico"), "none");
  });
  it("says unknown for a server error or a network failure", async () => {
    net(new Response("x", { status: 503 }));
    assert.equal(await probeImage("https://example.com/favicon.ico"), "unknown");
    net(new Error("socket hang up"));
    assert.equal(await probeImage("https://example.com/favicon.ico"), "unknown");
  });
  it("refuses an address that is not on the public internet", async () => {
    net(new Error("must not be fetched"));
    assert.equal(await probeImage("http://localhost/favicon.ico"), "none");
  });
});

describe("backfillWeakFavicons", () => {
  const until = async (ok: () => Promise<boolean>) => {
    for (let i = 0; i < 100; i++) {
      if (await ok()) return;
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.fail("the backfill did not finish");
  };

  it("re-resolves the weak and missing icons and leaves every other row as it was", async () => {
    const st = new MemoryStore();
    await runWithStore(st, async () => {
      await st.insert(T.users, { user_key: "u1" });
      const add = (host: string, favicon_url: string | null) =>
        st.insert<Record<string, unknown>>(T.dials, { user_key: "u1", url: `https://${host}/`, normalized_url: `https://${host}/`, title: host, domain: host, favicon_url });
      const found = await add("found.example.com", "https://www.google.com/s2/favicons?domain=found.example.com&sz=128");
      const missing = await add("missing.example.com", "https://www.google.com/s2/favicons?domain=missing.example.com&sz=128");
      const unsure = await add("unsure.example.com", "https://www.google.com/s2/favicons?domain=unsure.example.com&sz=128");
      const own = await add("own.example.com", "https://own.example.com/icon.png");
      const none = await add("none.example.com", null);
      const works = await add("works.example.com", "https://www.google.com/s2/favicons?domain=works.example.com&sz=128");
      const rooted = await add("rooted.example.com", null); // behind a sign-in; its front page names an icon
      const flaky = await add("flaky.example.com", null); // every check times out

      const probe: Probe = async (url) => {
        if (url.includes("works.example.com")) return "image"; // its stored icon loads fine
        if (url === googleFaviconUrl("found.example.com")) return "image";
        if (url.includes("unsure.example.com") || url.includes("flaky.example.com")) return "unknown";
        return "none";
      };
      const rootIcon: RootIcon = async (origin) => (origin === "https://rooted.example.com" ? "https://static.example.com/rooted.ico" : null);
      assert.equal(await backfillWeakFavicons(probe, rootIcon), 7, "the four weak rows and the three without an icon are looked at");

      const icon = async (row: Record<string, unknown>) => (await st.first<Record<string, unknown>>(T.dials, `ROWID = ${row["id"]}`))?.favicon_url ?? null;
      await until(async () => (await icon(found)) === googleFaviconUrl("found.example.com") && (await icon(missing)) === null && (await icon(rooted)) === "https://static.example.com/rooted.ico");
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(await icon(unsure), "https://www.google.com/s2/favicons?domain=unsure.example.com&sz=128", "a probe that could not tell changes nothing");
      assert.equal(await icon(works), "https://www.google.com/s2/favicons?domain=works.example.com&sz=128", "an icon that still loads is not rewritten");
      assert.equal(await icon(own), "https://own.example.com/icon.png");
      assert.equal(await icon(none), null);
      assert.equal(await icon(flaky), null, "when no check could tell, a letter is not swapped for an icon nobody has seen load");
    });
  });
});
