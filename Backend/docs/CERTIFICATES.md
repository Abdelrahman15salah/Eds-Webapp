# Certificates

A student earns **one certificate per course**. Its **tier** depends on how many modules of that course they completed.

| Modules completed | Tier |
|---|---|
| 1 or 2 | Bronze |
| 3 | Silver |
| 4 | Gold |
| Every module of the course | Platinum (always wins, even in a course with 2 or 3 modules) |

The count uses the course's **published** modules. A student who owns only some of a course's modules can still earn Bronze, Silver or Gold. Platinum needs every module.

## When is a module complete?

- It has **required assignments** and the student **passed all of them** (see ASSIGNMENTS.md), or
- an **instructor confirmed it by hand**: `POST /modules/:id/completions` with `{ "userId", "note" }`. This is the way to finish a module that has no required assignments. SuperAdmin and the instructors assigned to the module can do it, and only for students who own the module.

`DELETE /modules/:id/completions/:userId` withdraws a confirmation.

## Issuing

SuperAdmin chooses the mode in `PUT /settings/certificates` with `{ "mode": "auto" | "approval" }`. The default is **auto**. The boss can switch at any time.

- **auto**: the certificate is issued the moment the student qualifies, and they get a notification (and an email if they allow it).
- **approval**: the certificate is created as `pending`. The student sees it but cannot download it, and outsiders cannot verify it. SuperAdmin approves it with `POST /certificates/:id/approve`. After the first approval, later tier upgrades of the same certificate are applied automatically.

The check runs after: a required assignment is passed (instantly for multiple choice, after grading for dental files), and an instructor confirms a module.

Rules:
- One certificate per student per course, with one code that never changes.
- The **tier only goes up**. Withdrawing a confirmation does not lower it. Use revoke if a certificate was a mistake.
- A **revoked** certificate stays revoked, even if the student keeps progressing. `POST /certificates/:id/reinstate` undoes it.
- Approving, revoking, reinstating, confirming modules and changing the mode are all in the audit log.

## What the student does

- `GET /certificates/me`: all my certificates.
- `GET /courses/:id/certificate`: my standing in a course: modules completed, current tier, what is needed for the next tier (`next`), and the certificate if one exists.
- `GET /certificates/:id/pdf`: downloads the PDF (landscape A4 with the name, course, tier, date, code and verification link). Only the owner and SuperAdmin, and only once issued.

## Public verification

`GET /certificates/verify/:code` needs no sign-in. The code looks like `EDS-K7M2Q-9XWPA` (no confusing characters like 0, O, 1, I) and is case-insensitive. It returns only what is printed on the certificate: `valid`, student name, course title, tier, modules completed and issue date. No email, no ids. A revoked certificate answers `valid: false`. A certificate still waiting for approval is reported as not found. Checks are limited to 60 per 10 minutes per IP (`CERT_VERIFY_RATE_LIMIT_MAX`).

The PDF links to `FRONTEND_URL/verify/<code>`, so the frontend will need a page at `/verify/:code` that calls this endpoint.

## SuperAdmin

- `GET /certificates?status=&courseId=&page=&limit=`: everything, with counts of pending, issued and revoked.
- `POST /certificates/:id/revoke` with a `reason`.
- The dashboard shows `catalog.certificates` (pending, issued, revoked, and issued per tier).

## Known limits

- The PDF uses a built-in Latin font, so **Arabic names will not print correctly yet**. This needs a bundled Arabic font before launch if students have Arabic names.
- The PDF is drawn plainly (a bordered page with text). A designed template with a logo and signature can replace it later without changing the API.
- Certificates are not emailed as attachments. Students are notified and download the PDF themselves.
- Per-student progress does not look back: a student who passed assignments before certificates existed gets their certificate the next time they pass or are confirmed for something.

## Choosing who to confirm

An instructor sees who owns a module, and where each person stands, with `GET /modules/:id/students` (`required`, `passed`, `markedComplete`, `completed`). The **Students & news** tab uses it to offer "Mark complete" and "Undo". People who already completed the module by passing every required assignment have no button.

The SuperAdmin reviews every certificate with `GET /certificates` (counts by status are included) and can approve, revoke (a reason is required and shown on the public page as "revoked") or reinstate. A student's full picture, including certificates, is on `GET /students/:id` (see `STAFF.md`).
