# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
make serve          # Start local dev server on port 8800 (opens http://localhost:8800)
make stop           # Kill the dev server
make check          # Preview map, counts, accent contrast, icon standard: lint, regenerate docs/icon-sheet.html, non-zero if off
make hooks          # Opt in to the pre-commit icon check (per-clone, run once)

npx convex dev      # Run Convex backend (required for terminal auth features)

node scripts/check-a11y.cjs      # with the server up: Tab walks, closed layers, motion at rest, phone controls
node scripts/check-previews.cjs  # card preview controls
node scripts/check-bulletin.cjs  # the Antenne bulletin
```

Card icons are masked `<span>`s that take their card's `--card-accent`; the four third-party
brand marks stay `<img>`. `scripts/icon-lint.py` enforces both the file rules and which of
the two an icon uses. Details and reasoning: `docs/ICONS.md`.

Text in a card's own colour (domain, tags, Soon/New badges, shipped stamp) reads
**`--card-ink`, never `--card-accent`**. Ink is the accent lifted to an oklch lightness floor
(`oklch(from accent max(l, .74) c h)`, with a `color-mix` fallback), defined on `.site-card`.
Raw accents as 10 to 12px text failed 4.5:1 on a third of the cards. `scripts/contrast-lint.py`
reproduces both formulas and fails `make check` if any accent in index.html would not clear AA,
so a new card with a dark accent fails here. Icons, borders and glows keep the accent.

`scripts/preview-lint.py` runs first and reconciles `PREVIEW_MAP` in `js/previews.js`
against `assets/previews/`. **Two hard fails.** A map entry naming a missing file (DEAD),
because that preview dies through `img.onerror` with nothing logged: three had, one of them
on a live card. And a GIF whose aspect no card box can show (SHAPE): a card box is 358px by
233..285, an aspect of 1.26..1.53, and `.card-preview img` is `object-fit: cover`, so an
off-shape preview is not blank, it silently shows a cropped two thirds of itself. Every
preview in the fleet was 646x300 (aspect 2.153) until 2026-09-18 and every one was displayed
wrong. SHAPE is checked on **aspect, not exact pixels**, on purpose: the output size belongs
to the recorder, and copying it here would give the format two owners. An orphan GIF, a
card with no entry (GAP) and a one-frame GIF (STILL) stay counts rather than failures, since
a permanently red check gets ignored and a card without a preview degrades to a card.

`scripts/count-lint.py` runs next and keeps **hand-typed counts and ages out** of the hub's
pages (index.html, about.html and the twelve category pages). The crawler copy (meta
`description`, OpenGraph and Twitter descriptions, every JSON-LD `description`) names what the
tools do, never how many or how old (design pass decision D11); any "N tools" still typed
anywhere in those pages must equal the live catalog; and no card description on index.html
carries an inventory count ("66 guides", "255 terminal commands"), which a category page would
copy and which goes stale with the tool it describes. It used to guard the opposite: five owners
of one typed count, which went stale more than once (commit `0db8374`, "tool count is 63,
Carnet and Rewind shipped", fixed four copies that said 61 while the hero said 63). The board's
per-category numbers are computed by `js/views.js` and are not in the HTML at all. The script
still refuses to pass on fewer than 40 live cards, so a change in card markup cannot make it
agree with itself about zero. Smoke check 21 in the monorepo runs a sibling of the "N tools"
rule over index.html and about.html.

**STILL is the count worth watching**, and it stands at 15 of 63. Those files are valid, the
right shape and the right size, and they show a motionless screenshot: the recorder's default
profile scrolls, and a page that fits one viewport hands it nothing to record. The recorder
does say so per card, but that line scrolls off a 64-card batch log, which is how a quarter of
the fleet's previews came to be stills with nobody counting them. The fix is a scenario per
card, not a re-record.

The previews themselves are **generated, not hand-made**. Canonical recorder:
`../og-studio-site/scripts/record-gif.mjs`, whose format (646x462) is derived from these card
boxes. `make gifs-all` in that repo re-records every live card, `make gifs` fills only the
gaps. A page the generic clip records badly gets `og-studio-site/scenarios/<card-id>.json`,
which is how hand-tuning survives the next batch; 22 cards have one since 2026-10-14, and the
only STILL left is skillmap, archived and still on purpose. Do not hand-optimise a GIF in this repo, it will be
overwritten by the next run. One card is excluded from the recorder on purpose: `chasqui`
(parked, its card links to the repo because the subdomain was never created, and the recorder
keys off the displayed domain, so that display string has to keep agreeing with the href or the
batch acquires a card that can only fail). `bouquin` was the second until its GitHub Pages
certificate was provisioned; it was recorded on 2026-10-14 with a scenario of its own.

No build step: open `index.html` directly or serve via `make serve`. ES modules are not used here; all scripts are plain `<script>` tags loaded in `index.html`.

## Architecture

Single-page hub at `neorgon.com` listing all Neorgon tools. The page is a single `index.html` (~2,500 lines) with separate JS modules in `js/` and styles in `css/style.css`.

### JS modules (all IIFEs or direct DOM manipulation, not ES modules)

| File | Purpose |
|------|---------|
| `starfield.js` | Animated canvas starfield (200 stars): default background, and **the one ambient animation allowed at rest in the fold**. Under reduced motion it draws one still frame and stops its loop (it used to repaint every frame behind a stylesheet that hid it) |
| `matrix.js` | Matrix rain canvas: alternate background mode |
| `intervention.js` | "Death Note L" CRT broadcast takeover: third background mode |
| `settings.js` | Settings panel: toggles for sound/glow/previews, background picker, and the ambient music button as its first row. A **disclosure opened from `#settingsBtn` in the Header Kit's `.header-actions`** (`data-keep-mobile`, so it stays in the bar on phones): `aria-expanded` on the button, Escape closes it from anywhere (document capture, so terminal.js does not count that Escape) and returns focus to it, and the closed panel is `visibility: hidden` so it is never a Tab stop. **The panel's markup sits right after the button**, inside `.header-actions` (`data-keep-mobile`), so Tab from the open button lands in it. **It is a `<section>`, never a `<div>`**: the Header Kit counts every `div`, `button`, `a` and `nav` child of `.header-actions` as a control and forces a fixed one back into the row (`data-neo-flow`), which on 2026-12-02 was found to have left the closed panel as an invisible 280px box in the bar, pushing the gear to the middle and swallowing every click on the right of the page under it; the hub header's `backdrop-filter` makes the header its containing block, which is also why the panel is opaque (a nested blur only sees the bar). While it is open, `body.settings-open` hides the Antenne bulletin and dock, which sit above `.page`'s stacking context and used to cover it. Music and settings used to float at the bottom-left, over card text on every phone screen. Persists to `localStorage` under key `neorgon-prefs`. **It is the owner of the pref flags, so it publishes them before bailing**, on both early-return paths, since a consumer whose toggle element is missing still has to read the visitor's choice |
| `style.js` | **The page style: `clean` (the board), `classic` (the constellation) or `ascii` (a terminal).** Loaded in `<head>` without `defer`, so `<html data-style>` is set before first paint. Stored in `localStorage` key `neorgon-style` (its own key, because settings.js rewrites the whole `neorgon-prefs` object on every save); `?style=` applies and saves. Every control is a `button[data-style-set]` (the Settings panel's Style row and the fold's `.style-switch`), and this file alone handles the click and keeps `aria-pressed` in step. Announces `neorgon:style-change`; exposes `window._neoStyle` (`get`, `set`, `onChange`, `list`). Clean is the default and is the page with no style sheet applied: `css/style-classic.css` and `css/style-ascii.css` are each scoped to their own `html[data-style]` |
| `constellation.js` | Classic style only: lays the board's own twelve `button[data-cat]` out on orbits and draws the routes between them on a canvas. The same buttons, so views.js still owns the filter. Builds on entering classic, tears down on leaving |
| `ascii.js` | ASCII style only: whatever the text-mode look needs that CSS cannot do, added on entering and removed on leaving |
| `search.js` | The search field in the fold: **ranked** card filtering, arrow-key walking and Enter-to-open over the results, and the merged results grid. **Ranking:** `scoreCard`/`rank` give every match a score (name-exact 1000 → loose 120) and `syncCatalogMerge` appends in that order, so the merged grid *is* the ranking; ship date breaks ties, newest first. The cascade is ordered by how deliberate a match is: `tagWord` (600) sits above `nameLoose` (560), which is what stopped `book` returning Incident Runbook and Playbook above Bouquin. `CATEGORIES` is **built from the sections** (`data-keywords` on each `.card-group`), so it cannot drift from them; a section's keywords are a fallback vocabulary, used only when a query matched no card directly. It announces every query through a `neorgon:search` event (views.js writes `?q=` from it) and exposes `window._neoSearch.set(q)`. **It also stamps `data-home-group`** on every catalog card at load, because it is the only file that moves a card out of its section. The floating category pills, their physics and the route map left with the orbit on 2026-11-14 |
| `search-match.js` | What `search.js` asks when a query matched nothing as typed: every word in any order by stem or synonym (`words`), then the nearest known spelling (`typo`), then the tools that answer most of the words (`some`). The search line says which one it was. `SYNONYMS` holds one idea per line, Spanish beside English: add a line when a real search came back empty. No DOM, so `node --test tests/*.test.mjs` runs it against the cards in index.html. A search that still finds nothing offers six that work and a way back to all tools |
| `views.js` | **The one filter**: the category board, the rail, the Phone apps chip and the New toggle are all `button[data-cat]`, and this file alone applies a view, so the pressed state, the address and the catalog cannot disagree. A view is a category id (by membership: a card is in it because its `data-home-group` section is, or the section's `data-parent` is), `apps` (`.app-card` and the Apps catalog card), `new` (recent.js's list) or none. **A category control never runs a text search.** `?c=` is pushed on a click (Back undoes it), `?q=` is replaced as the visitor types; both are read on load and on Back. A fragment scrolls and never filters. Fills each control's `[data-board-count]` from the catalog with **`counted()`**, the one count rule: what a visitor can open today (no Soon, archived, external, ghost or echo cards), and for Phone apps only the app cards. search.js's "N of M tools" line asks the same `counted()`, so the pressed tile and M always agree. A keyboard press on a tile moves focus to the first visible section heading; a link carrying both `?c=` and an old `#group-*` that the view hides drops the view at first paint. Exposes `window._neoView` (`get`, `set`, `matches`, `count`, `counted`, `onChange`) |
| `recent.js` | The **New line** in the fold. Reads `data-added="YYYY-MM-DD"` off each card and, from one loop, stamps the self-expiring `New` badge (30 days) on each canonical card, writes the newest tools into `#newLine` as links with the day each shipped, and publishes `window._neoNewIds` (the `?c=new` view, the newest 6) and `window._neoFresh30`. It fires `neorgon:recent-ready` for views.js. A `.card-group` carrying **`data-recent="off"`** is skipped by both (UI Lab, Archive); archived cards too. The old "Recently shipped" shelf of clones became the `?c=new` view. Still exports **`window._neoMakeEcho(card)`**, the one definition of a safe clone (retag `data-card-id` → `data-echo-id`, clear entrance.js's inline delay, convert a multi-tool card to a link), which the favourites shelf uses |
| `favorites.js` | "Your favorites" shelf under the fold, hidden while a view or a search is on and carrying no count (only the Clear control), from `localStorage` key `neorgon-favorites` (`[{ id, pinned }]`; a bare id array is the v1 shape and still loads). Injects the control strip into every catalog card and every echo, prunes saved ids whose card no longer exists (and persists the prune), and renders the shelf with `_neoMakeEcho`. The same list is drawn first as plain links in the fold (`#favLine`), so a returning visitor meets their own tools before the suggestions. Pin holds the front; drag and ArrowLeft/ArrowRight reorder within a band. Exposes `window._neoFavorites` for the terminal's `fav` / `favs` / `pin`. **Never touches the catalog**. The categories below are byte-for-byte what a first-time visitor sees |
| `catnav.js` | The category rail, **a fixed bar that stays out of sight (`.cat-rail--rest`) while the fold is on screen** and slides in once the fold has gone under the header, so the board and the rail are never shown together and the rail takes no room in the flow: "All" plus one chip per section (icon and label), every one a `button[data-cat]` whose click views.js handles, so the rail and the board are the same filter. `aria-pressed` follows the view; with no view, the chip of the section being read is lit (`aria-current="location"`, scroll-spy) **with an underline only**: the bordered pill means a pressed filter and nothing else. On a phone the row scrolls sideways and fades the edge that has more. No counts: the board carries them. Owns the sticky-chrome offset for the whole page: sets `--cat-rail-top` and the `scroll-margin-top` of every section, alias anchor and shelf label from one measurement, which `terminal.js` `open <cat>` and old `#group-*` links rely on |
| `collapse.js` | Collapsible `.card-group` sections. A group carrying `data-collapsed="true"` ships closed and grows a toggle on its own heading. Applied to **Archive** (inside Neorgon, `data-parent="neorgon"`). The shipped default lives in the HTML; the visitor's choice overrides it in `localStorage` key `neorgon-collapsed`, which stores **only deviations from the default**. Loads **after `catnav.js`** on purpose: catnav builds its chip labels from `.group-label` `textContent`, and this module reparents that heading into a `<button>`; the card count is generated content off `data-count` for the same reason. Exposes `window._neoCollapse` |
| `tags.js` | Tag rows: one line at rest, the rest behind a `+N` chip, and **clicking a tag searches it**. The clipping is **visual only**, `overflow: hidden` on a `max-height` of one tag, never `display: none`, so search.js still indexes every tag and a screen reader still reads every tag. That is what makes the chip safe to keep `aria-hidden` and out of the tab order (the `.card-arrow` precedent): it reveals nothing assistive tech could not already read, so 74 extra tab stops would buy no new ability. **Which tags are hidden is measured, never authored**, since the answer depends on rendered word widths and viewport. Each row is measured **twice, ungutttered first**: reserving the 46px chip gutter before measuring makes the chip the cause of the overflow it then reports, which clipped 16 of 73 rows, 14 of them rows that had been showing everything. Overflow with no chip is the only thing that earns a chip. Re-measures on `resize` and on a `MutationObserver` over `#tools`, which is what catches search.js reparenting cards into `#catalogSearchMerged`. Loads **after `favorites.js`**: a saved card's control strip claims the same corner, and the gutter measured has to be the one actually reserved (`--tag-strip-w`). Exposes `window._neoTags`. **Tag search is a pointer gesture only**: a touch or pen tap on a tag returns early and the card handles it like any other tap (opens the tool). On a phone the tags fill the bottom row where a thumb aimed at the card lands, and a near miss used to replace the visitor's place with search results at the top of the page |
| `palette.js` | ⌘K / Ctrl+K command palette over every tool (fuzzy match, recency tie-break). Shows an `Archived` chip alongside the existing `Soon` chip |
| `cards.js` | Multi-tool card popup (for cards with sub-tools) and ghost card unlock logic. A multi-tool card carries `aria-haspopup` and an `aria-expanded` kept in step with the popup, and the closed popup is `visibility: hidden`, so its links are not Tab stops until it opens |
| `previews.js` | Opt-in card previews: delayed hover plus explicit keyboard/touch controls. Delegated listeners support catalog cards and shelf echoes; only one preview is active. Escape/close restores focus, leaving the control with Tab closes it, and preference changes dismiss it immediately. Reduced motion decodes a GIF off-DOM and paints one canvas still, then releases the image. `_neoPreviewsEnabled` is read from settings, never overwritten. Settings announces changes through `neorgon:previews-change`. |
| `sortable.js` | Per-group card drag-reorder using SortableJS CDN. `window.exportCardOrder()` / `window.importCardOrder()` helpers available in console |
| `music.js` | YouTube IFrame ambient music synced to background mode (stars/matrix/intervention). Its button is a row in the settings panel; under reduced motion the whole row is hidden. A `pageshow` handler covers bfcache restores: heap and DOM thaw with `playing` still true but iframe audio stays paused, so it attempts a resume through the same mute-then-unmute path a click uses and drops to an honest off state (class, `aria-pressed`, spin) when the player is not audibly going ~1.2s later |
| `sound.js` | UI sound effects: exposes `window._neoSound` with `.dragStart()`, `.dropCard()`, `.unlock()`, and `window._neoSoundPing(freq, vol)`, `window._neoSoundDiscover()` |
| `cursor.js` | Custom cursor glow element |
| `entrance.js` | Card entrance stagger. Delays are **per group and capped** (8 × 55ms), not a global `index × 110ms` timeline. The old form grew with the catalog (5.4s at 50 cards) and leaked into the rail, because recent.js clones these cards and `cloneNode` copies the inline `animation-delay`. recent.js now clears that on every echo; do not reintroduce a global counter here |
| `terminal.js` | Hidden terminal (keyboard shortcut) with Convex auth for admin commands. **Closed, it is out of the tab order** (`visibility: hidden` on `#termOverlay`): its input used to sit invisible in the Tab sequence, and Tab completion held focus there forever. Open, Tab completes, Escape closes, Shift+Tab out closes, and closing returns focus to where it was. Opens on an **ASCII login banner** printed once per page load (`banner` / `motd` reprints it; `clear` is allowed to mean clear). The banner reports the live catalog, so it cannot be written into `index.html`. Two wordmarks: the block form is 66 columns and the body is `white-space: pre-wrap` inside a `min(640px, 90vw)` box, so `termColumns()` **measures** the body with a probe span in its own font rather than assuming a character width, and falls back to 80 columns when the body has no layout yet. Get that fallback wrong and a desktop silently gets the phone banner. Stat rows hang-indent to the value column, derived from the same leader width they are printed with. Navigation/discovery commands (`tools`, `goto`, `open`, `whois`, `new`, `stats`, `random`, `search`) build their catalog from the DOM, so a new card needs no terminal edit. **`catalog()` reads `data-home-group`, never `closest('.card-group')`**: search.js reparents matched cards into `#catalogSearchMerged`, so the parent-based form made `whois` print `category  Matches` for any tool the visitor had searched for. The `closest()` form survives only as the fallback for cards outside the catalog, which is where the ghosts live. Two logins, see below. `theme` sets the *visitor's* cookie via `NeoHeader.setTheme` only, changing the fleet-wide CDN default belongs in an ops console, not a page anyone can open |
| `codes.js` | Easter eggs: Konami code (warp drive), other sequences |
| `secret.js` | Proximity sonar scanner revealing a hidden section |
| `evangelion.js` | Fourth background mode, a canvas. `window.evangelionOn/Off/Kill` |
| `egg.js` | Fifth background mode, a YouTube video behind `#eggBackground`. `window.eggOn/Off/Kill` |
| `interference.js` | Receiving half of the terminal's admin `interfere`: watches one Convex row over a **WebSocket** and lands a forced theme under a burst of static. Owns a second Convex client on purpose (the terminal's `ConvexHttpClient` cannot subscribe). **Every visitor who stays pays for it**: a receiver has to be listening, so it still issues 15 cross-origin requests to esm.sh and opens a socket. It connects **20s after load** on a plain `setTimeout` (or at once through `window._neoInterference.connect()`, which terminal.js calls on an admin `login`), so a visit that finds a tool and leaves pays nothing; not idle time, because `requestIdleCallback` never fires in the background tab that is this feature's normal case. Sits *below* the visitor in the header kit's precedence, so `?theme=` survives the burst |
| `dispatch-popup.js` | Native Antenne bulletin (styles in `css/dispatch-popup.css`), a **dock on every screen size, opened on click; it never opens itself**. Desktops read the feed after idle only to decide the dock's `New` mark, shown when the newest story is under 14 days old, newer than the visitor's previous visit (`neorgon-dispatch-visit`, fixed once per session) and not yet opened (`neorgon-dispatch-seen`); the mark is a word and part of the accessible name. Phones read the feed only on a tap. The hub's own `fix` stories are left out. Renders the newest three, validated, with local catalog icons and launch/feature/fix/note badges. Close, Escape and a press outside close it and return focus to the dock. Loading, empty, error and retry share one view; a 10-second timeout stops a stalled feed. No iframe or remote favicon fetch. The localhost feed is `localhost:8873/data/posts.json`. `scripts/check-bulletin.cjs` covers all of it |

