# Lab (EDS Design Solutions)

A digital CAD design service. A customer sends a case (scans plus a prescription), EDS designs it, the customer reviews it, pays, and receives the final files. Physical delivery is optional.

Who does what:

| Role | Does |
|---|---|
| **Any signed-in user** (a student can be a client too) | builds and sends cases, uploads scans, approves or questions a design, pays, saves a delivery address |
| **SuperAdmin** | approves the price, assigns a designer, edits the price list and rules, records delivery, cancels, records money received outside the site |
| **LabStaff** (a designer) | sees only the cases assigned to them, does the work, uploads previews and final files |
| Instructors | no access |

## 1. The case

Everything the old website form collected is kept. `GET /public/lab/catalog` (no sign-in) returns what a form needs: the 32 teeth by permanent id (`UR1`... with FDI and universal numbers, so the display system can change without touching a case), restoration types, materials, bridge options, services with prices, the rush percentage and the file rules.

A case has one or more **restoration groups**, each with a type, a material and its teeth. Rules the server enforces:

- a tooth belongs to one group only;
- a **bridge** needs two or more teeth, a role for every tooth (Retainer, Pontic, Maryland Wing; Implant Retainer for an implant bridge), at least one retainer, and at least one pontic unless it is **Splinted**, which cannot have any;
- **implant work** (implant crown, implant bridge, custom abutment) needs the implant system / library;
- a **wax-up** needs its purpose.

Other fields: patient or case id, doctor, clinic, numbering system, scanbody, occlusion, contacts, pink porcelain, rush, instructions, **require design approval** (the checkbox), **physical delivery**.

Case numbers look like `EDS-D-0001`.

## 2. Price

`POST /public/lab/quote` previews a price without signing in. The price comes from the **price list** (SuperAdmin edits it in `/lab/services`): each service has a USD and an EGP price per unit.

- **The material never changes the price.**
- Restoration to service: Crown, Bridge, Veneer to **C&B**; Implant Crown and Implant Bridge to **Implant Prosthetic Design**; Custom Abutment; Wax-up / Mock-up to **Mockup**; Full Arch / All-on-X, Splint, Surgical Guide and Gingivectomy Guide to the service of the same name.
- Per tooth, except services marked `arch` (Full Arch, Splint, Surgical Guide, Gingivectomy Guide), which count the upper and lower arch separately.
- **Pink porcelain** adds *Additional Gingival* for every tooth. **Rush** adds the rush percentage (starts at 10%) of the subtotal.
- Anything with no published price (for example **Inlay / Onlay**) makes the estimate `null`. SuperAdmin must type the amount when approving.

The starting list is the website's price list: C&B $4, Implant Prosthetic $5, Mockup $6, Custom Abutment $7, Full Arch $50, Additional Gingival $2, Surgical Guide $20, Additional Implant $10, Gingivectomy Guide $8, Splint $10. EGP starts at 50 per dollar and is edited by SuperAdmin.

**Nothing is payable until SuperAdmin approves the price** (`POST /lab/cases/:id/price`). It defaults to the estimate and can be changed until the case is paid. Changing it closes any open payment attempt, so nobody can pay an old amount. A price of 0 means no charge.

## 3. Files

Three steps for every file, as everywhere else: ask for a signed upload link, the browser uploads straight to private storage, then confirm. The server checks the real size and content, so a renamed file is rejected and deleted.

| Category | Who | Types |
|---|---|---|
| `scan` | customer | stl, obj, ply, dcm, zip |
| `photo` | customer | jpg, jpeg, png, webp, heic |
| `xray` | customer | jpg, jpeg, png, webp, heic, dcm, pdf |
| `preview` | assigned designer, SuperAdmin | stl, obj, ply, zip, pdf, png, jpg, webp |
| `final` | assigned designer, SuperAdmin | stl, obj, ply, dcm, zip, pdf, png, jpg |

100 MB per file, up to 60 files per case. Customers add files while the case is a draft, sent, under review, assigned, or in revision. **The final files are locked for the customer until the case is paid** (`402 PAYMENT_REQUIRED`). Staff always have access.

## 4. Life of a case

`draft` to `submitted` to `under_review` to `assigned` to `in_progress` to `quality_check` to `design_ready` to `completed`, plus `revision_requested` and `cancelled`.

