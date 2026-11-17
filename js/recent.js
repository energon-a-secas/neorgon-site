/* ── Recently shipped: the New line ──────────────────────────────────────────
   Reads `data-added="YYYY-MM-DD"` off each card (the date lives next to the
   thing it describes, so adding a tool needs no list kept in sync here) and
   writes three things from one loop:

     - the `New` badge on every card shipped in the last NEW_DAYS days;
     - the New line in the fold: the newest of those, linked, with the day
       each one shipped, after a `New` toggle that filters the catalog to the
       newest RAIL_SIZE tools (js/views.js, ?c=new);
     - `window._neoRecent` / `_neoNewIds` / `_neoFresh30` for the terminal
       and the view.

   It used to build a "Recently shipped" shelf of card clones above the
   catalog, with a count over six visible cards. The shelf became the ?c=new
   view: the same cards, in their own categories, with nothing copied.
─────────────────────────────────────────────────────────────────────────────── */
(function () {
  var RAIL_SIZE = 6;      /* how many tools the ?c=new view shows */
  var NEW_DAYS = 30;      /* a tool stops being "new" after this many days */

  /* ── Safe clone, shared with js/favorites.js ────────────────────────────
     Two shelves now clone catalog cards, and every rule about what makes a
     clone safe is a rule both have to follow: retag the id so the catalog
     modules skip it, drop the inline delay entrance.js wrote, and turn a
     multi-tool card into something that still goes somewhere. Exported
     rather than duplicated, because a second copy of these rules is a
     second chance to get one of them wrong.

     Structure only. What the clone *says* — badges, stamps, stagger — is
     the calling shelf's business, and the two shelves disagree about it. */
  function makeEcho(card) {
    var echo = card.cloneNode(true);
    // Transient previews never belong to a newly created shelf echo.
    echo.querySelectorAll('.card-preview').forEach(function (el) { el.remove(); });
    echo.classList.remove('is-previewing');
    var previewButton = echo.querySelector('.card-preview-toggle');
    if (previewButton) previewButton.setAttribute('aria-pressed', 'false');

    /* cloneNode copies inline styles, and js/entrance.js writes an
       `animation-delay` onto every catalog card. Inherited, that inline value
       beats `.site-card--echo { animation-delay: var(--echo-delay) }` in CSS —
       which is how the rail ended up revealing *after* the whole catalog it
       sits above. A shelf owns its own timing; drop whatever came with the
       clone before anything else reads it. */
    echo.style.animationDelay = '';

    /* Hand the clone a different key so the catalog modules skip it. */
    echo.removeAttribute('data-card-id');
    echo.setAttribute('data-echo-id', card.dataset.cardId);
    echo.classList.add('site-card--echo');

    /* A multi-tool card opens a popup wired by cards.js against
       data-card-id. Without that hook the clone would be a dead <div>, so
       point the echo at the tool's domain and let it behave like a link. */
    if (echo.classList.contains('multi-tool')) {
      var popup = echo.querySelector('.card-subtool-popup');
      if (popup) popup.remove();
      var first = card.querySelector('.card-subtool-popup a[href]');
      var domain = (card.querySelector('.card-domain') || {}).textContent || '';
      var href = first ? first.getAttribute('href') : 'https://' + domain.trim();
      var link = document.createElement('a');
      link.className = echo.className;
      link.setAttribute('href', href);
      link.setAttribute('data-echo-id', card.dataset.cardId);
      link.style.cssText = echo.style.cssText;
      link.innerHTML = echo.innerHTML;
      link.classList.remove('multi-tool');
      echo = link;
    }
    return echo;
  }
  window._neoMakeEcho = makeEcho;


  function parseDate(str) {
    /* Parse as UTC midnight — `new Date('2026-08-06')` is already UTC, but
       building it explicitly avoids the local-timezone off-by-one that bites
       `new Date('2026-08-06 00:00')`. */
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str || '');
    if (!m) return null;
    return Date.UTC(+m[1], +m[2] - 1, +m[3]);
  }

  function daysSince(ts) {
    return (Date.now() - ts) / 86400000;
  }

  /* Real tools only: external destinations, locked ghost cards and unshipped
     Soon cards are not "shipped tools" and would push genuine releases out of
     the New line. A Soon card should have no `data-added` in the first place;
     the check is here because getting that wrong would put an unreleased tool
     after the word "New", which is the one place the page cannot afford to be
     wrong.

     Archived tools are excluded for the same reason read the other way round:
     they shipped, but they are no longer what we recommend, and a New line
     that leads with one is arguing against the catalog behind it.

     A group carrying `data-recent="off"` opts out of every recency surface:
     the New line, the ?c=new view *and* the badge below, since this list
     feeds all three. UI Lab is the
     case it was built for: those tools are reference material, and a visitor
     scanning for what changed does not want a wireframe glossary handed to
     them as news. Group-level rather than per-card so a future reference
     category needs an attribute, not an edit here. */
  var candidates = Array.from(
    document.querySelectorAll('#tools .site-card[data-card-id][data-added]')
  ).filter(function (card) {
    var group = card.closest('.card-group');
    return !card.classList.contains('external-card') &&
           !card.classList.contains('ghost-card') &&
           card.dataset.status !== 'soon' &&
           card.dataset.status !== 'archived' &&
           !(group && group.dataset.recent === 'off');
  }).map(function (card) {
    return { el: card, ts: parseDate(card.dataset.added) };
  }).filter(function (c) {
    return c.ts !== null;
  });

  if (candidates.length === 0) return;

  candidates.sort(function (a, b) { return b.ts - a.ts; });

  /* ── NEW badge on the card in its own category ──────────────────────────
     Stamped on the original, not just the echo, so the badge is still there
     when someone finds the tool by browsing or searching. Expires on its own. */
  function stampBadge(card, ts) {
    if (daysSince(ts) > NEW_DAYS) return false;
    if (card.querySelector('.card-new-badge')) return true;
    var top = card.querySelector('.card-top');
    if (!top) return false;
    var badge = document.createElement('span');
    badge.className = 'card-new-badge';
    badge.textContent = 'New';
    /* The arrow/external glyph sits at the end of .card-top; insert before it
       so the badge reads after the icon rather than displacing the affordance. */
    var arrow = top.querySelector('.card-arrow, .external-badge');
    if (arrow) top.insertBefore(badge, arrow);
    else top.appendChild(badge);
    return true;
  }

  var freshCount = 0;
  candidates.forEach(function (c) {
    if (stampBadge(c.el, c.ts)) freshCount++;
  });

  /* ── The 30-day figure ──────────────────────────────────────────────────
     `freshCount` is the number of `New` badges this loop just stamped, so it
     is the one number a visitor can audit. It is no longer printed on the
     page (the fold carries no count); the terminal's banner and `stats` read
     it, and used to keep a third implementation of the window. The terminal
     prefers this and falls back to counting for itself. */
  window._neoFresh30 = freshCount;

  /* ── The New line ──────────────────────────────────────────────────────
     Only tools inside the badge window, at most three, so the line never says
     "New" over something that shipped a season ago. The day is a date, not an
     age ("12 Nov", never "3 days ago"), so it stays true while the page is
     open in a tab for a week. */
  var shown = candidates.slice(0, RAIL_SIZE);
  var line = document.getElementById('newLine');
  var items = document.getElementById('newLineItems');
  var fresh = candidates.filter(function (c) { return daysSince(c.ts) <= NEW_DAYS; }).slice(0, 3);
  var dayFmt = (function () {
    try { return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }); }
    catch (e) { return null; }
  })();

  function hrefOf(card) {
    return card.getAttribute('href') || card.dataset.href ||
      ((card.querySelector('.card-subtool-popup a[href]') || {}).getAttribute &&
       card.querySelector('.card-subtool-popup a[href]').getAttribute('href')) || '';
  }

  if (line && items && fresh.length) {
    fresh.forEach(function (c, i) {
      var item = document.createElement('span');
      item.className = 'new-line__item';
      var link = document.createElement('a');
      link.href = hrefOf(c.el);
      link.textContent = ((c.el.querySelector('.card-name') || {}).textContent || '').trim();
      item.appendChild(link);
      if (dayFmt) {
        var when = document.createElement('time');
        when.className = 'new-line__date';
        when.dateTime = c.el.dataset.added;
        when.textContent = dayFmt.format(new Date(c.ts));
        item.appendChild(when);
      }
      items.appendChild(item);
    });
    line.hidden = false;
  }

  /* Expose for the terminal's `new` command and for the ?c=new view. */
  window._neoRecent = shown.map(function (c) {
    return {
      id: c.el.dataset.cardId,
      name: ((c.el.querySelector('.card-name') || {}).textContent || '').trim(),
      domain: ((c.el.querySelector('.card-domain') || {}).textContent || '').trim(),
      added: c.el.dataset.added,
      href: hrefOf(c.el)
    };
  });
  window._neoNewIds = shown.map(function (c) { return c.el.dataset.cardId; });
  document.dispatchEvent(new CustomEvent('neorgon:recent-ready'));
})();