**The fold** (design pass, 2026-11-14): the header's "Neorgon" is the page's one `h1`, then
one sentence on what the hub is and one that links the shelf, `neorgon.org`, the search field, the visitor's favorites if any, six **jobs** (`.jobs`, a job phrased as the visitor would and its three tools, plain links, styled in `css/fold.css`), the twelve-tile **category board** (icon, name, a computed count, two sample
tools, one between 701 and 1023px; 4 by 3 at a laptop, 2 by 6 on a phone), the **Phone apps** chip
and the **New line**. Antenne is reached through its dock (one entry, not a fold link as well).
Each catalog section's name is a link to its category page (`.group-link`, `/<id>/`). No eyebrow, no headline ("Made to fit the exact problem" lives in `<title>` and
`og:title` only), no count sentence, no orbit. The board markup between `<!-- neo-board:start -->`
and `<!-- neo-board:end -->` is generated (see Categories below). The fold's motion budget is one
ambient layer, the starfield; anything else that moves answers a state, and
`scripts/check-a11y.cjs` fails on any infinite CSS animation at rest.

### Categories (`tools/build-categories.py`)

The catalog's sections are the registry's twelve visitor categories (`docs/site-registry.json`
`groups`, defined in the monorepo's `scripts/generate-registry.py`), in registry order, each a
`.card-group` with `id` and `data-group` set to the category id. Every retired section id
survives as an `.anchor-alias` span inside its new home (`#group-fun` lands in Play), so old links
still land. The archive is its own group with `data-parent="neorgon"`. Play's tabletop tools sit
under an "On the table" shelf label.

`python3 tools/build-categories.py` (stdlib only, needs the monorepo around the hub) writes, from
the registry plus the hub's own cards: `css/categories.css` (each category's accent and icon as
tokens), the board, the twelve static pages at `/<id>/index.html` (icon, name, definition, its
tools with one line and facets, app cards included, a crumb to `/?c=<id>`, canonical and social
tags, the Header and Footer Kits) and the sitemap entries. On a category page the iPhone and Android facets sit only on app cards when the category lists
the app, so the web tool and its app read apart (HeadPain and HeadPain for iPhone); the Neorgon
page is titled "News, apps and code" (`PAGE_NAMES`). `--check` writes nothing and exits 1
when anything is stale, when a section's label or accent disagrees with the registry, or when an
app in `../apps-site/data/apps.json` lacks a card in its category linking to its page. **Run it
after any card edit**: a category page reads its cards from index.html. The monorepo's
`scripts/validate-registry.py --hub` checks the other direction (every card in its registry
category, Soon cards matching the registry).

