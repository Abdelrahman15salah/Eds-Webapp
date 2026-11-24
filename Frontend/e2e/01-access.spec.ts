import { expect, test } from "@playwright/test";
import { Api, PASSWORD, USERS, demo, signInAs } from "./helpers";

test.describe("getting in", () => {
  test("the public page explains the site and leads to sign up", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Digital dentistry");
    await page.getByRole("link", { name: /create an account/i }).first().click();
    await expect(page).toHaveURL(/\/signup$/);
  });

  test("a signed-out visitor is sent to sign in, then back to the page they wanted", async ({ page }) => {
    await page.goto("/app/academy/courses");
    await expect(page).toHaveURL(/\/signin\?next=/);
    await page.getByLabel("Email").fill(USERS.student);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/app/);
  });

  test("a wrong password is refused with a message", async ({ page }) => {
    await page.goto("/signin");
    await page.getByLabel("Email").fill(USERS.student);
    await page.getByLabel("Password").fill("not-the-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page).toHaveURL(/\/signin/);
  });

  test("signing up asks the person to confirm their email", async ({ page }) => {
    await page.goto("/signup");
    const email = `new.${Date.now()}@example.com`;
    await page.getByLabel("Full name").fill("Nadia New");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByLabel("Confirm password").fill(PASSWORD);
    await page.getByRole("button", { name: /create account/i }).click();
    await expect(page.getByRole("heading", { name: /check your email/i })).toBeVisible();
    await expect(page.getByText(email)).toBeVisible();
  });

  test("an account that never confirmed its email cannot sign in", async ({ page }) => {
    const email = `unverified.${Date.now()}@example.com`;
    const res = await page.request.post("/auth/register", { data: { name: "Una Verified", email, password: PASSWORD } });
    expect(res.ok()).toBeTruthy();
    await page.goto("/signin");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page).toHaveURL(/\/signin/);
  });

  test("signing out ends the session", async ({ page }) => {
    await signInAs(page, "student");
    await page.goto("/app");
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto("/app/academy");
    await expect(page).toHaveURL(/\/signin/);
  });
});

test.describe("who sees what", () => {
  test("a student gets Academy and Lab but no Admin area", async ({ page }) => {
    await signInAs(page, "student");
    await page.goto("/app/academy");
    const switcher = page.getByRole("navigation", { name: "Choose an area" });
    await expect(switcher.getByRole("link", { name: "Academy" })).toBeVisible();
    await expect(switcher.getByRole("link", { name: "Lab" })).toBeVisible();
    await expect(switcher.getByRole("link", { name: "Admin" })).toHaveCount(0);
  });

  test("the SuperAdmin also gets the Admin area", async ({ page }) => {
    await signInAs(page, "admin");
    await page.goto("/app/admin");
    await expect(page.getByRole("navigation", { name: "Choose an area" }).getByRole("link", { name: "Admin" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Courses & Modules" })).toBeVisible();
  });

  test("an instructor sees teaching tools, a student does not", async ({ page }) => {
    await signInAs(page, "instructor");
    await page.goto("/app/academy");
    await expect(page.getByRole("link", { name: "My Modules" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Grading" })).toBeVisible();
    await signInAs(page, "student");
    await page.goto("/app/academy");
    await expect(page.getByRole("link", { name: "My Modules" })).toHaveCount(0);
  });
});

test.describe("the server says no to the wrong person", () => {
  test("students cannot reach admin or teaching data", async () => {
    const s = await Api.as("student");
    for (const path of ["/users", "/enrollments", "/certificates", "/modules", "/submissions", "/payments", "/lab/staff"]) {
      expect((await s.get(path)).status, path).toBe(403);
    }
    await s.dispose();
  });

  test("an instructor cannot see a student who is not in their modules", async ({ request }) => {
    const { studentId } = await demo();
    const email = `stranger.${Date.now()}@example.com`;
    expect((await request.post("/auth/register", { data: { name: "Sam Stranger", email, password: PASSWORD } })).ok()).toBeTruthy();
    const admin = await Api.as("admin");
    const stranger = (await admin.must(admin.get(`/users?search=${encodeURIComponent(email)}`))).users[0];
    await admin.dispose();

    const ivy = await Api.as("instructor");
    expect((await ivy.get(`/students/${studentId}`)).status).toBe(200); // owns one of Ivy's modules
    expect((await ivy.get(`/students/${stranger.id}`)).status).toBe(404); // owns nothing of Ivy's
    await ivy.dispose();
  });
});
