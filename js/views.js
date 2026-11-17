/* ── Views: the category board, ?c= and ?q= ────────────────────────────────────
   One filter for the whole catalog, by membership. A view is one of:

     a category id    the cards in that section (planning, ai, play, ...)
     apps             the phone apps, wherever they live, and the apps catalog
     new              the newest tools, the list js/recent.js keeps
     ''               everything

   Every control that names a view carries `data-cat` and `aria-pressed`: the
   board's tiles, the Phone apps chip, the New toggle, and the rail's chips that
   js/catnav.js builds. This file is the only one that changes the view, so the
   pressed state, the address and the catalog cannot disagree.

   A category control never runs a text search. The old hero pills typed their
   label into the search field, so Planning returned Glass Box ("planning
   mode") and the archived Skill Map. Membership is read from the catalog's own
   sections (data-home-group, stamped by js/search.js), so a card is in a view
   because it sits under that heading, and for no other reason.

   The address: ?c=<view> is pushed on a click, so Back undoes a filter; ?q= is
   replaced as the visitor types (search.js announces every change through a
   `neorgon:search` event), so typing does not flood the history. Both are read
   on load and on Back and Forward. A fragment (#ai, or an old #group-fun) is
   left to the browser and to js/catnav.js: it scrolls, it does not filter.
─────────────────────────────────────────────────────────────────────────────── */
(function () {
  var catalog = document.getElementById('tools');
  if (!catalog) return;

  var groups = Array.from(catalog.querySelectorAll(':scope > .card-group[data-group]'))
    .filter(function (g) { return g.id !== 'catalogSearchMerged'; });
  var categories = groups.filter(function (g) { return g.dataset.group !== 'archive'; });
  var categoryIds = categories.map(function (g) { return g.id; });
  var status = document.getElementById('viewStatus');
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  var current = '';
  var listeners = [];

  function label(group) {
    return ((group.querySelector('.group-label') || {}).textContent || '').trim();
  }

  function groupOf(card) {
    var id = card.dataset.homeGroup;
    var home = id ? document.getElementById(id) : null;
    return home || card.closest('.card-group');
  }

  function newIds() {
    return Array.isArray(window._neoNewIds) ? window._neoNewIds : [];
  }

  function isView(id) {
    return id === '' || id === 'apps' || id === 'new' || categoryIds.indexOf(id) >= 0;
  }

  /* The membership test, published for search.js. */
  function matches(card, view) {
    view = view === undefined ? current : view;
    if (!view) return true;
    if (view === 'apps') return card.classList.contains('app-card') || card.dataset.cardId === 'apps';
    if (view === 'new') return newIds().indexOf(card.dataset.cardId) >= 0;
    var group = groupOf(card);
    if (!group) return false;
    return group.id === view || group.dataset.parent === view;
  }

  function viewLabel(view) {
    view = view === undefined ? current : view;
    if (view === 'apps') return 'Phone apps';
    if (view === 'new') return 'New';
    var g = document.getElementById(view);
    return g ? label(g) : '';
  }

  function cardsOf(group) {
    return Array.from(group.querySelectorAll('.site-card[data-card-id]'))
      .filter(function (c) { return c.style.display !== 'none'; });
  }

  /* ── Counts ─────────────────────────────────────────────────────────────
     A data label, computed from the catalog: the tools in that view a visitor
     can open today. Soon and archived cards, the external profiles (GitHub,
     GitLab, Docker Hub), locked ghosts and shelf clones are shown but not
     counted, and the Phone apps chip counts apps, not the catalog card that
     lists them. search.js reads the same countable() for its "N of M" line,
     so a tile and the line under the search can never disagree. Never typed
     into the HTML, so a card shipped, moved or ghosted moves the number. */
  function countable(card) {
    return !card.classList.contains('external-card') &&
           !card.classList.contains('ghost-card') &&
           !card.classList.contains('site-card--echo') &&
           card.dataset.status !== 'soon' &&
           card.dataset.status !== 'archived' &&
           card.style.display !== 'none';
  }

  /* Counted in a view: open today, a member, and for Phone apps an app. */
  function counted(card, view) {
    view = view === undefined ? current : view;
    if (!countable(card) || !matches(card, view)) return false;
    return view !== 'apps' || card.classList.contains('app-card');
  }

  function countOf(view) {
    var n = 0;
    groups.forEach(function (g) {
      if (g.dataset.group === 'archive') return;
      cardsOf(g).forEach(function (c) { if (counted(c, view)) n++; });
    });
    return n;
  }

  function noun(view, n) {
    if (view === 'apps') return n === 1 ? ' app' : ' apps';
    return n === 1 ? ' tool' : ' tools';
  }

  function paintCounts() {
    document.querySelectorAll('[data-cat] [data-board-count]').forEach(function (slot) {
      var control = slot.closest('[data-cat]');
      var n = countOf(control.dataset.cat);
      slot.textContent = '';
      var num = document.createElement('span');
      num.textContent = n;
      var word = document.createElement('span');
      word.className = 'visually-hidden';
      word.textContent = noun(control.dataset.cat, n);
      slot.appendChild(num);
      slot.appendChild(word);
    });
  }

  /* ── Applying a view ────────────────────────────────────────────────────
     A category hides whole sections; a cross-category view (apps, new) hides
     cards and then any section, or shelf, left empty. Its own class, never
     the search's (`search-hidden`, `group-hidden`), so a query and a view can
     both be on and each can be undone without touching the other. */
  function apply() {
    var cross = current === 'apps' || current === 'new';
    groups.forEach(function (g) {
      var inCategory = !current || cross || g.id === current || g.dataset.parent === current;
      var anyShown = false;
      g.querySelectorAll('.sites-grid').forEach(function (grid) {
        var shown = 0;
        grid.querySelectorAll('.site-card[data-card-id]').forEach(function (c) {
          var hide = cross && !matches(c);
          c.classList.toggle('view-hidden', hide);
          if (!hide && c.style.display !== 'none') shown++;
        });
        var empty = cross && shown === 0;
        grid.classList.toggle('view-hidden', empty);
        var shelf = grid.previousElementSibling;
        if (shelf && shelf.classList.contains('shelf-label')) shelf.classList.toggle('view-hidden', empty);
        if (shown) anyShown = true;
      });
      g.classList.toggle('view-hidden', !inCategory || (cross && !anyShown));
    });

    document.querySelectorAll('[data-cat]').forEach(function (control) {
      if (!control.matches('button')) return;
      control.setAttribute('aria-pressed', String(control.dataset.cat === current));
    });
    document.body.classList.toggle('view-active', !!current);
    if (current) document.body.dataset.view = current;
    else delete document.body.dataset.view;
  }

  function announce() {
    if (!status) return;
    status.textContent = current
      ? 'Showing ' + viewLabel() + ': ' + countOf(current) + noun(current, countOf(current)) + '.'
      : 'Showing every category.';
  }

  /* ── The address ────────────────────────────────────────────────────────── */
  function readUrl() {
    var params = new URLSearchParams(location.search);
    var c = (params.get('c') || '').toLowerCase();
    return { c: isView(c) ? c : '', q: params.get('q') || '' };
  }

  function writeUrl(changes, push) {
    var url = new URL(location.href);
    Object.keys(changes).forEach(function (k) {
      if (changes[k]) url.searchParams.set(k, changes[k]);
      else url.searchParams.delete(k);
    });
    if (url.href === location.href) return;
    try {
      history[push ? 'pushState' : 'replaceState'](history.state, '', url.href);
    } catch (e) { /* a sandboxed frame can refuse; the view still applies */ }
  }

  /* Bring the filtered catalog into view when it starts below the reading
     area, which on a phone is every time: the board fills the first screen.
     The rail is a fixed bar that appears once the board has scrolled away, so
     the jump parks the catalog under the header and that bar. */
  function reveal() {
    var top = catalog.getBoundingClientRect().top;
    if (top > 0 && top < window.innerHeight * 0.55) return;
    var header = document.querySelector('.header-bar');
    var rail = document.getElementById('catRail');
    var railH = rail && !rail.hidden ? rail.offsetHeight : 0;
    var dest = top + window.scrollY - railH - 8;
    /* The Header Kit hides an autohide bar on any scroll down past 80px, and
       the rail then docks at the top; counting the bar here would leave its
       height as an empty band above the catalog. */
    var hides = header && (header.getAttribute('data-header-autohide') === 'on' ||
                           header.getAttribute('data-header-mode') === 'app');
    var headerH = header ? header.getBoundingClientRect().height : 0;
    if (!(hides && dest > window.scrollY && dest > 80)) dest -= headerH;
    window.scrollTo({
      top: Math.max(0, dest),
      behavior: reduced.matches ? 'auto' : 'smooth'
    });
  }

  /* After a keyboard press the tile is off screen once the catalog is in
     view, so focus moves to the first section heading that is showing; the
     next Tab then walks the filtered cards instead of jumping back up. */
  function focusResults() {
    var first = groups.filter(function (g) { return !g.classList.contains('view-hidden'); })[0];
    var heading = first && first.querySelector('.group-label');
    if (!heading) return;
    if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
    try { heading.focus({ preventScroll: true }); } catch (e) { heading.focus(); }
  }

  function set(view, opts) {
    opts = opts || {};
    view = isView(view) ? view : '';
    var changed = view !== current;
    current = view;
    apply();
    if (opts.push !== false && changed) writeUrl({ c: view }, true);
    if (changed) {
      announce();
      document.dispatchEvent(new CustomEvent('neorgon:view-change', { detail: { view: view } }));
      listeners.forEach(function (fn) { try { fn(view); } catch (e) { /* a listener's bug stays its own */ } });
      if (window._neoSoundPing) window._neoSoundPing(view ? 880 : 520, 0.02);
    }
    if (opts.scroll && view) reveal();
    if (opts.keyboard && view) focusResults();
    return changed;
  }

  window._neoView = {
    get: function () { return current; },
    set: set,
    matches: function (card) { return matches(card); },
    label: function (view) { return viewLabel(view); },
    count: countOf,
    counted: function (card) { return counted(card); },
    categories: function () { return categoryIds.slice(); },
    onChange: function (fn) { listeners.push(fn); }
  };

  /* ── Controls ───────────────────────────────────────────────────────────
     Delegated, so the rail's chips (built later by catnav.js) need no wiring
     of their own. A pressed control is a toggle: pressing it again shows
     everything. */
  document.addEventListener('click', function (e) {
    var control = e.target.closest && e.target.closest('button[data-cat]');
    if (!control || control.closest('#termOverlay')) return;
    var view = control.dataset.cat;
    var next = view && view === current ? '' : view;
    /* detail 0 is a press by keyboard (Enter or Space), not a pointer. */
    set(next, { scroll: !!next, push: true, keyboard: e.detail === 0 && !control.closest('#catRail') });
  });

  document.addEventListener('neorgon:search', function (e) {
    writeUrl({ q: e.detail && e.detail.q ? e.detail.q : '' }, false);
  });

  window.addEventListener('popstate', function () {
    var want = readUrl();
    set(want.c, { push: false });
    if (window._neoSearch) window._neoSearch.set(want.q);
  });

  /* A fragment that points into a hidden section (an old link to #group-fun
     while Learning is on) would land on nothing; drop the view first. Run on
     a hash change and once at first paint, for a link that carries both. */
  function dropViewForHash() {
    var target = location.hash.length > 1 && document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (target && current && target.closest('.view-hidden')) {
      set('', { push: false });
      writeUrl({ c: '' }, false);
      target.scrollIntoView({ block: 'start', behavior: 'auto' });
    }
  }
  window.addEventListener('hashchange', dropViewForHash);

  /* ── First paint ─────────────────────────────────────────────────────── */
  paintCounts();
  var initial = readUrl();
  if (initial.c) set(initial.c, { push: false });
  else apply();
  dropViewForHash();
  if (initial.q && window._neoSearch) window._neoSearch.set(initial.q);

  /* recent.js publishes the New list after this file runs on some loads;
     count it once it exists. */
  document.addEventListener('neorgon:recent-ready', function () {
    paintCounts();
    if (current === 'new') apply();
  });
})();