1. **Draft.** The customer edits freely. **Send** needs at least one scan (and a saved address for physical delivery). The estimate is recomputed on sending. After that the customer cannot edit.
2. **Submitted.** SuperAdmins are notified. SuperAdmin approves the price and **assigns** a designer (`GET /lab/staff` lists them with their workload). Assigning moves the case to `assigned`.
3. **Starting work.** The price must be approved. With payment timing **`before_work`** the case must also be paid first. With **`on_delivery`** work starts without payment.
4. **Work.** The designer moves it to `in_progress`, `quality_check`, and `design_ready`. `design_ready` needs a preview or final file.
5. **Review.** The customer is notified.
   - If **require design approval** was ticked: the customer **approves** or **requests changes** with a note (the case goes to `revision_requested`, the designer and admins are told, the designer reworks and sends it again). The case cannot be completed until the customer approves. Approving completes the case at once if the final files are already uploaded, otherwise the designer uploads them and completes it.
   - If not ticked: the designer completes it once the final files are in. The customer can still ask for changes.
6. **Completed.** The customer is told. Final files download once the case is paid.

Customers can **cancel** before work starts and while unpaid. Once paid or in work, only SuperAdmin cancels, and the answer says `refundNeeded` when money was taken (refunds are always done by hand).

A designer works only on their own cases and only along these steps. SuperAdmin can also set `under_review`.

## 5. Paying

SuperAdmin chooses the **payment timing** in `/lab/settings` (`before_work` is the default). The rule in force when the price was approved sticks to that case.

The customer pays with `POST /lab/cases/:id/checkout`, using the same payment layer as courses (see PAYMENTS.md): PayPal and bank transfer for **USD** cases; card, Fawry, InstaPay, Vodafone Cash and bank transfer for **EGP** cases (transfers must be enabled by SuperAdmin first). The amount is always the approved price. A transfer goes to SuperAdmin for review as before.

SuperAdmin can also record money received outside the site with `POST /lab/cases/:id/mark-paid` (cash, bank transfer, and so on).

Edge cases, all flagged to SuperAdmins instead of being guessed:

- money arriving for a **cancelled** case: `CASE_CANCELLED`, refund by hand;
- money arriving for a case already paid another way: `CASE_ALREADY_PAID`;
- money arriving at an old price after the price changed: `CASE_PRICE_CHANGED`.

## 6. Delivery

For cases with physical delivery, the customer's saved address (clinic, recipient, phone, governorate, city, street, unit, Google Maps link, instructions) is **copied onto the case when it is sent**, so later changes do not affect it. Once a case is `completed`, SuperAdmin moves delivery forward: `ready_for_delivery`, `out_for_delivery`, `delivered`, with a tracking reference. The customer is notified at each step. Digital files are always downloadable.

## 7. Dashboard and records

`GET /admin/dashboard` has a `lab` section: cases by status, what needs attention (unassigned, awaiting price, awaiting payment, awaiting design approval), money paid in the last 30 days per currency, and open cases per designer. Price approval, assignment, delivery, cancellation, recorded payments, settings and price-list changes are all in the audit log. Each case also keeps an event history that only staff see.

## Assumptions you should check

- **Services priced per arch:** Full Arch, Splint, Surgical Guide and Gingivectomy Guide. The website only said "/ arch" for Full Arch and Splint. Change the unit of the other two in the price list if they are per tooth.
- **Inlay / Onlay** has no price on the website, so it always needs a typed amount.
- **Additional Implant** is in the price list but no restoration type uses it yet. Add it through the approved amount for now.
- **USD cards:** card and Fawry are EGP only in this build, so USD customers pay by PayPal or bank transfer.
- Both **materials** and **restoration types** are fixed lists taken from the website's form.

## Not built (decided or deferred)

Invoices and invoice numbers, designer commissions, loyalty rewards and special per-customer prices (all saved for later), guest cases, automatic assignment, per-customer pricing, refunds through the providers, an in-browser 3D viewer, editing a case after it is sent, the week-customer-patient display code from the old site, a patient register, and the Planning and Fabrication services. Patient files are sensitive: review privacy and consent wording before launch.
