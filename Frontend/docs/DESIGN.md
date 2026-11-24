# Look, motion and accessibility

How the website is styled and how to keep new pages consistent. There is no CSS framework: plain CSS files with shared classes.

## Style files

| File | What is in it |
|---|---|
| `src/app/globals.css` | Colors, type, buttons, forms, cards, badges, the landing page, sign-in pages and the app shell (sidebar, top bar). Loaded everywhere |
| `src/app/fx.css` | Motion and atmosphere: the pointer background layer, entrance animations, hover light, loading placeholders, scrollbars, skip link, small-screen fixes, and the reduced-motion rules. Loaded everywhere, after `globals.css` |
| `src/app/lab.css` | Lab screens (tooth chart, case cards, timeline, modal, stepper) and shared bits such as the tab switch (`.seg`) and progress bar (`.bar`) |
| `src/app/academy.css` | Course cards, module rows (`.mod`), the document viewer and watermark, quiz and certificate styles |
| `src/app/admin.css` | Admin dashboard and charts |

`lab.css`, `admin.css` and `academy.css` are imported by `src/app/app/layout.tsx`, so they only load inside the signed-in app.

## Colors and sizes

Defined once as CSS variables at the top of `globals.css` (`--bg`, `--surface`, `--purple`, `--gold`, `--text`, `--muted`, `--muted-dark`, `--success`, `--danger`, radii, sidebar width). Use the variables, never raw hex values. Dark purple and gold on near-black, matching the original EDS website.

`--muted-dark` (used for hints and small print) is kept at 4.5:1 contrast or better on every surface. Do not darken it.

## Building a page

- A page is a client component inside `src/app/app/<area>/…/page.tsx`. A `page.tsx` may only have a default export; put helpers in `components/` or `lib/`.
- Start with `<div className="stack">` (a vertical grid with spacing) and `<PageHead eyebrow title>` from `components/ui.tsx`.
- Fetch with `useFetch<T>(path)` (returns `data`, `error`, `loading`, `reload`) and write with `api.post/patch/put/del` from `src/lib/api.ts`. Pass `null` to `useFetch` to skip a request.
- Show loading with `CardSkeletons` or `RowSkeletons` rather than a spinner when a list is expected, an `Alert` for errors, and an `.empty` block when there is nothing yet.
- Lists use `.list` with `.mod` rows, grids use `.grid`/`.courses`/`.cases`, tables use `.table-wrap > .table` (give it a `<caption className="sr-only">` and `scope="col"` headers).
- Forms use `Field` from `ui.tsx` or a `.field` label wrapping an `.input`. Money is typed in whole units and converted with `toMinor`/`toMajor` (`src/lib/lab.ts`); the API only knows minor units.
- Dialogs use `components/Modal.tsx`.
- Add the page to `src/lib/nav.ts` with the roles that see it. `findNavItem` decides which item is highlighted; pages outside a menu item's address can be mapped in `ALIASES`.

## Motion

All motion is decoration and everything still works without it.

- **Entrance:** blocks inside `.stack`, and the children of `.list`, `.grid`, `.courses`, `.cases` and table rows, rise in one after another. Nothing to add per page.
- **Hover light:** cards, tiles, rows and course cards (`.card .tile .mod .course .case .note .method`) show a soft light under the pointer. It reads `--px`/`--py`, which `CursorField` sets.
- **Landing page:** put `data-reveal` on a block to make it rise into view as it is scrolled to (`components/fx/ScrollReveal.tsx`); add `data-delay="1"` to `3` to stagger neighbours. Only blocks that start below the fold are hidden before they appear.
- **Route line:** `RouteProgress` draws a thin gold line from the moment an internal link is clicked until the new page appears.

### The background field

`components/fx/CursorField.tsx` is a canvas behind everything (mounted once in `src/app/layout.tsx`). Drifting gold and violet points; a soft glow eases after the cursor, nearby points are pushed away and joined to it by thin lines, and a click sends out a ring. Inside `/app` it is dimmed and the ring is off. It also sets `--mx` and `--my` (-1 to 1) on the page for parallax. Settings (point count, link distance, glow size) are the numbers at the top of the file. On touch screens it draws half the frames with fewer points, and it stops while the tab is hidden.

Page surfaces (`.shell`, `.auth`, `.land`) are see-through and sit above the canvas, so a new full-page layout must not paint an opaque background or the field will be hidden.

### Reduced motion

If the device asks for reduced motion, the canvas is not started, every animation and transition is switched off, and hidden-until-scrolled blocks are shown. The rule is at the bottom of `fx.css`; keep it last.

## Accessibility rules

These are checked by `e2e/05-layout.spec.ts`, so a page that breaks them fails the tests.

- Exactly one `<main id="main">` per page (the app shell and the landing page provide it) and one `<h1>`. Keep heading levels in order (a section under an `h2` is an `h3`).
- A "Skip to the content" link is the first Tab stop.
- Every button and link has a name (text or `aria-label`); every field has a label.
- Dialogs: `Modal` moves focus in, keeps Tab inside, closes on Escape and returns focus to the button that opened it. Give each dialog a title.
- Toggle buttons use `aria-pressed`; tabs made of buttons sit in a `role="group"` with a label.
- Text must reach 4.5:1 contrast (3:1 for large text). Do not put muted text on bright backgrounds.
- No page may need sideways scrolling at 375 px wide. Grid children can shrink (`.stack`, `.list`, `.grid` use `minmax(0, 1fr)`); put wide tables inside `.table-wrap` so only the table scrolls.
- The document viewer's watermark and view-only behavior are a deliberate protection and must stay.

## Security headers

`next.config.ts` sends `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, a referrer policy, a permissions policy, a restrictive `Content-Security-Policy` (no framing, no plugins, same-origin forms; it does **not** restrict scripts because Next.js needs inline scripts without per-request nonces) and, in production, HSTS. The `X-Powered-By` header is off.
