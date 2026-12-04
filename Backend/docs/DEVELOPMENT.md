# Developing and trying the API

## The quick way: a throwaway server

```powershell
cd Backend
npm run dev:memory
```

Starts the API on **http://localhost:4000** against an in-memory MongoDB. Nothing is saved when you stop it. It sets all the fake drivers for you:

| Thing | In `dev:memory` |
|---|---|
| Database | in-memory MongoDB (`mongodb-memory-server`) |
| Files | fake storage, held in memory |
| Videos | fake video host, held in memory |
| Email | printed in the terminal, not sent |
| Payments | fake provider with "Simulate: paid / declined" buttons (`POST /payments/:id/simulate`, refused in production) |
| Rate limits | very high, so tests and clicking around never lock you out |

Test accounts (password for all: `Passw0rdOk`):

| Email | Role |
|---|---|
| `admin@eds.test` | SuperAdmin |
| `designer@eds.test` | LabStaff (Lab designer) |
| `instructor@eds.test` | Instructor |
| `student@eds.test` | Student (also a Lab customer) |

Set `DEV_COUNTRY=US` (or `EG`) to pretend every visitor is from that country and see the prices change (see `PRICING.md`). Change the port with `DEV_PORT`, and the website address it trusts with `DEV_FRONTEND_URL`.

To try file storage and video for real while keeping the throwaway database, set `DEV_REAL_DRIVERS` to `storage`, `video` or `storage,video` (PowerShell: `$env:DEV_REAL_DRIVERS = "storage,video"`). Those drivers are then taken from `.env` instead of being faked. Email and payments stay fake. See "Testing with a real video" in `STORAGE.md`.

### Demo data

With `dev:memory` running, in a second terminal:

```powershell
cd Backend
node scripts/seed-demo.js
```

Creates "Fixed Prosthodontics Essentials": three published modules taught by the demo instructor, a 3-page PDF, a live session, a quiz, a dental-case assignment and an announcement. The demo student owns the first module only, so the locked state can be seen. Set `API` to seed another address.

## Development-only endpoints

Mounted only outside production and only when `FAKE_STORAGE_BASE` is set (`dev:memory` does this). They let a real browser upload and download against the in-memory fakes, the way it would use signed links to Cloudflare R2 and Bunny:

| Endpoint | Pretends to be |
|---|---|
| `PUT /fake-storage/put/<key>` and `GET /fake-storage/get/<key>` | the signed upload and download links of R2 |
| `POST/HEAD/PATCH /fake-video/tusupload` | Bunny's resumable (TUS) video upload; the video becomes "ready" when every byte has arrived |

The website forwards `/fake-storage` and `/fake-video` to the API the same way it forwards every other API path.

## Running against a real database

```powershell
cd Backend
npm run dev          # nodemon, reads .env (see .env.example)
```

`.env` holds the database address and secrets and is never committed. In production the server refuses to start with fake drivers (`STORAGE_DRIVER`, `VIDEO_DRIVER`, `MAIL_DRIVER`, payment drivers).

## Tests

```powershell
npm test             # all backend tests (Vitest, in-memory database, about a minute)
```

Browser tests that drive the whole website live in `Frontend/e2e` (see its README).

## Other scripts

| Script | What it does |
|---|---|
| `npm run make-admin` | Gives an existing account the SuperAdmin role |
| `npm run migrate-verify` | Marks existing accounts as email-verified (run once when adopting email verification) |
| `npm run migrate-roles` | One-off role migration |
| `npm run docs:db` | Regenerates `docs/DATABASE.md` from the Mongoose models |
| `npm run check:storage` | Tests real R2 and Bunny accounts (see `STORAGE.md`) |
| `npm run check:payments` | Tests real payment provider accounts (see `PAYMENTS.md`) |
| `npm run check:video` | Lists what your real Bunny library holds (read-only) |
| `npm run check:mail -- you@example.com` | Sends one real test email through the SMTP settings in `.env` |
| `npm run perf:api` | Times the most-used API calls against a database that is "far away" (like Atlas), and counts queries. See `PERFORMANCE.md` |
| `npm run preview:mail` | Writes the site's emails as web pages into `email-previews/` so you can look at them without sending anything |

## The API reference

Interactive docs are served at `/docs` (raw spec at `/docs.json`) outside production; set `ENABLE_DOCS=true` to turn them on in production. The spec is `src/docs/openapi.js`. When you add a route, add it there too.
