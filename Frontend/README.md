# EDS website (frontend)

Next.js app for Exotic Dental Solutions: a public landing page, sign in and sign up, and the signed-in app with a sidebar that switches between **Academy**, **Lab** and (for SuperAdmin) **Admin**.

## Run it for development

Two terminals.

1. The API with a throwaway database and ready-made test accounts (from the `Backend` folder):

   ```
   npm run dev:memory
   ```

   It listens on http://localhost:4000 and prints the test accounts (password `Passw0rdOk`). Emails (confirmation, reset) are printed in that terminal instead of being sent. Everything is lost when you stop it.

2. The website (from this folder):

   ```
   npm run dev
   ```

   Open http://localhost:3000.

## How it is put together

- `src/app/page.tsx` is the public landing page. `src/app/(auth)/` has sign in, sign up, forgot and reset password, and email confirmation.
- `src/app/app/` is the signed-in area. `src/components/AppShell.tsx` draws the sidebar (area switch on top, the menu of the chosen area below) and the top bar. `src/lib/nav.ts` is the one place that lists every menu item and which roles see it.
- A screen that is not built yet shows a "Coming next" page (`app/[section]/[[...slug]]`). Adding a real page in its own folder replaces it.
- `src/lib/api.ts` is the only code that talks to the server. The browser calls the website's own address, and `next.config.ts` forwards the API paths to the server, so cookies and the CSRF token work without CORS. In production a reverse proxy must do the same (send `/auth`, `/lab`, `/courses` and the other API paths to the API server).
- `npm run assets` makes the small web versions of the logos and backgrounds from the design folder (`EDS_ASSETS` environment variable, default `D:/EDS/EDS/Logos/EDS Assets`).

The API address is `BACKEND_URL` (default `http://localhost:4000`).
