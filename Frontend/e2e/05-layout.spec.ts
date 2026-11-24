import { expect, test, type Page } from "@playwright/test";
import { Api, demo, signInAs, type Who } from "./helpers";

// Pages every role can reach, written so each list can grow with the product.
async function pagesFor(who: Who): Promise<string[]> {
  const { courseId, modules, studentId } = await demo();
  const api = await Api.as(who);
  const common = ["/app", "/app/notifications", "/app/account"];
  let list: string[] = [];
  if (who === "student") {
    const assignments = (await api.must(api.get(`/modules/${modules[0].id}/assignments`))).assignments as { id: string }[];
    list = [
      "/app/academy", "/app/academy/courses", `/app/academy/courses/${courseId}`, "/app/academy/cart", "/app/academy/orders", "/app/academy/learning",
      `/app/academy/learning/${courseId}`, `/app/academy/learning/${courseId}/${modules[0].id}`, "/app/academy/sessions", "/app/academy/assignments",
      ...assignments.map((a) => `/app/academy/assignments/${a.id}`), "/app/academy/certificates", "/app/lab", "/app/lab/new", "/app/lab/cases", "/app/lab/address",
    ];
    const cases = (await api.must(api.get("/lab/cases?limit=1"))).cases as { id: string }[];
    if (cases[0]) list.push(`/app/lab/cases/${cases[0].id}`);
  } else if (who === "instructor") {
    list = ["/app/academy", "/app/academy/teaching", `/app/academy/teaching/${modules[0].id}`, "/app/academy/grading", `/app/academy/students/${studentId}`];
  } else if (who === "designer") {
    list = ["/app/lab", "/app/lab/assigned"];
    const cases = (await api.must(api.get("/lab/cases?scope=all&limit=1"))).cases as { id: string }[];
    if (cases[0]) list.push(`/app/lab/assigned/${cases[0].id}`);
  } else if (who === "admin") {
    list = [
      "/app/admin", "/app/admin/users", "/app/admin/courses", `/app/admin/courses/${courseId}`, "/app/admin/orders", "/app/admin/certificates",
      "/app/admin/lab-cases", "/app/admin/lab-prices", "/app/admin/payments", "/app/admin/settings", "/app/admin/audit", `/app/academy/students/${studentId}`,
    ];
    const cases = (await api.must(api.get("/lab/cases?scope=all&limit=1"))).cases as { id: string }[];
    if (cases[0]) list.push(`/app/admin/lab-cases/${cases[0].id}`);
  }
  await api.dispose();
  return [...common, ...list];
}

const settled = async (page: Page) => {
  await expect(page.locator("main")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(700); // let the entrance animation finish
};

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  for (const who of ["student", "instructor", "designer", "admin"] as const) {
    test(`${who}: no page is wider than the screen`, async ({ page }) => {
      await signInAs(page, who);
      const wide: string[] = [];
      for (const url of await pagesFor(who)) {
        await page.goto(url);
        await settled(page);
        const { scroll, width } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: window.innerWidth }));
        if (scroll > width + 1) wide.push(`${url} (${scroll}px on a ${width}px screen)`);
      }
      expect(wide, "pages that need sideways scrolling").toEqual([]);
    });
  }

  test("the menu opens, shows the pages and closes again", async ({ page }) => {
    await signInAs(page, "student");
    await page.goto("/app/academy");
    const open = page.getByRole("button", { name: "Open the menu" });
    await expect(open).toHaveAttribute("aria-expanded", "false");
    await open.click();
    await expect(page.getByRole("button", { name: "Close the menu" })).toHaveAttribute("aria-expanded", "true");
    await page.getByRole("link", { name: "Courses", exact: true }).click();
    await expect(page).toHaveURL(/\/app\/academy\/courses$/);
  });
});

