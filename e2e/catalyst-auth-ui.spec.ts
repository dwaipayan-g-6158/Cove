import { expect, test, type Page } from "@playwright/test";

/**
 * The embedded Zoho sign-in / reset form must read as part of Cove's card (Phase 1 of the login redesign).
 * Anonymous only: it looks an address up (the email step) but never signs in, so it spends no sign-in attempts.
 * Checked in light, dark and at 390px: one "Forgot password?" per step, Geist actually loaded inside the frame, the frame's button
 * wearing the host's --primary, dark mode reaching into the frame, no dead space under the last control, no sideways overflow.
 */
const EMAIL = "dwaipayan.g@zohotest.com";
const MAX_GAP = 24;

interface FrameProbe { forgots: number; lastBottom: number; geist: boolean; btn: string | null; scheme: string; changeShown: boolean }

function frameOf(page: Page) {
  const f = page.frames().find((x) => x !== page.mainFrame());
  if (!f) throw new Error("no sign-in frame");
  return f;
}

/** Runs inside Zoho's frame. "Shown" ignores Zoho's zero-height clipped wrappers (#password_container.zeroheight). */
async function probeFrame(page: Page): Promise<FrameProbe> {
  return frameOf(page).evaluate(() => {
    const shown = (e: Element) => {
      const r = e.getBoundingClientRect();
      const cs = getComputedStyle(e);
      return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.opacity !== "0" && !e.closest(".zeroheight");
    };
    const all = [...document.querySelectorAll("a, span, button, input, label, div")].filter(shown);
    const leaves = all.filter((e) => e.children.length === 0 && (e.textContent ?? "").trim());
    const controls = all.filter((e) => ["INPUT", "BUTTON"].includes(e.tagName)).concat(leaves);
    const btn = document.querySelector("#nextbtn");
    return {
      forgots: leaves.filter((e) => /forgot password/i.test(e.textContent ?? "")).length,
      lastBottom: Math.max(0, ...controls.map((e) => e.getBoundingClientRect().bottom + scrollY)),
      geist: [...document.fonts].some((f) => f.family.replace(/["']/g, "") === "Geist" && f.status === "loaded"),
      btn: btn ? getComputedStyle(btn).backgroundColor : null,
      scheme: getComputedStyle(document.documentElement).colorScheme,
      changeShown: leaves.some((e) => /^change$/i.test((e.textContent ?? "").trim())),
    };
  });
}

/** Host side: the card title, the frame's height, --primary resolved to a colour, dark flag and sideways overflow. */
async function probeHost(page: Page) {
  return page.evaluate(() => {
    const t = document.createElement("i");
    t.style.color = "hsl(var(--primary))";
    document.body.appendChild(t);
    const primary = getComputedStyle(t).color;
    t.remove();
    return {
      h1: document.querySelector("h1")?.textContent ?? "",
      iframeH: document.querySelector("iframe")?.offsetHeight ?? 0,
      primary,
      dark: document.documentElement.classList.contains("dark"),
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });
}

async function openEmailStep(page: Page) {
  await page.goto("/sign-in");
  await page.frameLocator("iframe").locator("#login_id").waitFor({ timeout: 30_000 });
  await expect(page.locator("h1")).toHaveText("Welcome back");
}

/**
 * Zoho answers a burst of automated address lookups with its own CAPTCHA (the card then reads "Quick security check").
 * That is a rate limit, not a Cove fault: check that screen is tidy too, then skip the rest rather than fail.
 */
async function toPasswordStep(page: Page) {
  const f = page.frameLocator("iframe");
  await f.locator("#login_id").fill(EMAIL);
  await f.locator("#nextbtn").click();
  await expect(page.locator("h1")).toHaveText(/Enter your password|Quick security check/, { timeout: 20_000 });
  if ((await page.locator("h1").textContent()) === "Quick security check") {
    await expectTidy(page);
    test.skip(true, "Zoho showed its CAPTCHA after repeated automated lookups from this address; re-run after a few minutes");
  }
  await f.locator("#password").waitFor();
}

/** Settles the 250 ms sizer, then asserts what every step must satisfy. */
async function expectTidy(page: Page, opts: { dark?: boolean } = {}) {
  await page.mouse.move(0, 0); // a click leaves the pointer over the next button, whose hover colour is intentionally different
  await expect.poll(async () => (await probeFrame(page)).geist, { message: "Geist loaded inside the frame", timeout: 15_000 }).toBe(true);
  await expect.poll(async () => {
    const [h, f] = [await probeHost(page), await probeFrame(page)];
    return h.iframeH - f.lastBottom;
  }, { message: `frame gap under the last control stays within ${MAX_GAP}px`, timeout: 10_000 }).toBeLessThanOrEqual(MAX_GAP);
  const [h, f] = [await probeHost(page), await probeFrame(page)];
  expect(f.forgots, "visible 'Forgot password?' links in the frame").toBeLessThanOrEqual(1);
  // Polled: the button eases between its hover and resting colours over 150ms.
  await expect.poll(async () => (await probeFrame(page)).btn, { message: "frame button wears the host --primary", timeout: 5_000 }).toBe(h.primary);
  expect(h.overflowX, "no sideways scroll on the page").toBe(false);
  if (opts.dark) {
    expect(h.dark).toBe(true);
    expect(f.scheme, "dark mode reaches into the frame").toBe("dark");
  }
  // Cove's own footer must not offer a third reset link next to Zoho's.
  await expect(page.getByTestId("link-reset-password")).toHaveCount(0);
}

test.describe("sign-in card (light, desktop)", () => {
  test("email, password and forgot steps are tidy", async ({ page }) => {
    await openEmailStep(page);
    await expect(page.getByTestId("button-open-join")).toBeVisible();
    await expectTidy(page);

    await toPasswordStep(page);
    await expect(page.getByTestId("button-open-join"), "Join is for the first step only").toHaveCount(0);
    await expectTidy(page);
    expect((await probeFrame(page)).forgots, "exactly one Forgot password? on the password step").toBe(1);

    await frameOf(page).getByText("Forgot Password?").locator("visible=true").first().click();
    await expect(page.locator("h1")).toHaveText(/Quick security check|Check your email|Reset your password/, { timeout: 20_000 });
    await expectTidy(page);
    expect((await probeFrame(page)).forgots, "no Forgot link inside the reset flow").toBe(0);
  });

  test("/recover with no address has no empty Change box", async ({ page }) => {
    await page.goto("/recover");
    await page.frameLocator("iframe").locator("#login_id").waitFor({ timeout: 30_000 });
    await expect(page.locator("h1")).toHaveText("Reset your password");
    expect((await probeFrame(page)).changeShown).toBe(false);
    await expectTidy(page);
  });
});

/**
 * Steady and never white. The box around Zoho's frame owns the height (the SDK swaps in a fresh iframe on every step it navigates, which collapsed an
 * auto-sized card), the card's top is anchored, and the frame stays invisible until Cove's sheet is on it (Zoho's own form is white).
 */
test.describe("sign-in card (steady)", () => {
  test("the logo and title do not move when the step changes", async ({ page }) => {
    await openEmailStep(page);
    const headingY = () => page.locator("h1").evaluate((e) => Math.round(e.getBoundingClientRect().top));
    const y0 = await headingY();
    await toPasswordStep(page);
    expect(await headingY(), "email to password").toBe(y0);
    await frameOf(page).getByText("Forgot Password?").locator("visible=true").first().click();
    await expect(page.locator("h1")).toHaveText(/Quick security check|Check your email|Reset your password/, { timeout: 20_000 });
    expect(await headingY(), "password to reset").toBe(y0);
  });

  test.describe("dark", () => {
    test.use({ colorScheme: "dark" });
    test("the frame is never visible before Cove's sheet and colours are on it, on load or on a new step", async ({ page }) => {
      await page.addInitScript(() => {
        const w = window as unknown as { __bad: string[] };
        w.__bad = [];
        const loop = () => {
          const f = document.querySelector("iframe");
          if (f && Number(getComputedStyle(f).opacity) > 0.02) {
            try {
              const cs = getComputedStyle(f.contentDocument!.documentElement);
              if (!cs.getPropertyValue("--cove-sheet").trim()) w.__bad.push("no sheet");
              else if (cs.colorScheme !== "dark") w.__bad.push("scheme " + cs.colorScheme);
            } catch { /* a cross-origin hop is shown as it is */ }
          }
          requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
      });
      await openEmailStep(page);
      await page.reload();
      await page.frameLocator("iframe").locator("#login_id").waitFor({ timeout: 30_000 });
      // The SDK swaps in a fresh iframe when a step navigates; that one must stay hidden until it is Cove's too. No address is sent, so no lookup is spent.
      await frameOf(page).getByText("Forgot Password?").locator("visible=true").first().click();
      await expect(page.locator("h1")).toHaveText("Reset your password", { timeout: 20_000 });
      await page.waitForTimeout(800);
      expect(await page.evaluate(() => (window as unknown as { __bad: string[] }).__bad)).toEqual([]);
    });
  });
});

/**
 * An address that was invited but never confirmed: Zoho answers the lookup with show_setpassword and draws "You have not set a password for
 * this account. Set password now." It drew that banner 47px ABOVE a clipped frame (a 14px sliver), and its link posts a bare form that comes
 * back unstyled. Only that one flag of the REAL reply is patched, so the real frame draws its real banner. Nothing is signed in, and the
 * test stops at Cove's reset page before any CAPTCHA is answered, so nothing is mailed.
 */
test.describe("sign-in card (address with no password yet)", () => {
  async function toBanner(page: Page) {
    await page.route("**/signin/v2/lookup/**", async (route) => {
      const res = await route.fetch();
      const body = (await res.json().catch(() => null)) as { lookup?: { show_setpassword?: boolean } } | null;
      if (!body?.lookup) return route.fulfill({ response: res });
      body.lookup.show_setpassword = true;
      await route.fulfill({ response: res, json: body });
    });
    await openEmailStep(page);
    const f = page.frameLocator("iframe");
    await f.locator("#login_id").fill(EMAIL);
    await f.locator("#nextbtn").click();
    const banner = f.locator(".nopassword_container");
    await expect(banner.or(page.locator("h1", { hasText: "Quick security check" }))).toBeVisible({ timeout: 20_000 });
    if (!(await banner.isVisible())) test.skip(true, "Zoho showed its CAPTCHA after repeated automated lookups from this address; re-run after a few minutes");
    return { f, banner };
  }

  test("the banner is inside the card and its link opens Cove's own reset page", async ({ page }) => {
    const { banner } = await toBanner(page);
    // The box around the frame eases to its new height, so the check waits for the settled layout instead of the first frame the banner shows in.
    const edges = async () => {
      const [frame, box] = [await page.locator("iframe").boundingBox(), await banner.boundingBox()];
      return { above: frame!.y - box!.y, below: box!.y + box!.height - (frame!.y + frame!.height) };
    };
    await expect.poll(async () => (await edges()).above, { message: "banner is not above the frame" }).toBeLessThanOrEqual(0);
    await expect.poll(async () => (await edges()).below, { message: "banner is not below the frame" }).toBeLessThanOrEqual(1);
    await banner.locator(".goToForgotPassword").click(); // a real click: it must be reachable, not clipped
    await expect(page).toHaveURL(new RegExp(`/recover#login=${encodeURIComponent(EMAIL.toLowerCase())}$`));
    await expect(page.locator("h1")).toHaveText(/Quick security check|Reset your password|Check your email/, { timeout: 20_000 });
    await expectTidy(page); // Zoho's own target would have come back unstyled
  });

  test("Change hides the banner and the frame gives the room back", async ({ page }) => {
    const { f, banner } = await toBanner(page);
    const taller = await page.locator("iframe").evaluate((e) => e.getBoundingClientRect().height);
    await f.getByText("Change", { exact: true }).locator("visible=true").first().click();
    await expect(banner).toBeHidden();
    await expect.poll(() => page.locator("iframe").evaluate((e) => e.getBoundingClientRect().height)).toBeLessThan(taller);
  });
});

test.describe("sign-in card (dark)", () => {
  test.use({ colorScheme: "dark" });
  test("follows dark mode into the frame", async ({ page }) => {
    await openEmailStep(page);
    await toPasswordStep(page);
    await expectTidy(page, { dark: true });
  });
});

test.describe("sign-in card (390px)", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test("fits a phone without sideways scroll", async ({ page }) => {
    await openEmailStep(page);
    await toPasswordStep(page);
    await expectTidy(page);
  });
});
