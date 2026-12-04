import { expect, test, type Page } from "@playwright/test";
import { Api, signInAs } from "./helpers";

const STL = Buffer.from("solid part\nfacet normal 0 0 1\nendfacet\nendsolid part\n");
const ZIP = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(60)]);

// Makes a case the way the customer's browser would, so a test can start from "the case is sent".
async function sendCase(patient: string) {
  const c = await Api.as("student", { "CF-IPCountry": "US" }); // a customer abroad: the case is in dollars and pays with PayPal
  const made = await c.must(c.post("/lab/cases", { currency: "USD", patient, doctor: "Dr Sara", clinic: "Smile Clinic", groups: [{ restoration: "Crown", material: "Zircon", teeth: ["UR1", "UR2"] }] }));
  const id = made.case.id as string;
  const f = await c.must(c.post(`/lab/cases/${id}/files`, { category: "scan", fileName: "scan.stl", mimeType: "model/stl", size: STL.length }));
  await c.upload(f.upload, STL);
  await c.must(c.post(`/lab/cases/${id}/files/${f.file.id}/complete`));
  const sent = await c.must(c.post(`/lab/cases/${id}/submit`));
  await c.dispose();
  return { id, number: sent.case.number as string };
}

const uploadTo = (page: Page, title: string, file: { name: string; mimeType: string; buffer: Buffer }) =>
  page.locator("section.card", { has: page.getByRole("heading", { name: title }) }).locator("input[type=file]").setInputFiles(file);

test.describe("the customer sends a case", () => {
  test("describes it step by step and sends it", async ({ page }) => {
    await signInAs(page, "student");
    await page.goto("/app/lab/new");
    await page.getByLabel("Patient name or your case ID").fill("Mona A.");
    await page.getByLabel("Doctor").fill("Dr Sara");
    await page.getByLabel("Clinic or laboratory").fill("Smile Clinic");
    await page.getByRole("button", { name: /Continue/ }).click();

    // restorations: pick two teeth on the chart
    await page.getByLabel("Restoration type").selectOption({ label: "Crown" });
    await page.getByLabel("Material / workflow").selectOption({ index: 1 });
    await page.getByRole("button", { name: /^Tooth 11/ }).click();
    await page.getByRole("button", { name: /^Tooth 12/ }).click();
    await page.getByRole("button", { name: /Continue/ }).click();

    await page.getByRole("button", { name: /Continue/ }).click(); // details

    await page.locator("input[type=file]").first().setInputFiles({ name: "upper-scan.stl", mimeType: "model/stl", buffer: STL });
    await expect(page.getByText("upper-scan.stl")).toBeVisible();
    await page.getByRole("button", { name: /Continue/ }).click();

    await page.getByRole("button", { name: /Send the case/ }).click();
    await expect(page).toHaveURL(/\/app\/lab\/cases/);
    await page.goto("/app/lab/cases");
    await expect(page.getByRole("link", { name: /Mona A\./ })).toBeVisible();
  });
});

