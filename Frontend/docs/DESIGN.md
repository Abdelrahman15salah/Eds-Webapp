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

Defined once as CSS variables at the top of `globals.css` (`--bg`, `--surface`, `--purple`, `--gold`, `--text`, `--muted`, `--muted-dark`, `--success`, `--danger`, radii, sidebar width). Use the variables, never raw hex values. Dark purple and gold on near-black matches the original EDS website; light mode is the same brand on a warm white.

`--muted-dark` (used for hints and small print) is kept at 4.5:1 contrast or better on every surface in both themes. Do not change it carelessly.

## Light and dark mode

The page carries `data-theme="light"` or `"dark"` on `<html>`. `:root` holds the dark values and `:root[data-theme="light"]` overrides them, both at the top of `globals.css`.

- **Never write a fixed color for something that should change with the theme.** Faint fills and lines use `rgb(var(--ink-rgb) / 6%)` (white-ish in dark, dark-ish in light). Gold tints use `rgb(var(--gold-rgb) / 9%)`; other tints use `--purple-rgb`, `--violet-rgb`, `--bg-rgb`, `--glow-rgb`, `--surface-rgb`.
- **Gold as text or a thin line** uses `--gold-ink` / `--gold-ink-2` (bright gold on dark, bronze on light, so it stays readable). **Gold as a fill** (buttons, the active tab) keeps `--gold` / `--gold-light` with the dark text `#1a0d22`, which works in both. The gold gradient text of `.gold` is `--gold-text-gradient`.
- Alert and badge text use `--alert-error-ink`, `--alert-ok-ink`, `--badge-purple-ink`. Chart series use `--chart-gold` and `--chart-violet`.
- The background pictures are variables too (`--hero-image`, `--auth-image`, `--sidebar-image`); light mode swaps them for soft gradients.
- **Stages stay dark in both themes**: the 3D viewer, the tooth chart and the document viewer frame. They are like a screen showing the work, not part of the page, so their inner colors are fixed on purpose.
- Logos: use `components/Logo.tsx`. It draws both pictures and the theme shows one (`.logo-dark` / `.logo-light`), because the gold lettering of the normal logo is too pale on white. The light logo is made by `npm run assets`.
- The background field (canvas) reads `--field-gold` and `--field-violet` and re-reads them when the theme changes.

**Switching:** `components/ThemeToggle.tsx` (top bar, landing header, sign-in pages) calls `useTheme()` from `src/lib/theme.ts`, which sets `data-theme` and saves the choice in `localStorage` under `eds.theme`. Without a saved choice the device setting decides, and keeps deciding when it changes. A tiny script in `<head>` (`THEME_SCRIPT`, added in `src/app/layout.tsx`) applies the theme before the first paint so there is no flash of the wrong one.

To add a new color, add it to **both** blocks, then check text contrast in both modes (`e2e/06-theme-and-room.spec.ts` checks the common text styles).

## Building a page

- A page is a client component inside `src/app/app/<area>/…/page.tsx`. A `page.tsx` may only have a default export; put helpers in `components/` or `lib/`.
- Start with `<div className="stack">` (a vertical grid with spacing) and `<PageHead eyebrow title>` from `components/ui.tsx`.
- Fetch with `useFetch<T>(path)` (returns `data`, `error`, `loading`, `reload`) and write with `api.post/patch/put/del` from `src/lib/api.ts`. Pass `null` to `useFetch` to skip a request.
- Show loading with `CardSkeletons` or `RowSkeletons` rather than a spinner when a list is expected, an `Alert` for errors, and an `.empty` block when there is nothing yet.
- Lists use `.list` with `.mod` rows, grids use `.grid`/`.courses`/`.cases`, tables use `.table-wrap > .table` (give it a `<caption className="sr-only">` and `scope="col"` headers).
- Forms use `Field` from `ui.tsx` or a `.field` label wrapping an `.input`. Money is typed in whole units and converted with `toMinor`/`toMajor` (`src/lib/lab.ts`); the API only knows minor units.
- Dialogs use `components/Modal.tsx`.
- Add the page to `src/lib/nav.ts` with the roles that see it. `findNavItem` decides which item is highlighted; pages outside a menu item's address can be mapped in `ALIASES`.

## Using the room on a wide screen

- On screens 1480 px and wider the app shows a **side panel** (`components/Rail.tsx`) on the right, aware of the area and the role: students see upcoming live sessions and orders waiting for payment; instructors see work waiting to be graded; Lab customers see cases that need them and designers their open cases; the SuperAdmin sees what needs attention. Everyone sees their latest notifications. It refreshes every minute and when a notification is read, and is not drawn on narrower screens. A page does not need to do anything for it.
- `.content` is at most 1480 px wide and centered. Grids fill the width they are given: `.grid-3` and `.grid-2` use auto-fit columns, and a `.list` of `.mod` rows becomes two columns when there is room (`.list:has(> .mod)`).
- Overview pages lead with numbers (`.stats` with `Stat`) and what to do next, not a wall of shortcuts.
- The module page puts Materials, Live sessions and Assignments side by side when its own width allows (a container query on `.mcols-wrap`), and as tabs otherwise. Use a container query, not a viewport one, when a block's room depends on the side panel.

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
