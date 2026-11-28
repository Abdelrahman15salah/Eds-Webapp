# EDS website (frontend)

Next.js app for Exotic Dental Solutions: a public landing page, sign in and sign up, and the signed-in app with a sidebar that switches between **Academy**, **Lab** and (for SuperAdmin) **Admin**.

## Run it for development

Two terminals.

1. The API with a throwaway database and ready-made test accounts (from the `Backend` folder):

   ```
   npm run dev:memory
   ```

   It listens on http://localhost:4000 and prints the test accounts (password `Passw0rdOk`). Emails (confirmation, reset) are printed in that terminal instead of being sent. Everything is lost when you stop it. For demo content run `node scripts/seed-demo.js` from the `Backend` folder (see `Backend/docs/DEVELOPMENT.md`).

2. The website (from this folder):

   ```
   npm run dev
   ```

   Open http://localhost:3000.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Development server on port 3000 |
| `npm run build` / `npm start` | Production build and server |
| `npm run lint` | ESLint (the two `<img>` warnings in the document viewer are intentional) |
| `npx tsc --noEmit` | Type check |
| `npm run perf` | Measures how long pages take to show, their size and API calls on a throttled connection (needs a production build; see `../Backend/docs/PERFORMANCE.md`) |
| `npm run test:e2e` | The browser tests (about 3.5 minutes). See `e2e/README.md` |
| `npm run assets` | Makes the small web versions of the logos and backgrounds from the design folder |

Environment variables: `BACKEND_URL` (the API, default `http://localhost:4000`), `EDS_ASSETS` (the design folder for `npm run assets`, default `D:/EDS/EDS/Logos/EDS Assets`), `NEXT_DIST_DIR` (build folder, default `.next`; the browser tests use their own so they never disturb a running dev server).

Next.js 16 has strict React lint rules and generates its own type helpers; if `LayoutProps` types are missing, run `npx next typegen`.

## How it is put together

- `src/app/page.tsx` is the public landing page. `src/app/(auth)/` has sign in, sign up, forgot and reset password, and email confirmation. `src/app/verify/[code]` is the public certificate check.
- `src/app/app/` is the signed-in area, one folder per area (`academy`, `lab`, `admin`). `src/components/AppShell.tsx` draws the sidebar (area switch on top, the menu of the chosen area below) and the top bar. `src/lib/nav.ts` is the one place that lists every menu item and which roles see it.
- `src/components/` holds the pieces: `academy/` (course card, document viewer), `admin/`, `charts/` (hand-written SVG charts), `fx/` (background, route line, scroll reveal), `lab/`, `pay/` (the payment flow shared by Lab cases and course orders), `teaching/` (the instructor's module manager), plus `Modal`, `ui` (fields, alerts, skeletons) and the shells.
- `src/lib/` holds the logic: `api.ts` (the only code that talks to the server), `auth.tsx` (session and roles), `academy.ts`, `lab.ts`, `admin.ts`, `teaching.ts` (types, labels, helpers), `upload.ts` (direct-to-storage uploads), `useFetch.ts`.
- The browser calls the website's own address, and `next.config.ts` forwards the API paths to the server, so cookies and the CSRF token work without CORS. **In production a reverse proxy must do the same**: send `/auth`, `/lab`, `/courses` and the other API paths listed in `next.config.ts` to the API server (the list includes `students`, and `fake-storage` and `fake-video`, which are development only).

## More

- `docs/SCREENS.md`: every page, who can open it and what it does.
- `docs/DESIGN.md`: style files, how to build a page, motion, the background field, accessibility rules, security headers.
- `e2e/README.md`: the browser tests.
- `../Backend/docs/`: the API (`STAFF.md`, `ASSIGNMENTS.md`, `CERTIFICATES.md`, `LAB.md`, `PAYMENTS.md`, `STORAGE.md`, `DEVELOPMENT.md` and more).
