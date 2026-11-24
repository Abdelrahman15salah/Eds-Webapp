# Assignments

An instructor sets work for a module. There are two kinds, chosen per assignment.

| | Multiple choice (`mcq`) | Dental files (`file`) |
|---|---|---|
| Student does | answers every question | uploads one to ten files (STL, PLY, OBJ, DICOM, images, PDF) |
| Graded by | the system, instantly | the instructor, by hand, with a score and written feedback |
| Attempts | set by the instructor | set by the instructor |

## What the instructor sets

- **Pass mark** out of 100 (default 60) and **number of attempts** (1 to 10, default 1).
- **Due date** (optional). Late work is accepted but flagged as late.
- **Required or not.** Only required assignments decide whether a module is complete.
- For MCQ: 1 to 100 questions with 2 to 6 options, one correct option, and an optional explanation. Questions can be edited until the first student submits.
- For dental work: optional **case files** that students download and work on, and written instructions.
- An assignment starts as a draft. Publishing it notifies the module's students (once).

Who may do this: SuperAdmin, and an instructor assigned to the module.

## Taking a multiple-choice assignment

`POST /assignments/:id/attempts` with `{ "answers": [1, 0, -1] }` (the chosen option for each question, `-1` for unanswered).

- Score = correct answers as a percentage. It passes when the score reaches the pass mark.
- Students never receive the answer key while taking it.
- The correct answers and explanations are shown **once the student has passed or has no attempts left**.
- After passing, no more attempts are accepted.

## Handing in dental files

1. `POST /assignments/:id/submissions` starts a draft (the same draft is returned if one is open).
2. `POST /submissions/:id/files` for each file, which returns a signed upload link. The browser uploads straight to storage.
3. `POST /submissions/:id/files/:fileId/complete` checks the file arrived with the right size and content. A damaged or disguised file is rejected and deleted.
4. `POST /submissions/:id/submit` hands it in. Every file must be verified.
5. The work can be reopened with `POST /submissions/:id/reopen` and handed in again **any time before it is graded**. This does not use up an attempt.
6. The instructor opens the queue (`GET /assignments/:id/submissions`, oldest first, with `waitingForGrading`), downloads the files, and grades with `POST /submissions/:id/grade` (score 0 to 100 in steps of 0.5, plus feedback).
7. The student is notified. If they failed and attempts remain, `POST /assignments/:id/submissions` starts a new attempt.

The instructor can regrade at any time. The change is recorded in the audit log, and the student is notified again.

Allowed files (the content is checked, not just the name): `stl`, `ply`, `obj`, `dcm`, `png`, `jpg`, `jpeg`, `webp`, `pdf`. 3D and DICOM files up to 100 MB, images up to 20 MB, PDFs up to 50 MB. No archives (`zip`) and no executables.

## Progress (feeds the certificates, see CERTIFICATES.md)

- `GET /modules/:id/progress`: required assignments, how many are passed, and `completed` when every required one is passed.
- `GET /courses/:id/progress`: the same per module, plus `modulesCompleted`.
- Instructors and SuperAdmin can add `?userId=` to look at a student.
- A module with no required assignments is complete only when an instructor confirms it for that student (see CERTIFICATES.md).

## Rules worth knowing

- Staff cannot submit assignments. A student sees only their own work.
- Archiving hides an assignment from students. Restoring brings it back as a draft.
- Only students who own the module (single module, full course or a grant) can see its assignments.
- Every file stays in private storage. Students and instructors receive short-lived signed links.

## Not built yet

Due-date reminders, rubric grading, group work, per-question points, timed quizzes, shuffling, and an in-browser 3D viewer. Certificates are built on the progress numbers above.

## The grading queue

`GET /submissions` lists handed-in dental work across **all the modules the caller teaches** (SuperAdmin: every module), oldest first, so an instructor does not have to open each assignment. `?status=submitted` (default) shows work waiting for a grade; `?status=graded` shows work already graded, so a grade can be changed later. Each row includes the student, the assignment (`id`, `title`, `passMark`), the module and the files. Quizzes never appear here.

## Editing an assignment

`PATCH /assignments/:id` can change the title, instructions, pass mark, attempts, due date (`null` clears it), required flag and, for quizzes, the whole list of `questions` (send them all). **Questions are locked once any student has handed in an attempt** (`HAS_SUBMISSIONS`), because old scores would stop meaning anything. Everything else can change at any time. The instructor screen sends `questions` only when they actually changed.

Request bodies for `/assignments` and `/modules` may be up to 64 KB, enough for a 100-question quiz.
