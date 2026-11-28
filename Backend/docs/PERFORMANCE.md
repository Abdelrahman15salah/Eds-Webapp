# Performance

What makes the site feel slow, how to measure it, and the rules that keep it fast.

## Measure before changing anything

| Tool | What it tells you |
|---|---|
| `npm run perf:api` (Backend) | How long the most-used API calls take against a database that is "far away" (every message to it delayed, 80 ms round trip by default, like MongoDB Atlas over the internet). Also counts the queries each call makes. Change the distance with `PERF_DELAY` (milliseconds each way) |
| `npm run perf` (Frontend, needs a production build and the demo API running) | How long each page takes until its content is really on screen, how many KB of script, style, pictures and fonts it loads, and how many API calls it makes, on a throttled connection (about 9 Mbit/s, 60 ms away) with a CPU 4x slower. `PERF_RUNS=5` reports the middle of five runs, which smooths out noise |

Two rules for measuring:

- **Use a production build** (`npm run build`, then `npm start`) for the website. The development server (`npm run dev`) compiles each page the first time it is opened and is always slower than the real thing.
- **Use a remote or delayed database** for the API. On a database on the same computer every call looks fast and slow code hides. With a remote database every *round trip* costs real time, so what matters is how many queries a call makes **one after another**.

## The main rule for the server

Each query that has to wait for the one before it adds a full round trip to the database. So:

1. **Fetch independent things together** (`Promise.all`), not one after another.
2. **Never query inside a loop over items** (an N+1). Load all the rows for all the items with one query (`$in`) and group them in memory. `moduleProgressMany` and `moduleProgressForUsers` in `services/assignment.service.js` are examples: the progress of a 6-module course went from about 2.3 seconds to about 0.3 seconds, because it used to run 24 queries one after another and now runs 3 at once.
3. **Do not ask for what you already know.** `loadModuleFor` fetches the module, its instructors, its course and the student's access at the same time and keeps the access on the module (`mod.$locals.access`), so the rights check afterwards does not ask again.

Run `npm run perf:api` after changing a hot endpoint and compare.

## Remembering the signed-in user

Every private request used to start by loading the user from the database (one round trip, about 80 ms on Atlas). `utils/userCache.js` remembers the user for `AUTH_USER_CACHE_SECONDS` (default **10**, **0** turns it off; tests run with it off unless a test turns it on).

- Each request still gets its own user document (`User.hydrate`), so nothing is shared between requests.
- **Any change to any user empties the cache at once** (hooks in `models/User.model.js` on save, update, delete). A deactivated account, a new role, or "sign out everywhere" is felt by the very next request. `tests/user-cache.test.js` proves it.
- With several server processes, another process can lag by up to the number of seconds above, since it does not see this process's hooks. Lower the setting (or set `0`) if that is not acceptable.

## The website

- **One request, not two.** `src/lib/fetchCache.ts` shares an identical GET that is already on its way. The side panel and the page asking for the same list send one request.
- **Coming back is instant.** `useFetch` shows the last answer at once and refreshes it quietly; an answer under 4 seconds old is not asked for again. Every change the person makes (any POST, PUT, PATCH or DELETE) empties the memory, so the next look is fresh. Call `reload()` after a change if the page must update immediately.
- **The frame draws first.** While the app checks who is signed in, `AppShell` shows the sidebar and top bar as grey placeholders (it is in the HTML the server sends), not a blank page. The "who is signed in" request itself starts as soon as the HTML arrives (`lib/earlyStart.ts`), while the scripts are still downloading.
- **Only what is used.** The side panel loads its data only on screens 1480 px and wider, and not while the tab is in the background.
- **Small pictures.** Logos and backgrounds are resized by `npm run assets` (the sign-in background went from 122 KB to 76 KB, the sidebar one from 70 KB to 20 KB). The logo is one picture sized for how it is shown; light mode darkens it with a CSS filter instead of a second file. `/brand/*` pictures are cached for a week.
- **Script size.** About 190 KB compressed on an app page, of which React and the Next.js runtime are about 115 KB. The 3D viewer (three.js) and the video uploader are loaded only on the pages that use them. Add a heavy library only where it is used, with a dynamic `import()`.

## What was measured

On a throttled connection with a slowed CPU, production build, the middle of five runs:

| | before | after |
|---|---|---|
| Moving between pages inside the app | about 660 ms | about 240 to 410 ms |
| Pictures on an app page | 124 KB | 35 KB |
| Course progress, database 80 ms away | 2319 ms | 335 ms |
| Certificate standing | 1821 ms | 332 ms |
| Student's module calls (materials, sessions, assignments) | 500 to 580 ms | 250 to 330 ms |
| Every other call | adds an 80 ms user lookup | none |
| A cold page load | about 1.4 to 2.2 s | about 1.3 to 2.0 s (mostly the browser running the scripts, not the server) |

Full page loads are dominated by downloading and running the page's JavaScript; on a normal computer they are much faster than these throttled numbers.

## Things that are not done (and why)

- API responses are not compressed by the server. In production the reverse proxy (nginx or Caddy) should compress JSON (`gzip on` / `encode gzip`); the website's own pages are already compressed.
- Traffic statistics write one small update to the database after every request (after the answer is sent, so it does not slow the request, but it is database load). Batching them in memory is possible later.
- A page that needs six different lists still makes six API calls (in parallel). A single "overview" endpoint per page would cut that; it was not worth the extra code yet.