test.describe("basics every page must get right", () => {
  for (const who of ["student", "admin"] as const) {
    test(`${who}: one main area, one top heading, skip link first`, async ({ page }) => {
      await signInAs(page, who);
      const problems: string[] = [];
      for (const url of await pagesFor(who)) {
        await page.goto(url);
        await settled(page);
        const r = await page.evaluate(() => ({
          mains: document.querySelectorAll("main").length,
          h1: document.querySelectorAll("h1").length,
          lang: document.documentElement.lang,
          unnamed: [...document.querySelectorAll("button, a[href]")].filter((e) => !(e.getAttribute("aria-label") || e.textContent?.trim() || e.getAttribute("title"))).length,
          unlabelled: [...document.querySelectorAll("input:not([type=hidden]):not([type=file]), select, textarea")].filter((i) => !((i as HTMLInputElement).labels?.length || i.getAttribute("aria-label") || i.closest("label"))).length,
        }));
        if (r.mains !== 1) problems.push(`${url}: ${r.mains} main areas`);
        if (r.h1 !== 1) problems.push(`${url}: ${r.h1} top headings`);
        if (!r.lang) problems.push(`${url}: no page language`);
        if (r.unnamed) problems.push(`${url}: ${r.unnamed} buttons or links without a name`);
        if (r.unlabelled) problems.push(`${url}: ${r.unlabelled} fields without a label`);
        await page.keyboard.press("Tab");
        const first = await page.evaluate(() => document.activeElement?.textContent?.trim());
        if (first !== "Skip to the content") problems.push(`${url}: the first Tab stop is "${first}", not the skip link`);
      }
      expect(problems).toEqual([]);
    });
  }

  test("small text is readable against the dark background", async ({ page }) => {
    await page.goto("/signin");
    const ratio = await page.evaluate(() => {
      const probe = document.createElement("p");
      probe.className = "hint";
      document.body.appendChild(probe);
      const parse = (s: string) => s.match(/\d+(\.\d+)?/g)!.map(Number);
      const lum = (c: number[]) => {
        const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
        return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
      };
      const fg = lum(parse(getComputedStyle(probe).color));
      const bg = lum(parse(getComputedStyle(document.body).backgroundColor));
      probe.remove();
      return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
    });
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });

  test("a dialog keeps the keyboard inside it, Escape closes it and focus goes back", async ({ page }) => {
    await signInAs(page, "admin");
    await page.goto("/app/admin/courses");
    const opener = page.getByRole("button", { name: "New course" });
    await opener.focus();
    await opener.press("Enter");
    const dialog = page.getByRole("dialog", { name: "New course" });
    await expect(dialog).toBeVisible();
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press("Tab");
      expect(await dialog.evaluate((d) => d.contains(document.activeElement)), `Tab ${i + 1} stayed inside`).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

  test("pages are sent with security headers and do not announce what they run on", async ({ request }) => {
    const res = await request.get("/signin");
    const h = res.headers();
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["referrer-policy"]).toBeTruthy();
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(h["x-powered-by"]).toBeUndefined();
  });
});

test.describe("motion", () => {
  test("the background field follows the pointer", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("canvas.fx-canvas")).toBeVisible();
    await page.mouse.move(200, 200);
    await page.mouse.move(640, 300, { steps: 25 });
    await page.waitForTimeout(500);
    const mx = await page.evaluate(() => Number(getComputedStyle(document.documentElement).getPropertyValue("--mx")));
    expect(mx).toBeGreaterThan(-0.9);
    expect(Math.abs(mx)).toBeLessThan(0.6); // 640px of a 1280px window is about the middle
    const glow = await page.evaluate(() => {
      const c = document.querySelector("canvas.fx-canvas") as HTMLCanvasElement;
      const x = c.getContext("2d")!;
      const k = c.width / window.innerWidth;
      return { near: x.getImageData(640 * k, 300 * k, 1, 1).data[3], far: x.getImageData(20 * k, 780 * k, 1, 1).data[3] };
    });
    expect(glow.near).toBeGreaterThan(glow.far);
  });

  test("with reduced motion asked for, nothing loops and nothing stays hidden", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await page.waitForTimeout(800);
    expect(await page.locator("canvas.fx-canvas").evaluate((c) => getComputedStyle(c).display)).toBe("none");
    const looping = await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations === Infinity).length);
    expect(looping).toBe(0);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(300);
    const hidden = await page.evaluate(() => [...document.querySelectorAll("[data-reveal]")].filter((e) => getComputedStyle(e).opacity === "0").length);
    expect(hidden).toBe(0);
  });
});