**App cards** (`.site-card.app-card`, `data-card-id="app-<id>"`) put each phone app in its job
category with an iPhone or Android chip, linking to the app's page; an app not yet on sale carries
`data-status="soon"` but keeps its link, since its page exists (palette.js opens it).

Not in this table because they are **vendored kit files**: `neorgon-header.js`,
`neorgon-footer.js`, `neorgon-auth.js`, `neorgon-auth-sites.js`, `neorgon-persist.js`,
`neorgon-dom.js` and `neorgon-workspace-{core,codec,wire,inflate}.js`. Never edit them here;
edit `packages/neorgon-ui/` and re-run that kit's sync script.

### The Workspace page (`workspace/`)

`neorgon.com/workspace/` is the one place a visitor edits their settings (the `neo_me`
cookie), who they are, their people and teams, imports and exports `neorgon-workspace.json`,
and clears it; it also serves the planning tools' round trips (`#save=` review, `#pick`
share). Contract: `docs/plans/2026-11-03-neorgon-workspace.md` in the monorepo; kit:
`packages/neorgon-ui/workspace/README.md`. **The one part of this repo that uses ES modules**
(`workspace/js/`, entry `app.js`), importing the vendored kits from `/js/`.

- Storage is neorgon.com's `neo-ws:workspace` (Persist Kit envelope of `{ stamp, ws }`); every
  write takes a new stamp and rewrites the `neo_ws` cookie (`workspace/js/store.js`).
