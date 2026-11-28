import { expect, test } from "@playwright/test";
import { demo, signInAs } from "./helpers";

const STL = Buffer.from("solid crown\nfacet normal 0 0 1\nendfacet\nendsolid crown\n");

// One student, one story: browse, buy, pay, learn, take a quiz, hand in dental work, get a certificate.
test.describe.serial("a student's journey", () => {
  test.beforeEach(async ({ page }) => {
    await signInAs(page, "student");
  });

  test("browses the catalog and opens a course", async ({ page }) => {
    await page.goto("/app/academy/courses");
    await expect(page.getByRole("heading", { name: "Courses", level: 2 })).toBeVisible();
    await page.getByRole("link", { name: /Fixed Prosthodontics Essentials/ }).click();
    await expect(page.getByRole("heading", { name: "Fixed Prosthodontics Essentials", level: 2 })).toBeVisible();
    await expect(page.getByText("Tooth preparation")).toBeVisible();
    await expect(page.getByText("Impressions and temporaries")).toBeVisible();
  });

  test("buys the whole course and pays (test mode)", async ({ page }) => {
    const { courseId } = await demo();
    await page.goto(`/app/academy/courses/${courseId}`);
    await page.getByRole("button", { name: "Add the full course" }).click();
    await expect(page.getByText("In your cart")).toBeVisible();

    await page.goto("/app/academy/cart");
    await expect(page.getByText("Fixed Prosthodontics Essentials")).toBeVisible();
    await page.getByRole("button", { name: "Place order and pay" }).click();

    await expect(page).toHaveURL(/\/app\/academy\/orders\/[0-9a-f]{24}$/);
    await page.getByRole("button", { name: /^Card/ }).click();
    await page.getByRole("button", { name: "Simulate: paid" }).click();
    await expect(page.getByText(/Your access is open/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Start learning" })).toBeVisible();
  });

  test("the paid order shows in My Orders and the whole course is open", async ({ page }) => {
    await page.goto("/app/academy/orders");
    await expect(page.getByText(/ORD-/).first()).toBeVisible();
    const { courseId, modules } = await demo();
    await page.goto(`/app/academy/learning/${courseId}`);
    for (const m of modules) await expect(page.getByRole("link", { name: new RegExp(m.title) })).toBeVisible();
  });

  test("reads a view-only document", async ({ page }) => {
    const { courseId, modules } = await demo();
    await page.goto(`/app/academy/learning/${courseId}/${modules[0].id}`);
    await page.getByRole("button", { name: "Read" }).click();
    const dialog = page.getByRole("dialog", { name: "Preparation guide" });
    await expect(dialog.getByText(/view-only/i)).toBeVisible();
    await expect(dialog.getByRole("img", { name: /Page 1 of 3/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });

  test("sees the live session and can join it", async ({ page }) => {
    await page.goto("/app/academy/sessions");
    await expect(page.getByRole("main").getByText("Live: preparation Q&A")).toBeVisible(); // the side panel lists it too
    await expect(page.getByRole("link", { name: "Join" })).toHaveAttribute("href", /meet\.example\.com/);
  });

  test("passes the quiz and sees the score straight away", async ({ page }) => {
    await page.goto("/app/academy/assignments");
    await page.getByRole("link", { name: /Preparation quiz/ }).click();
    await expect(page.getByRole("heading", { name: "Preparation quiz", level: 2 })).toBeVisible();
    await page.getByLabel("1.5 to 2 mm").check();
    await page.getByLabel("Rounded shoulder").check();
    await page.getByRole("button", { name: "Hand in" }).click();
    await expect(page.getByText("You passed with 100/100.")).toBeVisible();
    await expect(page.getByText("Review of your last attempt")).toBeVisible();
  });

  test("hands in dental case work with a file", async ({ page }) => {
    await page.goto("/app/academy/assignments");
    await page.getByRole("link", { name: /Prepare a molar/ }).click();
    await page.getByRole("button", { name: /Start attempt 1/ }).click();
    await page.locator("input[type=file]").setInputFiles({ name: "crown.stl", mimeType: "model/stl", buffer: STL });
    await expect(page.getByText("crown.stl")).toBeVisible();
    await expect(page.getByText(/uploading|not uploaded/)).toHaveCount(0);
    await page.getByRole("button", { name: "Hand in" }).click();
    await expect(page.getByText(/Handed in/)).toBeVisible();
    await expect(page.getByText(/Your instructor will grade it/)).toBeVisible();
  });

  test("has a certificate that can be downloaded and verified by anyone", async ({ page, request }) => {
    await page.goto("/app/academy/certificates");
    const card = page.locator(".cert").first();
    await expect(card).toContainText("Fixed Prosthodontics Essentials");
    await expect(card).toContainText("Bronze");

    const pdf = await page.request.get((await card.getByRole("link", { name: /PDF/ }).getAttribute("href"))!);
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()["content-type"]).toContain("application/pdf");

    const code = (await card.textContent())!.match(/EDS-[A-Z0-9]{5}-[A-Z0-9]{5}/)![0];
    // a stranger with no account: the public page and the public API both confirm it
    expect((await request.get(`/certificates/verify/${code}`)).ok()).toBeTruthy();
    await page.context().clearCookies();
    await page.goto(`/verify/${code}`);
    await expect(page.getByText("This certificate is genuine")).toBeVisible();
    await expect(page.getByText("Student", { exact: false }).first()).toBeVisible();
  });

  test("cannot open a page of someone else's order", async ({ page }) => {
    await page.goto("/app/academy/orders/000000000000000000000000");
    await expect(page.getByText(/could not find this order/i)).toBeVisible();
  });
});
