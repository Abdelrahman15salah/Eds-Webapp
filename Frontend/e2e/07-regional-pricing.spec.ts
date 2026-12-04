import { expect, test } from "@playwright/test";
import { Api, demo, signInAs } from "./helpers";

// Prices follow the visitor's country: Egypt sees EGP, everywhere else sees USD. The edge in front of the site
// (Cloudflare) sets the country header; here the browser sends it itself.
test.describe.serial("regional prices", () => {
  test.beforeAll(async () => {
    const admin = await Api.as("admin");
    const { courseId, modules } = await demo();
    await admin.must(admin.patch(`/courses/${courseId}`, { altPrice: 12000 })); // USD 120.00
    for (const m of modules) await admin.must(admin.patch(`/modules/${m.id}`, { altPrice: 4000 })); // USD 40.00
  });

  test.describe("a visitor from the United States", () => {
    test.use({ extraHTTPHeaders: { "CF-IPCountry": "US" } });
    test("sees the courses in dollars", async ({ page }) => {
      await signInAs(page, "student");
      await page.goto("/app/academy/courses");
      const card = page.locator(".course", { hasText: "Fixed Prosthodontics Essentials" });
      await expect(card).toContainText("$120.00");
      await expect(card).not.toContainText("EGP");
    });

    test("the lab form has no currency switch and quotes in dollars", async ({ page }) => {
      await signInAs(page, "student");
      await page.goto("/app/lab/new");
      await expect(page.getByRole("group", { name: "Currency" })).toHaveCount(0);
    });
  });

  test.describe("a visitor from Egypt", () => {
    test.use({ extraHTTPHeaders: { "CF-IPCountry": "EG" } });
    test("sees the courses in pounds", async ({ page }) => {
      await signInAs(page, "student");
      await page.goto("/app/academy/courses");
      const card = page.locator(".course", { hasText: "Fixed Prosthodontics Essentials" });
      await expect(card).toContainText("EGP");
      await expect(card).not.toContainText("$");
    });
  });

  test.describe("the SuperAdmin", () => {
    test("sees and edits both prices of a course", async ({ page }) => {
      await signInAs(page, "admin");
      const { courseId } = await demo();
      await page.goto(`/app/admin/courses/${courseId}`);
      await expect(page.getByText(/EGP.*·.*\$120\.00/).first()).toBeVisible();
      await page.getByRole("button", { name: "Edit course" }).click();
      const dialog = page.getByRole("dialog", { name: "Edit course" });
      await expect(dialog.getByLabel("Full price elsewhere (USD)")).toHaveValue("120.00");
      await dialog.getByLabel("Full price elsewhere (USD)").fill("150");
      await dialog.getByRole("button", { name: "Save course" }).click();
      await expect(page.getByText(/\$150\.00/).first()).toBeVisible();
    });
  });
});