- Every value is untrusted: workspace data reaches HTML only through the `html` tagged template in
  `workspace/js/util.js`, which escapes each interpolation. Do not add another `innerHTML` path.
- Its CSP is stricter than the hub's (`script-src 'self'`, `connect-src 'none'`) and
  `neo-analytics` is off: review links carry names and emails in the fragment.
- The hub's Settings panel links it with a plain `.settings-link` row in `index.html`.

### Global window flags (cross-module communication)

- `window._neoSoundEnabled`: boolean, set by settings.js
- `window._neoPreviewsEnabled`: boolean, set by settings.js
- `window._neoSound`: sound effect object from sound.js
- `window._neoSoundPing(freq, vol)`: from sound.js
- `window._neoSoundDiscover()`: from sound.js
- `window._neoMakeEcho(card)`: from recent.js, the safe-clone helper both shelves use
- `window._neoFavorites`: from favorites.js: `{ list(), has(id), isPinned(id), toggle(id), pin(id), clear() }`. `toggle` and `pin` return `true` on / `false` off / **`null` when the id names nothing in the catalog**, three outcomes, because `false` for both "removed" and "not a tool" is how a caller reports a removal that never happened. `pin` on an unsaved tool saves it in the same gesture
- `window._neoTags`: from tags.js: `{ refresh(), state(cardId) }`. `state` returns what the row decided (`{ tags, clipped, hidden, open }`) so a check can assert the outcome without reimplementing the measurement, which is the only way to test a layout that depends on rendered text width
- `window._neoCollapse`: from collapse.js: `{ expand(groupId), isOpen(groupId) }`. `expand` opens a collapsed group and returns whether it knew the id. Used by `terminal.js` `open <cat>` so a jump never lands on a heading with nothing under it. Chip clicks and fragment jumps are handled inside collapse.js itself
- `window._neoMusicSwitch(mode)`: from music.js, called by settings.js when background changes
- `window._neoBgSync(mode)`: from settings.js, called by terminal.js to sync picker state
- `window.matrixOn/Off/Kill`, `window.interventionOn/Off/Kill`, `window.evangelionOn/Off/Kill`, `window.eggOn/Off/Kill`: background control from the four non-default background modules. settings.js calls `Off` on the outgoing mode when switching to `stars` and `Kill` on all four otherwise
- `window._neoFresh30`: from recent.js, the count of tools shipped inside the 30-day window. **The one owner of that number.** It had four implementations and two answers: the old hero inline script said 17, the old rail said 16, and the terminal's banner and `stats` said 17 again. The two causes were invisible to a reader, one copy had no notion of `data-recent="off"` and compared ISO strings against a local-clock cutoff while recent.js does fractional-UTC-day arithmetic. `freshCount` is the number a visitor can audit, because it is the number of `New` badges the same loop stamped. terminal.js prefers this and falls back to counting for itself

