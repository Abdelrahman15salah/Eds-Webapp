# Browser tests

These open the real website in Chrome and click through it like a person would.

```powershell
cd Frontend
npm run test:e2e          # run everything (about 3 to 4 minutes)
npm run test:e2e:ui       # watch them run and step through failures
npx playwright test e2e/04-lab.spec.ts   # one file
npx playwright show-report               # the last run's report, with screenshots and traces
```

They need nothing running first. The tests start their own copy of the API (port 4100, a throwaway in-memory
database filled with demo data) and a production build of the website (port 3100), so they never touch your
development servers or data. They use the Chrome already installed on the computer.

| File | What it covers |
| --- | --- |
| `01-access.spec.ts` | Public page, sign up, sign in and out, who sees which area, and the server refusing the wrong person |
| `02-student-journey.spec.ts` | Browse, buy, pay (test mode), read a view-only document, quiz, hand in dental work, certificate and public verification |
| `03-staff.spec.ts` | Instructor (video upload, quiz create and edit, sessions, announcements, grading, student page) and SuperAdmin (courses, modules, orders, enrollments, certificates, people) |
| `04-lab.spec.ts` | A customer sends a case; SuperAdmin prices and assigns it; the customer pays; the designer works, sends a design, gets a change request, finishes; the customer downloads the final files |
| `05-layout.spec.ts` | Every page on a phone-sized screen, headings and labels, keyboard use, dialogs, security headers, the pointer background and reduced motion |
| `06-theme-and-room.spec.ts` | Light and dark mode (toggle, remembered choice, no flash, readable text in both) and the wide-screen layout (side panel, columns) |

Everything runs in dark mode first; files 05 and 06 then run again in light mode (two Playwright projects, `dark` and `light`).

The files run in order and tell one story (the student buys a course in file 02, so file 03 can grade their work and
revoke their certificate). `helpers.ts` has the shortcuts: `Api.as("student")` signs in over the API for setup and
checks, `signInAs(page, "admin")` signs the browser in, and `demo()` finds the seeded course.

Two things they do not cover: real payment providers, real storage and video (the fake drivers are used), and real
phones or screen readers.
