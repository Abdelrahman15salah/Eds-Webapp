# Screens

Every page of the website, who can open it, and what it does. The menu items live in `src/lib/nav.ts`; the roles are `Student`, `Instructor`, `LabStaff` (a Lab designer) and `SuperAdmin`. Every signed-in person is a Student for Lab purposes: anyone can send Lab cases.

Pages under `/app` need a session. A signed-out visitor is sent to `/signin?next=…` and brought back after signing in.

On screens 1480 px wide or more every page under `/app` also shows a side panel ("At a glance") with what needs you, what is coming up and your latest notifications; see `DESIGN.md`. Light and dark mode are available everywhere with the sun/moon button.

## Public

| Address | What it is |
|---|---|
| `/` | Landing page: what the site offers (Lab and Academy), how it works, links to sign up and sign in |
| `/signin`, `/signup` | Email and password, or Google. A new account must confirm its email before it can sign in |
| `/forgot-password`, `/reset-password`, `/verify-email` | Reset and confirmation links sent by email |
| `/verify/[code]` | Anyone can check a certificate code: the name, course and tier printed on it, and whether it is genuine or revoked |
| `/payments/return` | Where PayPal sends the buyer back; confirms the payment and forwards to the order or Lab case |

## Shared (all signed-in people)

| Address | What it is |
|---|---|
| `/app` | Sends you to the area you used last (Academy, Lab or Admin) |
| `/app/notifications` | Notifications with read and read-all |
| `/app/account` | Your details, change password, sign out of every device |

## Academy

Menu items marked (S) are for students, (I) for instructors.

| Address | Who | What it does | Main API calls |
|---|---|---|---|
| `/app/academy` | all | Overview: shortcuts, orders waiting for payment, upcoming sessions | `/sessions`, `/orders` |
| `/app/academy/courses` (+ `/[id]`) | all | Catalog with search and categories; course page with modules, prices, the volume discount table and "add to cart" | `/courses`, `/public/discount-tiers` |
| `/app/academy/cart` (S) | student | The cart (kept in the browser), a server quote with discounts and credit for what you already own, "place order" | `POST /orders/quote`, `POST /orders` |
| `/app/academy/orders` (+ `/[id]`) (S) | student | Orders and one order: pick a payment method, pay, upload a transfer receipt, cancel | `/orders`, `/orders/:id/checkout`, `/payments/*` |
| `/app/academy/learning` (S) | student | Courses and modules you own, with progress | `/courses`, `/courses/:id/progress` |
| `/app/academy/learning/[courseId]` | student | One course: announcements, modules (locked ones show their price) | `/courses/:id/announcements` |
| `/app/academy/learning/[courseId]/[moduleId]` | student | One module: materials (view-only viewer with watermark), live sessions, assignments, progress | `/modules/:id/materials`, `/materials/:id/access`, `/materials/:id/pages` |
| `/app/academy/sessions` | student, instructor | Upcoming and past live sessions with a Join button | `/sessions?when=` |
| `/app/academy/assignments` (+ `/[id]`) (S) | student | Every assignment you own. A quiz is graded at once; dental work is uploaded in a draft, handed in, and can be taken back until graded | `/assignments/:id/attempts`, `/assignments/:id/submissions`, `/submissions/:id/*` |
| `/app/academy/certificates` (S) | student | Your certificates (PDF, public verify link) and progress toward the next tier | `/certificates/me`, `/courses/:id/certificate` |
| `/app/academy/teaching` (I) | instructor | The modules you teach | `GET /modules` |
| `/app/academy/teaching/[moduleId]` | instructor, SuperAdmin | The module manager, four tabs: **Materials** (upload documents, images and videos, publish, allow download, remove), **Live sessions** (schedule, cancel), **Assignments** (quiz builder, edit, case files, publish) and **Students & news** (progress, mark complete, announcements) | `/modules/:id/*`, `/materials/:id/*`, `/assignments/:id/*`, `/sessions/:id/*` |
| `/app/academy/grading` (+ `/[id]`) (I) | instructor, SuperAdmin | Queue of dental work waiting to be graded, and the page to open the files, give a score (steps of 0.5) and feedback | `GET /submissions`, `/submissions/:id/grade` |
| `/app/academy/students/[id]` | instructor, SuperAdmin | One student: progress per module, handed-in work, certificates; the SuperAdmin also sees orders and Lab cases. Reached from the students tab, the grading page, Users, Orders and Enrollments | `GET /students/:id` |

## Lab

| Address | Who | What it does |
|---|---|---|
| `/app/lab` | all | Overview: cases needing you, recent cases |
| `/app/lab/new` | all | The case wizard (patient, tooth chart with restoration groups, details, scans, review). A draft is saved as soon as the file step is reached; resume with `?draft=ID` |
| `/app/lab/cases` (+ `/[id]`) | all | Your cases; a case shows the timeline, 3D viewer, design review (ask for changes), price and payment, delivery, files |
| `/app/lab/address` | all | Where physical deliveries go |
| `/app/lab/assigned` (+ `/[id]`) | LabStaff | Cases assigned to you: move the case along, upload design previews and final files |

## Admin (SuperAdmin only)

| Address | What it does |
|---|---|
| `/app/admin` | Dashboard: visits, sales, cases, what needs attention, charts with a table view |
| `/app/admin/users` | People: search, filter, change roles, turn access off, rename, delete; the name opens the student page |
| `/app/admin/courses` (+ `/[id]`) | The catalog: create and edit courses (picture, instructors), create, edit and reorder modules, jump to a module's content |
| `/app/admin/orders` | **Orders** (open one, mark paid when money arrived outside the site, cancel) and **Enrollments** (grant a course or module, revoke) |
| `/app/admin/certificates` | Approve, revoke (with a reason) and reinstate certificates |
| `/app/admin/lab-cases` (+ `/[id]`) | Every Lab case: filter by need, status, designer or customer; approve a price, assign a designer, handle payments and delivery |
| `/app/admin/lab-prices` | The Lab price list, rush surcharge and when payment is due |
| `/app/admin/payments` | Bank transfers to approve, payments needing a decision, all payments |
| `/app/admin/settings` | Volume discount tiers, transfer payment details, certificate issuing mode (automatic or approval) |
| `/app/admin/audit` | Who changed what and when, filterable |

## Anything else under `/app/<area>/…`

`app/[section]/[[...slug]]` is the fallback. A menu item that has no page of its own would show a "Coming next" screen there, and an address that matches no menu item shows the normal "not found" page. Every menu item has a real page now, so adding a new menu item in `src/lib/nav.ts` without a page is the only way to see "Coming next" again. A real page in its own folder always takes over from the fallback.