### Convex backend

Two consumers, two clients, deliberately unconnected. Schema in `convex/schema.ts`:
- `users` table: `username`, `passwordHash` (indexed by username)
- `loginAttempts` table: rate-limit tracking per identifier
- the `interference` row that `interfere` writes and `interference.js` watches

Convex URL: `https://quaint-cobra-151.convex.cloud`.

`terminal.js` lazy-loads `ConvexHttpClient` from `esm.sh` **only when the terminal is
opened**, for the admin `login`. `interference.js` loads the WebSocket `ConvexClient`
**20 seconds into every visit** so it can subscribe, which is why "Convex is only fetched when
the terminal opens" is false and was false from the day that module shipped. Measured with
the terminal never opened, once the 20s timer fires: 15 requests to esm.sh, one open socket.

### The two logins in the terminal

They grant different things and are not linked. Getting this wrong is a privilege
escalation, so it is stated rather than implied:

| Command | Account | Grants |
|---|---|---|
| `signin` / `signout` / `sites` | the visitor's **Clerk** account, via the Neorgon Auth Kit | identity only. `whoami` reports it, `sites` lists their Neorgon sites |
| `login <u> <p>` / `logout` | the Convex `users` table | the admin commands: `ghost`, `broadcast`, `interfere` |

**A Clerk session must never satisfy the `authCommands` gate.** Clerk sign-up is open
across the fleet, so anyone who can register an email would inherit `interfere`. The
`users` table has no Clerk-id column and inventing one is not a login command's job.
`whoami` reports both identities and is `async` for that reason.

