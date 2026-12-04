import { expect, test, type Page } from "@playwright/test";
import { Api, demo, signInAs } from "./helpers";

const tab = (page: Page, name: string | RegExp) => page.getByRole("group", { name: "Sections" }).getByRole("button", { name });

// What the instructor and the SuperAdmin do. These run after the student's journey, so the demo student already
// owns the course, has a certificate and has handed in dental work waiting to be graded.
test.describe.serial("an instructor", () => {
  test.beforeEach(async ({ page }) => {
    await signInAs(page, "instructor");
  });

  test("sees the modules they teach and opens one", async ({ page }) => {
    await page.goto("/app/academy/teaching");
    await expect(page.getByRole("heading", { name: "My modules", level: 2 })).toBeVisible();
    await page.getByRole("link", { name: /Tooth preparation/ }).click();
    await expect(page.getByRole("heading", { name: "Tooth preparation", level: 2 })).toBeVisible();
    await expect(page.getByText("Preparation guide")).toBeVisible();
  });

  test("uploads a video", async ({ page }) => {
    const { modules } = await demo();
    await page.goto(`/app/academy/teaching/${modules[0].id}`);
    await page.getByRole("button", { name: "Add material" }).click();
    await page.locator("input[type=file]").setInputFiles({ name: "lecture.mp4", mimeType: "video/mp4", buffer: Buffer.alloc(2 * 1024 * 1024, 1) });
    await page.getByRole("button", { name: "Upload" }).click();
    const row = page.locator(".mod", { hasText: "lecture" });
    await expect(row).toContainText("Video");
    await expect(row.locator(".badge")).toHaveText("published");
  });

  test("creates a quiz, then edits it", async ({ page }) => {
    const { modules } = await demo();
    await page.goto(`/app/academy/teaching/${modules[0].id}`);
    await tab(page, "Assignments").click();
    await page.getByRole("button", { name: "New assignment" }).click();
    const form = page.getByRole("dialog", { name: "New assignment" });
    await form.getByLabel("Title", { exact: true }).fill("Margin design quiz");
    await form.getByLabel("Question 1 text").fill("Which margin is gentlest on the gums?");
    await form.getByLabel("Question 1 option 1").fill("Chamfer");
    await form.getByLabel("Question 1 option 2").fill("Knife edge");
    await form.getByRole("button", { name: "Create" }).click();
    const row = page.locator(".mod", { hasText: "Margin design quiz" });
    await expect(row).toContainText("1 questions");

    await row.getByRole("button", { name: /Edit/ }).click();
    const edit = page.getByRole("dialog", { name: "Edit assignment" });
    await expect(edit.getByLabel("Question 1 text")).toHaveValue("Which margin is gentlest on the gums?");
    await edit.getByLabel("Title", { exact: true }).fill("Margin design quiz (v2)");
    await edit.getByRole("button", { name: "Add question" }).click();
    await edit.getByLabel("Question 2 text").fill("What is a shoulder margin?");
    await edit.getByLabel("Question 2 option 1").fill("A flat ledge");
    await edit.getByLabel("Question 2 option 2").fill("A feather edge");
    await edit.getByRole("button", { name: "Save changes" }).click();
    await expect(page.locator(".mod", { hasText: "Margin design quiz (v2)" })).toContainText("2 questions");
  });

  test("schedules a live session and posts an announcement", async ({ page }) => {
    const { modules } = await demo();
    await page.goto(`/app/academy/teaching/${modules[0].id}`);
    await tab(page, "Live sessions").click();
    await page.getByRole("button", { name: "Schedule session" }).click();
    await page.getByLabel("Title", { exact: true }).fill("Live: margins workshop");
    await page.getByLabel("Starts").fill("2031-03-04T10:30");
    await page.getByLabel("Meeting link").fill("https://meet.example.com/margins");
    await page.getByRole("button", { name: "Schedule", exact: true }).click();
    await expect(page.locator(".mod", { hasText: "Live: margins workshop" })).toBeVisible();

    await tab(page, /Students/).click();
    await page.getByLabel("Title", { exact: true }).fill("Bring your typodont");
    await page.getByLabel("Message").fill("Please bring a prepared molar to the workshop.");
    await page.getByRole("button", { name: "Send announcement" }).click();
    await expect(page.getByText("Please bring a prepared molar to the workshop.")).toBeVisible();
  });

  test("grades the student's dental work", async ({ page }) => {
    await page.goto("/app/academy/grading");
    await page.getByRole("link", { name: /Sara Student · Prepare a molar/ }).click();
    await expect(page.getByText("crown.stl")).toBeVisible();
    await page.getByLabel(/Score out of 100/).fill("85");
    await page.getByLabel("Feedback (optional)").fill("Clean margins. Reduce the occlusal a little more.");
    await page.getByRole("button", { name: "Save grade" }).click();
    await expect(page.getByText(/Grade saved/)).toBeVisible();

    await page.goto("/app/academy/grading");
    await expect(page.getByText("Nothing to grade")).toBeVisible();
    await page.getByRole("button", { name: "Already graded" }).click();
    await expect(page.getByRole("link", { name: /Sara Student · Prepare a molar/ })).toContainText("85/100");

    // the student sees it
    const student = await Api.as("student");
    const { modules } = await demo();
    const list = await student.must(student.get(`/modules/${modules[0].id}/assignments`));
    const work = list.assignments.find((a: { type: string }) => a.type === "file");
    expect(work.mine.passed).toBe(true);
    await student.dispose();
  });

  test("looks at one student and sees only their own modules", async ({ page }) => {
    const { studentId } = await demo();
    await page.goto(`/app/academy/students/${studentId}`);
    await expect(page.getByRole("heading", { name: "Sara Student", level: 2 })).toBeVisible();
    await expect(page.getByText("Progress by module")).toBeVisible();
    await expect(page.getByText("Tooth preparation", { exact: true })).toBeVisible();
    // the instructor teaches all three demo modules, but never sees money or Lab data
    await expect(page.getByText("Orders", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Lab cases")).toHaveCount(0);
  });

  test("cannot open another instructor's module", async () => {
    const admin = await Api.as("admin");
    // a module in a course of its own, so the demo course stays as the other tests expect
    const other = await admin.must(admin.post("/courses", { title: "Scratch course", price: 100000, status: "published" }));
    const mod = await admin.must(admin.post(`/courses/${other.course.id}/modules`, { title: "Somebody else's module", price: 100000, status: "published" }));
    await admin.dispose();
    const ivy = await Api.as("instructor");
    expect((await ivy.get(`/modules/${mod.module.id}/students`)).status).toBe(403);
    expect((await ivy.post(`/modules/${mod.module.id}/sessions`, { title: "Nope nope", startsAt: "2031-01-01T10:00:00Z", durationMin: 60, meetUrl: "https://x.example.com" })).status).toBe(403);
    await ivy.dispose();
  });
});

test.describe.serial("the SuperAdmin", () => {
  let newCourseId = "";
  test.beforeEach(async ({ page }) => {
    await signInAs(page, "admin");
  });

  test("creates a course and a module", async ({ page }) => {
    await page.goto("/app/admin/courses");
    await page.getByRole("button", { name: "New course" }).click();
    const dialog = page.getByRole("dialog", { name: "New course" });
    await dialog.getByLabel("Title", { exact: true }).fill("Digital Smile Design");
    await dialog.getByLabel("Category").fill("Esthetics");
    await dialog.getByLabel("Full price in Egypt (EGP)").fill("4500");
    await dialog.getByLabel("Status").selectOption("published");
    await dialog.getByRole("button", { name: "Create course" }).click();

    await expect(page).toHaveURL(/\/app\/admin\/courses\/[0-9a-f]{24}$/);
    newCourseId = page.url().split("/").pop()!;
    await expect(page.getByRole("heading", { name: "Digital Smile Design", level: 2 })).toBeVisible();

    await page.getByRole("button", { name: "New module" }).click();
    const mod = page.getByRole("dialog", { name: "New module" });
    await mod.getByLabel("Title", { exact: true }).fill("Photo protocol");
    await mod.getByLabel("Price in Egypt (EGP)").fill("1500");
    await mod.getByLabel("Status").selectOption("published");
    await mod.getByRole("button", { name: "Save module" }).click();
    await expect(page.locator(".mod", { hasText: "Photo protocol" })).toContainText("1,500.00");
  });

  test("edits a course and reorders modules", async ({ page }) => {
    const { courseId, modules } = await demo();
    await page.goto(`/app/admin/courses/${courseId}`);
    const names = () => page.locator(".mod .mod-main b").allTextContents();
    await expect.poll(names).toEqual(modules.map((m) => m.title));
    await page.locator(".mod").nth(1).getByRole("button", { name: "Move up" }).click();
    await expect.poll(names).toEqual([modules[1].title, modules[0].title, modules[2].title]);
    await page.locator(".mod").nth(0).getByRole("button", { name: "Move down" }).click(); // put it back
    await expect.poll(names).toEqual(modules.map((m) => m.title));

    await page.getByRole("button", { name: "Edit course" }).click();
    const dialog = page.getByRole("dialog", { name: "Edit course" });
    await dialog.getByLabel("Category").fill("Prosthodontics & Crowns");
    await dialog.getByRole("button", { name: "Save course" }).click();
    await expect(page.getByText(/Prosthodontics & Crowns/).first()).toBeVisible();
  });

  test("archives, restores and deletes modules and courses, but never something students own", async ({ page }) => {
    const api = await Api.as("admin");
    const { course } = await api.must(api.post("/courses", { title: "Scratch to delete", price: 100000 }));
    await api.must(api.post(`/courses/${course.id}/modules`, { title: "Scratch module", price: 50000 }));
    await page.goto(`/app/admin/courses/${course.id}`);
    const row = page.locator(".mod", { hasText: "Scratch module" });

    await row.getByRole("button", { name: "Archive Scratch module" }).click();
    await page.getByRole("dialog", { name: "Archive module?" }).getByRole("button", { name: "Archive", exact: true }).click();
    await expect(row.locator(".badge")).toHaveText("archived");
    await row.getByRole("button", { name: "Restore Scratch module" }).click();
    await expect(row.locator(".badge")).toHaveText("draft");

    await row.getByRole("button", { name: "Delete Scratch module" }).click();
    await page.getByRole("dialog", { name: "Delete module?" }).getByRole("button", { name: "Delete for good" }).click();
    await expect(row).toHaveCount(0);

    await page.getByRole("button", { name: "Archive", exact: true }).click();
    await page.getByRole("dialog", { name: "Archive course?" }).getByRole("button", { name: "Archive", exact: true }).click();
    await expect(page.getByRole("button", { name: "Restore", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByRole("dialog", { name: "Delete course?" }).getByRole("button", { name: "Delete for good" }).click();
    await expect(page).toHaveURL(/\/app\/admin\/courses$/);
    await expect(page.getByText("Scratch to delete")).toHaveCount(0);

    // the demo course was bought by the demo student: deleting is refused, with the reason shown
    const { courseId } = await demo();
    await page.goto(`/app/admin/courses/${courseId}`);
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Delete course?" });
    await dialog.getByRole("button", { name: "Delete for good" }).click();
    await expect(dialog).toContainText("Archive it instead");
  });

  test("sees orders and enrollments, grants access and takes it back", async ({ page }) => {
    await page.goto("/app/admin/orders");
    await page.getByRole("button", { name: /^ORD-/ }).first().click();
    await expect(page.getByRole("dialog", { name: /^Order ORD-/ })).toContainText("Fixed Prosthodontics Essentials");
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "Enrollments" }).click();
    await page.getByRole("button", { name: "Grant access" }).click();
    const dialog = page.getByRole("dialog", { name: "Grant access" });
    await dialog.getByPlaceholder("Search by name or email").fill("sara");
    await dialog.getByRole("button", { name: /Sara Student/ }).click();
    await dialog.getByLabel("Course").selectOption({ label: "Digital Smile Design" });
    await dialog.getByRole("button", { name: "Grant access" }).click();
    const row = page.locator("tr", { hasText: "Digital Smile Design" });
    await expect(row).toContainText("Granted");

    page.once("dialog", (d) => d.accept());
    await row.getByRole("button", { name: "Revoke" }).click();
    await page.getByLabel("Filter by status").selectOption("revoked");
    await expect(page.locator("tr", { hasText: "Digital Smile Design" })).toContainText("revoked");
    expect(newCourseId).not.toBe("");
  });

  test("revokes and reinstates a certificate, and the public page follows", async ({ page, request }) => {
    await page.goto("/app/admin/certificates");
    const row = page.locator("tr", { hasText: "Sara Student" });
    await expect(row).toContainText("issued");
    const code = (await row.textContent())!.match(/EDS-[A-Z0-9]{5}-[A-Z0-9]{5}/)![0];

    await row.getByRole("button", { name: "Revoke" }).click();
    const dialog = page.getByRole("dialog", { name: "Revoke certificate" });
    await dialog.getByLabel(/Reason/).fill("Issued by mistake in a test");
    await dialog.getByRole("button", { name: "Revoke certificate" }).click();
    await expect(page.locator("tr", { hasText: "Sara Student" })).toContainText("revoked");
    expect((await (await request.get(`/certificates/verify/${code}`)).json()).data.certificate.valid).toBe(false);

    await page.locator("tr", { hasText: "Sara Student" }).getByRole("button", { name: "Reinstate" }).click();
    await expect(page.locator("tr", { hasText: "Sara Student" })).toContainText("issued");
    expect((await (await request.get(`/certificates/verify/${code}`)).json()).data.certificate.valid).toBe(true);
  });

  test("finds a person and sees everything about them", async ({ page }) => {
    await page.goto("/app/admin/users");
    await page.getByLabel("Search people").fill("sara");
    await page.getByRole("link", { name: "Sara Student" }).click();
    await expect(page.getByRole("heading", { name: "Sara Student", level: 2 })).toBeVisible();
    await expect(page.getByRole("table", { name: "Orders" })).toContainText("ORD-");
    await expect(page.getByText("EDS-", { exact: false }).first()).toBeVisible(); // the certificate code
    await expect(page.getByText("Lab cases", { exact: true })).toBeVisible();
  });
});
