import { expect, test, type Page } from "@playwright/test";
import { demo, signInAs } from "./helpers";

const theme = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme);

// Contrast of the text of every element matching a selector against the page background (WCAG ratio).
const contrastOf = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    const parse = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number);
    const lum = (c: number[]) => {
      const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    const bgOf = (el: Element) => {
      for (let e: Element | null = el; e; e = e.parentElement) {
        const b = parse(getComputedStyle(e).backgroundColor);
        if (b.length >= 3 && (b[3] ?? 1) > 0.9) return b;
      }
      return parse(getComputedStyle(document.body).backgroundColor);
    };
    const worst: { sel: string; text: string; ratio: number }[] = [];
    for (const el of document.querySelectorAll(sel)) {
      if (!(el.textContent ?? "").trim() || el.getBoundingClientRect().width === 0) continue;
      const fg = parse(getComputedStyle(el).color);
      const a = fg[3] ?? 1;
      const bg = bgOf(el);
      const mixed = fg.slice(0, 3).map((v, i) => v * a + bg[i] * (1 - a));
      const L1 = lum(mixed);
      const L2 = lum(bg);
      worst.push({ sel, text: (el.textContent ?? "").trim().slice(0, 30), ratio: (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05) });
    }
    return worst.sort((a, b) => a.ratio - b.ratio)[0] ?? null;
  }, selector);

test.describe("light and dark mode", () => {
  test("follows the device setting until the visitor chooses", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    expect(await theme(page)).toBe("light");
    await page.emulateMedia({ colorScheme: "dark" });
    await expect.poll(() => theme(page)).toBe("dark");
  });

  test("the toggle switches the whole page and the choice is remembered", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await signInAs(page, "student");
    await page.goto("/app/academy");
    expect(await theme(page)).toBe("dark");
    const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);

    await page.getByRole("button", { name: "Switch to light mode" }).click();
    expect(await theme(page)).toBe("light");
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).not.toBe(darkBg);
    await expect(page.getByRole("button", { name: "Switch to dark mode" })).toBeVisible();

    await page.reload();
    expect(await theme(page)).toBe("light"); // remembered, even though the device says dark

    await page.getByRole("button", { name: "Switch to dark mode" }).click();
    expect(await theme(page)).toBe("dark");
  });

  test("a saved choice is applied before anything is drawn (no flash of the wrong theme)", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.addInitScript(() => {
      try {
        localStorage.setItem("eds.theme", "light");
      } catch {}
      document.addEventListener("DOMContentLoaded", () => {
        (window as unknown as { __first: string | undefined }).__first = document.documentElement.dataset.theme;
      });
    });
    await page.goto("/");
    expect(await page.evaluate(() => (window as unknown as { __first: string }).__first)).toBe("light");
  });

  for (const mode of ["dark", "light"] as const) {
    test(`${mode}: small and muted text stays readable`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: mode });
      await signInAs(page, "student");
      await page.goto("/app/academy");
      await expect(page.locator("main")).toBeVisible();
      await page.waitForTimeout(900);
      for (const sel of [".hint", ".muted", ".page-head p", ".eyebrow", ".stat small", ".stat span", ".rail-list small", ".rail-head a", ".nav a"]) {
        const w = await contrastOf(page, sel);
        if (w) expect(w.ratio, `${mode} mode: "${w.text}" (${sel})`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }

  test("the logo is darkened to bronze on a light page and left bright on a dark one", async ({ page }) => {
    const filterOf = () => page.locator("img.logo").first().evaluate((el) => getComputedStyle(el).filter);
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    await expect(page.locator("img.logo").first()).toBeVisible();
    expect(await filterOf()).not.toBe("none");
    await page.emulateMedia({ colorScheme: "dark" });
    await expect.poll(filterOf).toBe("none");
  });
});

test.describe("using the room on a wide screen", () => {
  test("a wide screen gets a side panel with what needs you; a narrow one does not", async ({ page }) => {
    await signInAs(page, "student");
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto("/app/academy");
    const rail = page.getByRole("complementary", { name: "At a glance" });
    await expect(rail).toBeVisible();
    await expect(rail.getByText("Notifications")).toBeVisible();
    await expect(rail.getByText("Up next")).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(rail).toBeHidden();
  });

  test("the side panel follows the area and the role", async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await signInAs(page, "admin");
    await page.goto("/app/admin");
    await expect(page.getByRole("complementary", { name: "At a glance" }).getByText("Needs your attention")).toBeVisible();
    await signInAs(page, "instructor");
    await page.goto("/app/academy");
    await expect(page.getByRole("complementary", { name: "At a glance" }).getByText("To grade")).toBeVisible();
    await signInAs(page, "designer");
    await page.goto("/app/lab");
    await expect(page.getByRole("complementary", { name: "At a glance" }).getByText("Assigned to you")).toBeVisible();
  });

  test("the overview shows numbers and the courses you own, not just shortcuts", async ({ page }) => {
    await signInAs(page, "student");
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto("/app/academy");
    await expect(page.getByText("Courses you own")).toBeVisible();
    await expect(page.getByText("Continue learning")).toBeVisible();
    await expect(page.locator(".course").first()).toBeVisible();
  });

  test("a module shows materials, sessions and assignments side by side on a wide page, as tabs on a narrow one", async ({ page }) => {
    const { courseId, modules } = await demo();
    await signInAs(page, "student");
    const url = `/app/academy/learning/${courseId}/${modules[0].id}`;

    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(url);
    await expect(page.locator(".mcol").first()).toBeVisible();
    await page.waitForTimeout(800);
    const boxes = await page.locator(".mcol").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { left: Math.round(r.left), top: Math.round(r.top), shown: r.width > 0 }; }));
    expect(boxes).toHaveLength(3);
    expect(boxes.every((b) => b.shown)).toBe(true);
    expect(new Set(boxes.map((b) => b.top)).size).toBe(1); // one row
    expect(new Set(boxes.map((b) => b.left)).size).toBe(3); // three columns
    await expect(page.getByRole("group", { name: "Module sections" })).toBeHidden();

    await page.setViewportSize({ width: 900, height: 900 });
    await expect(page.getByRole("group", { name: "Module sections" })).toBeVisible();
    expect(await page.locator(".mcol:visible").count()).toBe(1); // just the chosen tab
  });

  test("lists of short rows use two columns when there is room", async ({ page }) => {
    await signInAs(page, "student");
    await page.setViewportSize({ width: 1920, height: 1080 });
    const { courseId, modules } = await demo();
    await page.goto(`/app/academy/learning/${courseId}`);
    await expect(page.locator(".list > .mod").first()).toBeVisible();
    await page.waitForTimeout(800);
    expect(modules.length).toBeGreaterThan(1);
    const lefts = await page.locator(".list > .mod").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
    expect(new Set(lefts).size).toBeGreaterThan(1);
  });
});