// One case from "sent" to "finished": the customer, the SuperAdmin and the designer each do their part in the browser.
test.describe.serial("a Lab case from start to finish", () => {
  let id = "";
  let number = "";

  test("the customer sees the sent case in My Cases", async ({ page }) => {
    ({ id, number } = await sendCase("Patient Journey"));
    await signInAs(page, "student");
    await page.goto("/app/lab/cases");
    await page.getByRole("link", { name: /Patient Journey/ }).click();
    await expect(page).toHaveURL(new RegExp(`/app/lab/cases/${id}$`));
    await expect(page.getByText(number).first()).toBeVisible();
  });

  test("the SuperAdmin approves a price and assigns a designer", async ({ page }) => {
    await signInAs(page, "admin");
    await page.goto("/app/admin/lab-cases");
    await page.getByRole("link", { name: number }).click();
    await page.getByLabel(/Approved price/).fill("20");
    await page.getByRole("button", { name: "Approve the price" }).click();
    await expect(page.getByRole("button", { name: "Update the price" })).toBeVisible();
    await expect(page.getByText("Price approved")).toBeVisible();

    await page.getByLabel(/Assign to/).selectOption({ label: "Dora Designer · 0 open" });
    await page.getByRole("button", { name: "Assign", exact: true }).click();
    await expect(page.getByRole("button", { name: "Reassign" })).toBeVisible();
  });

  test("the customer pays (test mode)", async ({ page }) => {
    await signInAs(page, "student");
    await page.goto(`/app/lab/cases/${id}`);
    const panel = page.getByLabel("Price and payment");
    await expect(panel).toContainText("20.00");
    await panel.getByRole("button", { name: /^PayPal/ }).click();
    await panel.getByRole("button", { name: "Simulate: paid" }).click();
    await expect(panel.getByText(/Paid/).first()).toBeVisible();
  });

  test("the designer works the case and sends a design for review", async ({ page }) => {
    await signInAs(page, "designer");
    await page.goto("/app/lab/assigned");
    await page.getByRole("link", { name: new RegExp(number) }).click();
    await page.getByRole("button", { name: "Start work" }).click();
    await expect(page.getByRole("button", { name: /Design ready: send for review/ })).toBeVisible();
    await uploadTo(page, "Design preview", { name: "design.stl", mimeType: "model/stl", buffer: STL });
    await expect(page.getByText("design.stl").first()).toBeVisible();
    await page.getByRole("button", { name: /Design ready: send for review/ }).click();
    await expect(page.getByText("Design ready").first()).toBeVisible();
  });

  test("the customer reviews the design and asks for a change", async ({ page }) => {
    await signInAs(page, "student");
    await page.goto(`/app/lab/cases/${id}`);
    await expect(page.getByRole("region", { name: "Design" })).toContainText("design.stl");
    await page.getByRole("button", { name: "Ask for changes" }).click();
    await page.getByLabel("What should change?").fill("More contact on the mesial side of tooth 11");
    await page.getByRole("button", { name: "Send to the designer" }).click();
    await expect(page.getByText("More contact on the mesial side of tooth 11")).toBeVisible();
  });

  test("the designer sees the request, makes the change and sends it again", async ({ page }) => {
    await signInAs(page, "designer");
    await page.goto(`/app/lab/assigned/${id}`);
    await expect(page.getByText("The customer asked for changes")).toBeVisible();
    await expect(page.getByText("More contact on the mesial side of tooth 11").first()).toBeVisible();
    await page.getByRole("button", { name: "Start the changes" }).click();
    await page.getByRole("button", { name: /Design ready: send for review/ }).click();
    await expect(page.getByRole("button", { name: "Complete the case" })).toBeVisible();
  });

  test("the designer finishes the case and the paid customer can download the final files", async ({ page }) => {
    await signInAs(page, "designer");
    await page.goto(`/app/lab/assigned/${id}`);
    await uploadTo(page, "Final files", { name: "final-design.zip", mimeType: "application/zip", buffer: ZIP });
    await expect(page.getByText("final-design.zip").first()).toBeVisible();
    await page.getByRole("button", { name: "Complete the case" }).click();
    await expect(page.getByText("Completed").first()).toBeVisible();

    const student = await Api.as("student");
    const c = (await student.must(student.get(`/lab/cases/${id}`))).case;
    const final = c.files.find((f: { category: string }) => f.category === "final");
    expect(final).toBeTruthy();
    expect(final.locked).toBeFalsy(); // paid, so not locked
    expect((await student.get(`/lab/cases/${id}/files/${final.id}/access`)).status).toBe(200);
    await student.dispose();
  });

  test("a person who is not involved cannot see the case", async () => {
    const other = await Api.as("instructor");
    expect((await other.get(`/lab/cases/${id}`)).status).toBe(404);
    await other.dispose();
  });
});