The Auth Kit is adopted here (`css/neorgon-auth.css`, `js/neorgon-auth.js`,
`js/neorgon-auth-sites.js`, vendored by `packages/neorgon-ui/sync-auth.sh`) with **no
`.neo-auth` header slot on purpose**: the terminal is the hub's only account-gated
surface, so a "Sign in" button on the fleet's front door would be an affordance leading
nowhere. Putting it back is one documented line of HTML, noted beside the kit's head
block in `index.html`. The apex hub is excluded from the generated catalogue because
`authkit.py site_id()` requires a `<sub>.neorgon.com` host, so adopting it here triggers
no fleet-wide regeneration. A production Clerk key **refuses localhost by design**, so
completing a sign-in cannot be exercised locally; the kit warns and says why.

### Card data model

Each tool card in HTML has:
- `data-card-id`: unique slug matching `PREVIEW_MAP` in previews.js and the registry's `card_id` (monorepo `docs/site-registry.json`)
- `data-added="YYYY-MM-DD"`: the day it shipped. Drives the New line, the `?c=new` view and the self-expiring `New` badge (recent.js); no separate list to maintain
- `data-status="soon"`: the tool's subdomain is reserved but serves nothing yet. The card is a `<div class="site-card soon-card">` with a `.soon-badge` where the arrow goes, **no `href`** (so it cannot navigate to a 404) and **no `data-added`** (nothing shipped). One attribute, read by every module that counts or navigates: the board counts and the search denominator skip it, the New line and the `New` badge skip it, palette.js shows a Soon chip and scrolls to the card instead of opening it, terminal.js keeps it out of `liveTools()` and has `goto` report the state. Search still finds it, and the search line reads `N of M tools · 1 coming soon`. To ship it: `<div>` → `<a href>`, badge → `.card-arrow`, drop `data-status`, add `data-added`
- `data-status="archived"`: the tool still works and the domain is still up, but it is no longer what we would point someone at. The third card state, after live and Soon, and it fails the *opposite* way: a Soon card cannot be opened, an archived card can. It keeps its `href`, its arrow and its `data-added`, and gains an `.archived-badge`, a `.card-superseded` line naming what replaced it, a dashed border, a desaturated icon and a resting dim. It leaves every count that means a recommendation (the board counts, the search denominator, `stats`, `random`, `liveTools()`, the New line and the `New` badge) and stays fully findable: search scores it by name, `goto` and `whois` resolve it, the palette shows an `Archived` chip. The search line gets its own `N archived` segment for the same reason `soon` and `external` have one, a query that puts a card on screen must never report zero. Archived cards live in the **Archive** group at the foot of the catalog. Styling selectors are `.site-card.archived-card`, **not** `.archived-card`: that block sits above `.site-card` in `style.css` and at equal specificity the later rule wins. **The resting dim goes on the icon tile (`.card-icon-wrap`), never on the card or its text**, via `--card-rest-dim` (`.72` archived, `.78` Soon). On `.card-content` it dimmed every word under 4.5:1. Every catalog card runs `cardEnter` with `forwards`, and a filling animation's `to { opacity: 1 }` outranks a normal declaration on the same element, so `opacity` set on `.site-card` is inert. `.soon-card { opacity: .78 }` shipped dead for as long as Soon cards existed, and the hover rule that "restored" it was restoring nothing
- `.card-name`, `.card-desc`, `.card-domain`, `.card-tag`: searchable text fields
- `--card-glow` / `--card-accent` CSS custom properties: per-card neon colour

