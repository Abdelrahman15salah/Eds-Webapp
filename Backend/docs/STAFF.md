# Instructor and admin tools

What the people who run courses need from the API, and who is allowed to use it. The screens built on these are listed in `Frontend/docs/SCREENS.md`.

## Who can do what

| Role | Sees and manages |
|---|---|
| **SuperAdmin** | everything: every course, module, student, order, enrollment, certificate and Lab case |
| **Instructor** | only the modules they are assigned to (`module.instructors`), and the students who own those modules |
| **Student** | only their own learning |

An instructor asking about something that is not theirs gets **404 (not found)**, not 403, so the existence of other people's data is not revealed. Role checks that fail outright (for example a student calling a staff endpoint) return **403**.

## Endpoints added for staff screens

| Endpoint | Who | What it returns |
|---|---|---|
| `GET /modules` | Instructor, SuperAdmin | The modules you teach (SuperAdmin: all), each with its course `{ id, title, status }`. Powers "My Modules" |
| `GET /modules/:id/students` | the module's instructors, SuperAdmin | Everyone who owns the module: `{ student: { id, name, email }, required, passed, markedComplete, completed }`. Used to confirm completion by hand |
| `GET /submissions` | Instructor, SuperAdmin | The **grading queue**: handed-in dental work across your modules, oldest first. `?status=submitted` (default) or `graded`, plus `page` and `limit`. Each row carries the student, `assignment { id, title, passMark }`, `module { id, title }` and the files |
| `GET /students/:id` | Instructor, SuperAdmin | One student's page (below) |

The grading queue only lists dental-file work (`type: "file"`). Quizzes are graded instantly and never wait for a person.

### `GET /students/:id`

Returns:

- `student`: name, email, phone, whether access is on, join date
- `modules`: for each module the viewer may see, the course, whether the student has it through the **whole course** or **this module**, and `progress` (`required`, `passed`, `markedComplete`, `completed` and an `items` list with every assignment's attempts, best score and status)
- `submissions`: dental work handed in (last 30), each with score and whether it was late
- `certificates`

**SuperAdmin only** additionally gets `roles`, `orders` (last 20) and `labCases` (last 20). An instructor never receives money or Lab data.

For an instructor, `modules` and `certificates` are limited to the modules (and their courses) they teach. If the student owns none of them, the answer is 404.

## Managing a module's content (existing endpoints)

Everything below is allowed for the module's instructors and for SuperAdmin.

| Task | Endpoint |
|---|---|
| Materials | `GET/POST /modules/:id/materials`, `PATCH /materials/:id` (publish, `allowDownload`), `POST /materials/:id/archive` and `/restore`, `POST /materials/:id/complete` (verify an upload). See `STORAGE.md` |
| Live sessions | `GET/POST /modules/:id/sessions`, `PATCH /sessions/:id`, `POST /sessions/:id/cancel`. Students are notified and reminded |
| Assignments | `GET/POST /modules/:id/assignments`, `PATCH /assignments/:id`, `POST /assignments/:id/archive` and `/restore`. See `ASSIGNMENTS.md` |
| Case files for an assignment | `POST /assignments/:id/attachments`, then `/complete`; `DELETE /assignments/:id/attachments/:fileId` |
| Announcements | `GET/POST /courses/:id/announcements` (a `moduleId` limits it to one module) |
| Confirm a module complete | `POST /modules/:id/completions` with `{ userId, note }`; `DELETE /modules/:id/completions/:userId` to withdraw. See `CERTIFICATES.md` |
| Edit text of a module | `PATCH /modules/:id` with `title` and `description` only. Price, status and "required" are SuperAdmin-only |

## SuperAdmin-only catalog and money

| Task | Endpoint |
|---|---|
| Courses | `POST /courses`, `PATCH /courses/:id`, `POST /courses/:id/archive` and `/restore`, `DELETE /courses/:id` (only if nobody bought or worked on it, else `409 HAS_HISTORY`: archive instead; removes its modules, files, videos, sessions and assignments), `PUT /courses/:id/instructors`, thumbnail via `POST /courses/:id/thumbnail` then `/thumbnail/complete` |
| Modules | `POST /courses/:id/modules`, `PUT /courses/:id/modules/order` (send every module id once), `PATCH /modules/:id`, `PUT /modules/:id/instructors`, `POST /modules/:id/archive` and `/restore`, `DELETE /modules/:id` (same rule as courses) |
| Orders | `GET /orders` (all), `POST /orders/:id/pay` (money received outside the site: `method` + `reference`), `POST /orders/:id/cancel` |
| Access | `GET /enrollments`, `POST /enrollments` (grant a course **or** a module, never both), `POST /enrollments/:id/revoke` |
| Certificates | `GET /certificates`, `POST /certificates/:id/approve`, `/revoke` (needs a reason), `/reinstate` |

New courses and modules start as **drafts** and are invisible to students until published. Restored courses return as drafts. Nothing is ever hard-deleted.

## Request size

Request bodies are limited to 10 KB, except `/lab`, `/public/lab`, `/assignments` and `/modules`, which allow 64 KB. A quiz of 100 questions fits in that.