/* ── Shelf overflow ───────────────────────────────────────────────────────────
   The favorites shelf is one horizontal row, and the trailing mask fade is
   what says so. A fade over a row that already fits reads as a rendering bug,
   not as an invitation, so the fade is conditional on there actually being
   something off to the right. favorites.js re-renders on every star, drag and
   prune; this observer keeps up with all three. (It served the Recently
   shipped shelf too, until that shelf became the ?c=new view.) */
(function () {
  var grids = ['favShelfGrid']
    .map(function (id) { return document.getElementById(id); })
    .filter(Boolean);
  if (!grids.length) return;

  function measure() {
    grids.forEach(function (g) {
      var over = g.scrollWidth - g.clientWidth > 4;
      g.classList.toggle('is-scrollable', over);
      /* Both classes from one measurement, so they can never disagree; a
         favorites re-render resets scrollLeft and this clears the fade. */
      g.classList.toggle('is-scrolled', over && g.scrollLeft > 2);
    });
  }

  measure();
  window.addEventListener('resize', measure);
  if ('ResizeObserver' in window) {
    var ro = new ResizeObserver(measure);
    grids.forEach(function (g) { ro.observe(g); });
  }
  /* Cards arriving or leaving changes the answer, and favorites does both. */
  var mo = new MutationObserver(measure);
  grids.forEach(function (g) { mo.observe(g, { childList: true }); });

  /* The leading fade and the lit column edge are scroll states (.is-scrolled),
     toggled here rather than styled per frame: the mask must only ever swap
     between discrete class states or it re-rasterizes continuously. */
  grids.forEach(function (g) {
    var raf = null;
    g.addEventListener('scroll', function () {
      if (raf) return;
      raf = requestAnimationFrame(function () {
        raf = null;
        g.classList.toggle('is-scrolled',
          g.classList.contains('is-scrollable') && g.scrollLeft > 2);
      });
    }, { passive: true });
  });
})();