`data-card-id` is the join key across search.js, previews.js, cards.js and sortable.js. The rail's clones therefore carry **`data-echo-id`** instead, same value, different attribute, which is what keeps a cloned card out of the search index, the drag-reorder, and the "N of M tools" count. Anything that walks cards should either scope itself to `#tools` or filter out `.site-card--echo`.

`data-home-group` is the other cross-module attribute, stamped on every catalog card by
search.js at load and holding the `id` of the `.card-group` the card belongs to. **Ask it,
not the DOM tree, for a card's category.** While a search is active every matched card has
been reparented into `#catalogSearchMerged`, so `closest('.card-group')` answers "Matches"
for all of them, which is how the terminal's `whois` came to report a Social tool as
`category  Matches`.

### Group-level attributes

Set on a `.card-group`, read by the modules named:

| Attribute | Read by | Meaning |
|---|---|---|
| `data-collapsed="true"` | `collapse.js` | Ships closed behind a toggle. On **Archive** |
| `data-parent="<id>"` | `views.js`, `catnav.js` | A sub-group shown with its parent category's view and chip. On **Archive** (`neorgon`) |
| `data-keywords` | `search.js` | The section's fallback search vocabulary |
| `data-recent="off"` | `recent.js` | Out of the New line, the `?c=new` view **and** the `New` badge. On **UI Lab** and **Archive** |

The Archive group has no tile and no rail chip of its own: it belongs to Neorgon, and the Neorgon view shows it. Its cards stay findable by name.

Multi-tool cards (`.site-card.multi-tool`) show a `.card-subtool-popup` on click. Ghost cards (`.ghost-card`) are locked until clicked, then play an unlock sound.

### The favourites shelf

One section sits between the fold and `#tools`, hidden until it has something to show, built
from **clones** via `_neoMakeEcho` (localStorage `neorgon-favorites`, owned by the visitor). It is
one horizontal row at every width; the trailing mask fade appears only when something is off to
the right (`.is-scrollable`), and once scrolled, passed cards travel into the left page margin
(`.is-scrolled`; full reasoning in the grid comment in `style.css`). The "Recently shipped"
shelf that used to sit beside it became the `?c=new` view on 2026-11-14.

Clones carry `data-echo-id`, never `data-card-id`, which is what keeps them out of the search
index, the counts, the drag-reorder, the command palette and the terminal's catalog.
**Favoriting a tool must not move a number on the page**: if it does, something started counting
`.site-card` without either scoping to `#tools` or filtering `.site-card--echo`.

**The control strip** (`.card-tools`) sits bottom-right, opposite the arrow,
the arrow means "go there", the strip means "keep this", and the two never
share a corner. It holds the star, the pin (only on a saved card) and, in the
favorites shelf, a drag handle. The glyphs are unboxed: the surface is per
control (a 28px hit box plus a hover chip each), not a shared pill, and
secondary controls collapse to zero width at rest and grow on hover, so the
row is only as wide as it has something to say. A saved card keeps its star
visible at rest. That is the state readout, together with the gold rim.
A collapsed control is never a Tab stop: the pin carries `tabindex="-1"` and
`aria-hidden` until its tool is saved (`sync()` in favorites.js), because an unsaved
card's pin has zero width and 86 of them were focus nobody could see.

**The arrow is also a control**: clicking it opens the tool in a new tab
(delegated capture-phase listener in `cards.js`), while the rest of the card
stays same-tab. It is deliberately pointer-only and `aria-hidden`: Cmd or
Ctrl+Enter on the focused card is the keyboard path to a new tab, and a
focusable arrow would add ~55 tab stops for no new ability. Saving a tool
fires a one-shot discovery burst (`favorites.js` + `.fav-burst` in
`style.css`); the first save ever plays `_neoSoundDiscover`, later saves keep
the quiet ping.

Each control is a `<span role="button" tabindex="0">`, not a `<button>`,
because a card is an `<a>` and nesting a button in a link is invalid. Clicks
are intercepted and `stopPropagation()`d so activating one never follows the
link, the same interception `cards.js` uses for multi-tool cards. Known
trade-off: a screen reader announces buttons inside a link. The alternative was
wrapping all 50 cards in a slot element, which breaks the card reparenting in
`search.js` and the drag targets in `sortable.js`.

