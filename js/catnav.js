/* ── Category rail ────────────────────────────────────────────────────────────
   The twelve categories, sticky over the catalog, with "All" in front. Each
   chip is the same filter as the board's tile (js/views.js owns what a click
   does, through the chips' `data-cat`); this file builds the chips, keeps the
   sticky offsets, and lights the section being read while nothing is
   filtered.

   Built from the DOM rather than a hardcoded list, so a section's label,
   colour and icon come from the one place the page states them. The archive
   is not a chip: it belongs to Neorgon, and the Neorgon chip shows it.

   No counts here: the board above says how many, and twelve numbers in a
   sticky bar are noise over cards the visitor can already see.

   The rail is a fixed bar that stays out of sight while the board is on
   screen (the same twelve controls twice, a hundred pixels apart, only made
   the fold heavier) and slides in once the fold has scrolled under the
   header. It takes no room in the flow, so it never pushes the catalog.
─────────────────────────────────────────────────────────────────────────────── */
(function () {
  var rail = document.getElementById('catRail');
  var inner = document.getElementById('catRailInner');
  if (!rail || !inner) return;

  var groups = Array.from(
    document.querySelectorAll('#tools > .card-group[data-group]:not(#catalogSearchMerged)')
  ).filter(function (g) {
    /* A chip pointing at an empty section is worse than no chip. */
    return g.dataset.group !== 'archive' && g.querySelectorAll('.site-card[data-card-id]').length > 0;
  });

  if (groups.length < 2) return;

  var chips = [];

  function chip(cat, text, color) {
    var el = document.createElement('button');
    el.type = 'button';
    el.className = 'cat-chip';
    el.dataset.cat = cat;
    el.setAttribute('aria-pressed', 'false');
    if (color) el.style.setProperty('--chip-color', color);
    if (cat) {
      var icon = document.createElement('span');
      icon.className = 'cat-icon';
      icon.setAttribute('aria-hidden', 'true');
      el.appendChild(icon);
    }
    var label = document.createElement('span');
    label.className = 'cat-chip-label';
    label.textContent = text;
    el.appendChild(label);
    inner.appendChild(el);
    return el;
  }

  var all = chip('', 'All', '');
  all.classList.add('cat-chip--all');

  groups.forEach(function (group) {
    var labelEl = group.querySelector('.group-label');
    if (!labelEl || !group.id) return;
    /* .group-label holds a decorative icon span; take its text only. */
    var text = (labelEl.textContent || '').trim();
    var color = group.style.getPropertyValue('--group-color').trim();
    chips.push({ el: chip(group.id, text, color), group: group });
  });

  if (!chips.length) return;
  rail.hidden = false;

  /* ── At rest while the fold shows ───────────────────────────────────── */
  var fold = document.querySelector('.fold');
  function syncRest() {
    if (!fold) return;
    var header = document.querySelector('.header-bar');
    var line = header ? header.getBoundingClientRect().bottom : 0;
    /* Shown once the bar would only cover the fold's last few pixels, which
       is also where a view's reveal() parks the catalog. */
    rail.classList.toggle('cat-rail--rest',
      fold.getBoundingClientRect().bottom > Math.max(line, 0) + rail.offsetHeight + 16);
  }
  syncRest();

  /* On a phone the row scrolls sideways: fade whichever edge has more. */
  function syncEdges() {
    var max = inner.scrollWidth - inner.clientWidth;
    inner.classList.toggle('has-more-start', max > 1 && inner.scrollLeft > 1);
    inner.classList.toggle('has-more-end', max > 1 && inner.scrollLeft < max - 1);
  }
  inner.addEventListener('scroll', syncEdges, { passive: true });
  window.addEventListener('resize', syncEdges);
  syncEdges();

  /* ── Anchor offset ───────────────────────────────────────────────────────
     Three different things scroll to a section: a fragment (#ai, or an old
     #group-fun that now lives inside Play), the terminal's `open <cat>`, and a
     view reveal. All have to clear the sticky header and rail or the heading
     you asked for lands underneath them.

     `scroll-margin-top` is the only offset the *browser's* jump also honours,
     which is why it is used here instead of arithmetic. Chrome re-applies a
     fragment scroll every time layout shifts while the page is still loading,
     so a JS correction gets silently overwritten by the native jump. A
     declared margin means every re-application already lands correctly.

     The value comes from JS rather than CSS because it depends on the live rail
     height, which changes when the chips wrap on narrow screens. */
  function anchorOffset() {
    var header = document.querySelector('.header-bar');
    return rail.offsetHeight + (header ? header.offsetHeight : 0) + 16;
  }

  function targets() {
    return document.querySelectorAll('#tools > .card-group, #tools .anchor-alias, #tools .shelf-label');
  }

  function syncAnchorOffset() {
    var header = document.querySelector('.header-bar');
    var headerH = header ? header.offsetHeight : 0;
    /* The rail's own sticky `top` also depends on the header height, and CSS
       cannot read it. Set it here so both offsets come from one measurement. */
    document.documentElement.style.setProperty('--cat-rail-top', headerH + 'px');
    var offset = anchorOffset();
    targets().forEach(function (g) { g.style.scrollMarginTop = offset + 'px'; });
  }
  syncAnchorOffset();
  window.addEventListener('resize', syncAnchorOffset);

  /* ── Pressed state follows the view ───────────────────────────────────── */
  function paintPressed(view) {
    all.setAttribute('aria-pressed', String(!view));
    chips.forEach(function (c) {
      var on = c.group.id === view;
      c.el.setAttribute('aria-pressed', String(on));
      if (on) keepInView(c.el);
    });
    queueResolve();
  }

  function keepInView(el) {
    var cr = el.getBoundingClientRect();
    var ir = inner.getBoundingClientRect();
    if (cr.left < ir.left || cr.right > ir.right) {
      inner.scrollTo({
        left: el.offsetLeft - inner.clientWidth / 2 + el.offsetWidth / 2,
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
      });
    }
  }

  /* ── Scroll-spy ─────────────────────────────────────────────────────────
     While every category is showing, the chip of the section being read is
     lit (not pressed: nothing is filtered). Lit is an underline, never the
     bordered pill, which belongs to the pressed filter alone, so "All" and
     the section in view never look like two filters at once. Resolved from geometry: the group
     that has most recently passed the reading line is the one you are looking
     at. The line sits a few px below where a jump parks a heading, so the
     group you just jumped to counts as passed rather than as approaching. */
  var current = null;

  function setActive(group) {
    if (group === current) return;
    current = group;
    chips.forEach(function (c) {
      var on = c.group === group;
      c.el.classList.toggle('active', on);
      if (on) {
        c.el.setAttribute('aria-current', 'location');
        keepInView(c.el);
      } else {
        c.el.removeAttribute('aria-current');
      }
    });
  }

  function viewing() {
    return window._neoView ? window._neoView.get() : '';
  }

  function resolveActive() {
    if (viewing()) { setActive(null); return; }
    var line = anchorOffset() + 8;
    var pick = groups[0];
    groups.forEach(function (g) {
      if (g.getBoundingClientRect().top <= line) pick = g;
    });

    /* At the very bottom of the page the reading line stops being reachable:
       a short final section never crosses it. When scrolling has bottomed out,
       the last group *is* what you are looking at. */
    var atBottom = window.innerHeight + window.scrollY >=
                   document.documentElement.scrollHeight - 2;
    if (atBottom) pick = groups[groups.length - 1];

    setActive(pick);
  }

  var spyQueued = false;
  function queueResolve() {
    if (spyQueued) return;
    spyQueued = true;
    requestAnimationFrame(function () { spyQueued = false; syncRest(); resolveActive(); });
  }

  if ('IntersectionObserver' in window) {
    var observer = new IntersectionObserver(queueResolve, {
      rootMargin: '-80px 0px -40% 0px',
      threshold: [0, 0.01, 0.25]
    });
    groups.forEach(function (g) { observer.observe(g); });
  }
  window.addEventListener('scroll', queueResolve, { passive: true });
  window.addEventListener('resize', queueResolve);

  if (window._neoView) {
    window._neoView.onChange(paintPressed);
    paintPressed(window._neoView.get());
  } else {
    queueResolve();
  }

  /* Searching flattens the catalog into one merged grid, so the rail would
     point at hidden sections: it steps aside while a query is live. */
  var bodyObserver = new MutationObserver(function () {
    rail.classList.toggle(
      'cat-rail--suppressed',
      document.body.classList.contains('search-active')
    );
  });
  bodyObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });

  /* ── Deep links ─────────────────────────────────────────────────────────
     `scroll-margin-top` above fixes the offset for the native jump, but the
     rail is `hidden` until this script runs, so a jump that fired before then
     was measured against a shorter page. Re-assert the position once the rail
     exists and once images have settled. Instant, not smooth: this is where
     the page should already have been. Old section anchors are empty
     `.anchor-alias` targets inside the category that took their meaning. */
  if (location.hash.length > 1) {
    var target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (target && target.closest('#tools')) {
      var settle = function () {
        target.scrollIntoView({ block: 'start', behavior: 'auto' });
        queueResolve();
      };
      settle();
      window.addEventListener('load', settle);
    }
  }
})();