**Saved / pinned are border states, not just icons**. A warm rim plus the
card's existing `::after` top hairline held on, and for pinned a brighter rim
and a corner wash. That reads across a grid at a glance; a 15px star does not.

**Ordering.** Favorites store as `[{ id, pinned }]` (a bare array of ids is the
v1 shape and still loads). Pinned sort to the front; drag and the arrow keys
both reorder *within* a band, never across it, `onMove` refuses the crossing
live, so a card stops at the edge instead of snapping back after the drop.

`Sortable.create` on the shelf sets **`forceFallback: true`**, unlike
`sortable.js` on the catalog. These cards are anchors, and native HTML5
drag-and-drop on an anchor is the browser's own "drag this link" gesture
competing for the same motion. The fallback path never starts a native drag.
It is also the only path a synthetic pointer sequence can exercise, so the
drag is testable.

### User preferences

Stored in `localStorage` key `neorgon-prefs`:
```json
{ "sound": true, "glow": true, "previews": false, "bg": "stars" }
```
`bg` values: `"stars"` | `"matrix"` | `"intervention"` | `"evangelion"` | `"egg"`

Other keys the page owns:

| Key | Owner | Shape |
|---|---|---|
| `neorgon-favorites` | favorites.js | `[{ id, pinned }]` |
| `neorgon-collapsed` | collapse.js | `{ "group-archive": "open" }`, deviations from the shipped default only |
| `neorgon-term-login` | terminal.js | ISO timestamp of the previous terminal open, for the banner's `Last login` |
| `neorgon-ghost` | terminal.js / entrance.js | ids hidden by the admin `ghost` command |

### Adding a new tool card

1. Add card HTML in `index.html` with a unique `data-card-id`, a `data-added="YYYY-MM-DD"` ship date, appropriate `--card-glow`/`--card-accent`, and an SVG icon in `assets/icons/`.
2. Put it in the section of its registry category (`group` in the monorepo's `scripts/generate-registry.py`), then run `python3 tools/build-categories.py` so its category page lists it.
3. Record its preview: `cd ../og-studio-site && node scripts/record-gif.mjs <card-id> --light --deploy`. That writes `assets/previews/<card>.gif` at the card-box format and adds the `PREVIEW_MAP` entry itself, so neither is a manual step. Then `make check` to confirm.
4. Register the new icon file in `assets/icons/`.

Tags are the strongest signal search.js has (a word-start hit on a tag outranks a loose name
match), so give a card as many as it genuinely deserves: `tags.js` shows one line and hides
the rest behind `+N`, and the hidden ones are still indexed and still read aloud. Prefer an
existing tag over a near-synonym, and keep them plural-consistent with what is already there.
A `Game`/`Games` split is two tags for one subject and it dilutes both; seven such pairs were
merged on 2026-09-18, and a check for the remaining ones is a normalise-and-bucket over
`.card-tag` text.

The board counts, the rail, the palette and the terminal all read the DOM, so they pick the card up with no further edits. No page states a typed count any more, so there is nothing to update for the number; `make check` fails if a count or an age comes back into the crawler copy.

If the subdomain is reserved but nothing is served there yet, add it as a **Soon card** instead (`data-status="soon"`, see the card data model above) and skip steps 3. A card that links to a domain we have not published sends visitors to a 404; a Soon card says so on its face and cannot.

### Archiving a tool

When a tool is superseded but the domain stays up (Skill Map, replaced by Pathfinder):

1. Move the card into the **Archive** group at the foot of `index.html`. Keep the `href` and `data-added`, add `data-status="archived"` and the `archived-card` class, and recolour `--card-glow` / `--card-accent` to the archive grey `#8b8fa3`.
2. Swap the tags row's neighbour: add an `.archived-badge` in `.card-top` before the arrow, and a `.card-superseded` line saying what replaced it and why. Name the replacement, "deprecated" on its own tells a visitor nothing about where to go instead.
3. Run `python3 tools/build-categories.py`, so its category page drops it.
4. Run `make check` and stage the regenerated `docs/icon-sheet.html`, the sheet groups icons by section and accent, so moving a card changes it.

Everything else follows from `data-status="archived"`: the counts, the rail, the badge, the palette chip and the terminal all read the attribute.

### Analytics (kit-owned, do not add per-page tags)

Removed 2026-08-20: the per-page Plausible and Google Analytics tags this section
used to require. Analytics now lives in the vendored Header Kit
(`js/neorgon-header.js`, canonical `packages/neorgon-ui/header/header.js`):
GoatCounter (pageviews + share-arrival events) and Cloudflare Web Analytics
(pageview baseline), both inert until the two constants at the top of the
canonical kit file are set. Do not add analytics script tags to any page; when
the beacons are enabled, the page's CSP needs `https://gc.zgo.at` and
`https://static.cloudflareinsights.com` in `script-src` plus the GoatCounter
endpoint and `https://cloudflareinsights.com` in `connect-src`. Rationale and
rollout: `docs/plans/2026-08-20-agent-ready-platform-plan.md` (W0).
