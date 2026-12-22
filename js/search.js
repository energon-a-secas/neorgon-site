(function () {
  const input = document.getElementById('heroSearch');
  const clearBtn = document.getElementById('searchClear');
  const countEl = document.getElementById('searchCount');
  const noResults = document.getElementById('searchNoResults');
  const catsEl = document.getElementById('searchCats');
  if (!input) return;

  const catalogMain = document.getElementById('tools');
  const mergedGroup = document.getElementById('catalogSearchMerged');
  const mergedGrid = mergedGroup ? mergedGroup.querySelector('.sites-grid') : null;
  const nativeGroups = Array.from(document.querySelectorAll('#tools > .card-group:not(#catalogSearchMerged)'));

  let cards = Array.from(document.querySelectorAll('.site-card[data-card-id]'));
  const ghost = cards.filter(c => c.classList.contains('ghost-card')).map(c => c.dataset.cardId);

  var catalogCardsOrdered = [];
  if (catalogMain) {
    catalogMain.querySelectorAll('.card-group:not(#catalogSearchMerged) .sites-grid').forEach(function (grid) {
      grid.querySelectorAll('.site-card[data-card-id]').forEach(function (card) {
        catalogCardsOrdered.push(card);
      });
    });
  }

  const nativeGridByCard = new WeakMap();
  catalogCardsOrdered.forEach(function (card) {
    nativeGridByCard.set(card, card.parentElement);

    /* The same fact, written where other modules can read it. This file is the
       only one that moves a card out of its category, so it is the only one
       that can say where the card belongs, and a WeakMap says it privately.
       Anything asking "what category is this tool in" via
       `closest('.card-group')` gets `Matches` for every matched card while a
       search is active, which is what made the terminal's `whois` print
       `category  Matches` for a tool whose category is Social. Stamped once at
       load, before any path can reparent anything. */
    var home = card.closest('.card-group');
    if (home && home.id) card.dataset.homeGroup = home.id;
  });

  /* Build searchable index */
  const buildIndex = function() {
    // Update cards collection
    cards = Array.from(document.querySelectorAll('.site-card[data-card-id]'));
    return cards.map(card => {
      const name = (card.querySelector('.card-name') || {}).textContent || '';
      const desc = (card.querySelector('.card-desc') || {}).textContent || '';
      const domain = (card.querySelector('.card-domain') || {}).textContent || '';
      const tags = Array.from(card.querySelectorAll('.card-tag')).map(t => t.textContent);
      return {
        el: card,
        id: card.dataset.cardId,
        /* Per-field, not one blob: the blob cannot tell "the card is called
           Parla" from "the card mentions Parla", and that distinction is the
           whole of the ranking below. */
        name: name.trim().toLowerCase(),
        desc: desc.toLowerCase(),
        domain: domain.trim().toLowerCase(),
        tagText: tags.join(' ').toLowerCase(),
        /* The card's own search vocabulary (`data-keywords`): synonyms and
           subjects its visible copy does not carry. A fallback, read only
           when the query named nothing directly; see `rank`. */
        keywords: (card.dataset.keywords || '').toLowerCase(),
        added: card.dataset.added || '',
        text: [name, desc, domain, ...tags].join(' ').toLowerCase(),
        tags: tags
      };
    });
  };

  const index = buildIndex();

  /* ── Categories ─────────────────────────────────────────────────
     Read from the catalog's own sections, so a category here is exactly the
     set of cards the page shows under that heading and cannot drift from it.
     This list used to be typed out by hand (labels, colours, card ids and a
     keyword blob per section), and it drifted the way the comment above it
     predicted: cards moved, their vocabulary stayed behind, and a category
     click ran a text search that returned other sections' tools.

     Two vocabularies replace the blobs, each living next to what it
     describes: a card's own `data-keywords`, and a section's `data-keywords`,
     which carries the names visitors used before the categories changed
     ("fun", "growth", "lifehacks"). The Archive is left out: an archived tool
     is still found by name, it is simply not a category on offer. */
  function sectionLabel(group) {
    return ((group.querySelector('.group-label') || {}).textContent || '').trim();
  }

  const CATEGORIES = nativeGroups
    .filter(function (g) { return g.dataset.group && g.dataset.group !== 'archive'; })
    .map(function (g) {
      return {
        id: g.id,
        label: sectionLabel(g),
        color: g.style.getPropertyValue('--group-color').trim() || '#818cf8',
        ids: Array.from(g.querySelectorAll('.site-card[data-card-id]')).map(function (c) { return c.dataset.cardId; }),
        keywords: (g.dataset.keywords || '').toLowerCase()
      };
    });

  /* An active category view (js/views.js) narrows a search to its cards.
     Asked through the published API, so this file never learns how a view
     decides membership. */
  function inView(el) {
    var view = window._neoView;
    return !view || !view.get() || view.matches(el);
  }

  /* ── Relevance ───────────────────────────────────────────────────
     There was no ranking at all: matches were emitted in catalog DOM order, so
     "parla" returned six cards with Parla fourth. Two separate defects produced
     that one symptom, and fixing either alone leaves the other visible.

     1. ORDER. Every match now carries a score and the merged grid is filled in
        score order, ship date breaking ties (newest first — the same tie-break
        palette.js already uses).

     2. MEMBERSHIP. Vocabulary is a *fallback*, not an amplifier. It used to be
        enough that the query appeared anywhere in a section's blob for every
        card in that section to be declared a match, which is how one tool's
        name dragged in the five other Social tools. Now vocabulary is read
        only when the query named nothing at all, and first the cards' own
        ("cheatsheet" names no card's visible copy, so it finds Snippets and
        NeoKeys, whose vocabulary carries it), then a category's synonyms
        ("fun" opens Play and Crew). A category's own *label* still expands
        unconditionally: typing "devops" is asking for the DevOps tools.
  ─────────────────────────────────────────────────────────────────── */
  function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  /* Matches at the start of a word, so "par" finds Parla and "box" finds Glass
     Box, while "art" does not find "smart". Prefixes have to keep working —
     this fires on every keystroke, and half a word is the normal state. */
  function wordStart(hay, q) {
    if (!hay) return false;
    return new RegExp('(^|[^a-z0-9])' + escRe(q)).test(hay);
  }

  var SCORE = {
    nameExact:  1000,
    nameWord:    700,
    tagWord:     600,  /* a tag, at a word start: what the tool is ABOUT */
    nameLoose:   560,  /* mid-word, inside a name: often a coincidence */
    catExact:    520,  /* the query IS a category label: "devops" */
    domain:      460,
    desc:        220,
    loose:       120,  /* matched somewhere, mid-word */
    cardKeyword: 100,  /* the card's own vocabulary; only when nothing matched */
    catLabel:     90,  /* part of a label: "dev" → DevOps */
    catKeyword:   80   /* a category's synonyms; only when nothing else matched */
  };

  /* The cascade is ordered by how deliberate the match is, not by which field
     it landed in. `wordStart` on a tag is somebody having declared the subject;
     `indexOf` on a name is a substring that happens to be in there. Ranking the
     second above the first is what put Incident Runbook and Playbook above
     Bouquin for the query "book": two compound words ending in the query,
     against the one card in the catalog whose subject and tag are literally
     Books. A tag hit is above the loose name hit for that reason, and stays
     below `nameWord`, because a tool whose NAME starts with the word is still
     the better answer than one that merely carries the tag. */
  function scoreCard(item, q) {
    if (item.name === q) return SCORE.nameExact;
    if (wordStart(item.name, q)) return SCORE.nameWord;
    if (wordStart(item.tagText, q)) return SCORE.tagWord;
    if (item.name.indexOf(q) >= 0) return SCORE.nameLoose;
    if (wordStart(item.domain, q) || wordStart(item.id, q)) return SCORE.domain;
    if (wordStart(item.desc, q)) return SCORE.desc;
    if (item.text.indexOf(q) >= 0) return SCORE.loose;
    return 0;
  }

  /* Returns the matches in the order they should be shown, plus which
     categories the query lit up (the chip row reads that, not the card list). */
  function rank(q, list) {
    var score = Object.create(null);
    var byId = Object.create(null);
    var hits = [];

    list.forEach(function (item) { byId[item.id] = item; });
    list.forEach(function (item) {
      var s = scoreCard(item, q);
      if (s > 0) { score[item.id] = s; hits.push(item); }
    });

    /* Nothing visible matched: try each card's own vocabulary. */
    if (!hits.length) {
      list.forEach(function (item) {
        if (item.keywords && wordStart(item.keywords, q)) {
          score[item.id] = SCORE.cardKeyword;
          hits.push(item);
        }
      });
    }

    var labelCats = CATEGORIES.filter(function (c) {
      return c.label.toLowerCase().indexOf(q) >= 0;
    });
    var keywordCats = CATEGORIES.filter(function (c) {
      return labelCats.indexOf(c) < 0 && wordStart(c.keywords, q);
    });

    var expanding = labelCats.concat(hits.length ? [] : keywordCats);

    expanding.forEach(function (cat) {
      var base = cat.label.toLowerCase() === q ? SCORE.catExact
               : labelCats.indexOf(cat) >= 0 ? SCORE.catLabel
               : SCORE.catKeyword;
      cat.ids.forEach(function (id) {
        var item = byId[id];
        if (!item) return;
        if (score[id] === undefined) { score[id] = base; hits.push(item); }
        else if (score[id] < base) { score[id] = base; }
      });
    });

    hits.sort(function (a, b) {
      if (score[b.id] !== score[a.id]) return score[b.id] - score[a.id];
      if (a.added !== b.added) return a.added < b.added ? 1 : -1;
      return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
    });

    /* Still nothing: words in any order, synonyms, then spelling
       (js/search-match.js). `how` lets the page say which it was. */
    var how = '', readAs = '';
    if (!hits.length && window._neoMatch) {
      var found = window._neoMatch.find(q, list.filter(function (i) { return i.el.closest('#tools'); }));
      if (found) {
        how = found.how;
        readAs = found.query;
        found.hits.forEach(function (h) { if (byId[h.id]) hits.push(byId[h.id]); });
      }
    }

    var matchedIds = new Set(hits.map(function (h) { return h.id; }));

    /* A category is lit if the query names it, if its synonyms carry the
       query, or if it owns something that matched. The third case is what
       makes the chip row a readout of the result set rather than of the
       query string. */
    var lit = CATEGORIES.filter(function (c) {
      return labelCats.indexOf(c) >= 0 ||
             wordStart(c.keywords, q) ||
             c.ids.some(function (id) { return matchedIds.has(id); });
    });

    return { hits: hits, order: hits.map(function (h) { return h.id; }),
             matchedIds: matchedIds, lit: lit, how: how, readAs: readAs };
  }

  var isFiltering = false;

  /* ── Search / filter ────────────────────────────────────────── */
  /* `order` is the ranked id list. Appending in that order is what puts the
     best match first — the grid renders in DOM order, so ranking that is not
     applied here is ranking nobody sees. */
  function syncCatalogMerge(matchedIds, order) {
    if (!mergedGroup || !mergedGrid || catalogCardsOrdered.length === 0) return;

    nativeGroups.forEach(function (g) {
      g.classList.add('catalog-native-suppressed');
    });

    var cardById = new Map();
    catalogCardsOrdered.forEach(function (card) {
      cardById.set(card.dataset.cardId, card);
      if (matchedIds.has(card.dataset.cardId)) return;
      card.classList.add('search-hidden');
      var home = nativeGridByCard.get(card);
      if (home && card.parentElement !== home) home.appendChild(card);
    });

    (order || []).forEach(function (id) {
      var card = cardById.get(id);
      if (!card) return;
      card.classList.remove('search-hidden');
      mergedGrid.appendChild(card);
    });

    var visibleTools = catalogCardsOrdered.filter(function (c) {
      return matchedIds.has(c.dataset.cardId) && !ghost.includes(c.dataset.cardId);
    }).length;

    mergedGroup.classList.toggle('catalog-merge-empty', visibleTools === 0);
  }

  function restoreCatalogNativeLayout() {
    nativeGroups.forEach(function (g) {
      g.classList.remove('catalog-native-suppressed');
    });
    if (mergedGroup) mergedGroup.classList.add('catalog-merge-empty');
    catalogCardsOrdered.forEach(function (card) {
      card.classList.remove('search-hidden');
      var home = nativeGridByCard.get(card);
      if (home) home.appendChild(card);
    });
  }

  function updateGroupVisibility() {
    if (document.body.classList.contains('search-active')) return;
    nativeGroups.forEach(function (group) {
      var visibleCards = group.querySelectorAll('.site-card[data-card-id]:not(.search-hidden)');
      group.classList.toggle('group-hidden', visibleCards.length === 0);
    });
  }

  function prefersReducedMotion() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  /**
   * After filter DOM updates: FLIP cards that stayed visible (slide into new grid
   * slots); subtle rise-in for newly revealed matches (motion toward search).
   */
  function runFilterMotion(flipPairs, riseEls) {
    if (prefersReducedMotion()) return;
    requestAnimationFrame(function () {
      flipPairs.forEach(function (pair) {
        var el = pair.el;
        var first = pair.first;
        var last = el.getBoundingClientRect();
        var dx = first.left - last.left;
        var dy = first.top - last.top;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;

        el.classList.add('catalog-flip-active');
        el.style.transition = 'none';
        el.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
        requestAnimationFrame(function () {
          el.style.transition = 'transform 0.42s cubic-bezier(0.34, 1.56, 0.64, 1)';
          el.style.transform = '';
          var settled = false;
          function cleanup() {
            if (settled) return;
            settled = true;
            el.classList.remove('catalog-flip-active');
            el.style.transition = '';
            el.style.transform = '';
          }
          el.addEventListener('transitionend', function te(ev) {
            if (ev.propertyName !== 'transform') return;
            el.removeEventListener('transitionend', te);
            cleanup();
          });
          window.setTimeout(cleanup, 520);
        });
      });

      riseEls.forEach(function (el) {
        el.classList.add('catalog-rise-in');
        el.addEventListener('animationend', function onEnd() {
          el.removeEventListener('animationend', onEnd);
          el.classList.remove('catalog-rise-in');
        }, { once: true });
      });
    });
  }

  /* ── Reveal ──────────────────────────────────────────────────────
     Entering search mode drops the favorites shelf, the category board and
     the category rail, so the merged grid lands right under the field. One
     scroll on the *transition* into search mode (never on later keystrokes,
     which would fight the typist) parks the field just under the header and
     gives the whole viewport to matches. Clearing the query returns to
     wherever reading had got to. */
  var preSearchScrollY = null;

  function headerOffset() {
    var raw = getComputedStyle(document.documentElement).getPropertyValue('--cat-rail-top');
    var px = parseFloat(raw);
    return isFinite(px) ? px : 62;
  }

  function revealResults() {
    var wrap = document.querySelector('.hero-search-wrap');
    if (!wrap) return;
    var target = Math.max(0, wrap.getBoundingClientRect().top + window.scrollY - headerOffset() - 12);
    /* Scroll in whichever direction the field is: searching from halfway down
       the catalog has to come back *up*, and an earlier `target <= scrollY`
       guard silently did nothing in exactly that case. */
    if (Math.abs(target - window.scrollY) < 8) return;
    window.scrollTo({
      top: target,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth'
    });
  }

  /* Which categories the query hit, as a chip row beside the count, in
     CATEGORIES order so the row is stable between keystrokes rather than
     reshuffling as matches change. The merged grid drops the section
     headings, so this row is where a result's category is still said. */
  function renderCategoryChips(q, matched) {
    if (!catsEl) return;
    var view = window._neoView && window._neoView.get() ? window._neoView : null;
    if (!matched.length && !view) { catsEl.textContent = ''; return; }
    var frag = document.createDocumentFragment();
    if (view) {
      var widen = document.createElement('button');
      widen.type = 'button';
      widen.className = 'search-scope-clear';
      widen.textContent = 'Search all categories';
      widen.addEventListener('click', function () {
        window._neoView.set('', { push: true });
        input.focus();
      });
      frag.appendChild(widen);
    }
    matched.forEach(function (cat) {
      var chip = document.createElement('span');
      chip.className = 'search-cat-chip';
      chip.style.setProperty('--chip-color', cat.color);
      chip.textContent = cat.label;
      frag.appendChild(chip);
    });
    catsEl.textContent = '';
    catsEl.appendChild(frag);
  }

  /* Nothing matched, even loosely. Say what was searched, then offer searches
     that do work and the way back to the categories. */
  var SUGGESTED = ['org chart', 'resume', 'incident', 'flashcards', 'collage', 'slides'];

  function renderNoResults(q, scope) {
    noResults.textContent = '';
    var line = document.createElement('p');
    line.textContent = (scope ? 'Nothing in ' + scope : 'No tool') + ' matches “' + q + '”.';
    var row = document.createElement('p');
    row.className = 'search-suggest';
    row.appendChild(document.createTextNode('Try '));
    SUGGESTED.forEach(function (s) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = s;
      b.addEventListener('click', function () { ask(s); });
      row.appendChild(b);
    });
    var all = document.createElement('button');
    all.type = 'button';
    all.className = 'search-suggest__all';
    all.textContent = 'Browse all tools';
    all.addEventListener('click', function () { ask(''); });
    row.appendChild(all);
    noResults.appendChild(line);
    noResults.appendChild(row);
  }

  function ask(q) {
    if (window._neoView && window._neoView.get()) window._neoView.set('', { push: true });
    input.value = q;
    kbdClear();
    doFilter();
    input.focus();
  }

  /* Every path that changes the query (typing, the clear button, Escape, a
     tag click, the terminal's `search`) ends here, so this is where the page
     says what the query now is: js/views.js keeps ?q= in the address from
     this event, without a second listener per path. */
  function doFilter() {
    filterNow();
    document.dispatchEvent(new CustomEvent('neorgon:search', { detail: { q: input.value.trim() } }));
  }

  function filterNow() {
    var q = input.value.trim().toLowerCase();
    clearBtn.classList.toggle('show', q.length > 0);

    var currentCards = Array.from(document.querySelectorAll('.site-card[data-card-id]'));
    var currentIndex = buildIndex();

    if (!q) {
      var clearFlip = [];
      if (!prefersReducedMotion() && document.body.classList.contains('search-active') && mergedGrid) {
        mergedGrid.querySelectorAll('.site-card[data-card-id]').forEach(function (el) {
          clearFlip.push({ el: el, first: el.getBoundingClientRect() });
        });
      }

      isFiltering = false;

      restoreCatalogNativeLayout();

      nativeGroups.forEach(function (g) {
        g.classList.remove('group-hidden');
      });

      currentCards.forEach(function (c) {
        if (!nativeGridByCard.has(c)) {
          c.classList.remove('search-hidden');
        }
      });

      document.body.classList.remove('search-active');
      noResults.classList.remove('show');
      countEl.textContent = '';
      if (catsEl) catsEl.textContent = '';

      if (preSearchScrollY !== null) {
        var back = preSearchScrollY;
        preSearchScrollY = null;
        window.scrollTo({ top: back, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
      }

      updateGroupVisibility();

      if (clearFlip.length) {
        runFilterMotion(clearFlip, []);
      }
      return;
    }

    isFiltering = true;
    var enteringSearch = !document.body.classList.contains('search-active');
    document.body.classList.add('search-active');
    if (enteringSearch) {
      preSearchScrollY = window.scrollY;
      revealResults();
    }

    var ranked = rank(q, currentIndex);

    /* A category view narrows the search to its own cards: with Learning on,
       "kanji" answers from Learning. The chip row then leads with a button
       that drops the view and keeps the query, so a view that hid the answer
       is one click from showing it. */
    if (window._neoView && window._neoView.get()) {
      ranked.hits = ranked.hits.filter(function (h) { return inView(h.el); });
      ranked.order = ranked.hits.map(function (h) { return h.id; });
      ranked.matchedIds = new Set(ranked.order);
    }
    var matchedIds = ranked.matchedIds;

    var flipPairs = [];
    var riseEls = [];
    catalogCardsOrdered.forEach(function (c) {
      var id = c.dataset.cardId;
      if (!matchedIds.has(id)) return;
      var wasShown = !c.classList.contains('search-hidden');
      if (wasShown) flipPairs.push({ el: c, first: c.getBoundingClientRect() });
      else riseEls.push(c);
    });

    currentCards.forEach(function (c) {
      if (nativeGridByCard.has(c)) return;
      var id = c.dataset.cardId;
      if (matchedIds.has(id)) {
        c.classList.remove('search-hidden');
      } else {
        c.classList.add('search-hidden');
      }
    });

    syncCatalogMerge(matchedIds, ranked.order);

    /* "N of M tools" counts things a visitor can open today: no locked
       ghosts, no external destinations (github/gitlab/docker/youtube are not
       ours), no shelf clones, no Soon or archived cards, and, while a category
       view is on, only that view's cards, so M is the size of what was being
       searched. The rule itself is views.js's counted(), the one the board's
       tile counts use, so M equals the number on the pressed tile. */
    var viewApi = window._neoView;
    function countable(item) {
      if (!item.el.closest('#tools') || ghost.includes(item.id)) return false;
      if (viewApi && viewApi.counted) return viewApi.counted(item.el);
      return !item.el.classList.contains('external-card') &&
             !item.el.classList.contains('site-card--echo') &&
             item.el.dataset.status !== 'soon' &&
             item.el.dataset.status !== 'archived' &&
             inView(item.el);
    }

    var visible = currentIndex.filter(function (i) {
      return matchedIds.has(i.id) && countable(i);
    }).length;

    var total = currentIndex.filter(countable).length;

    /* Soon cards are searchable but uncountable, which would otherwise let a
       query match a card on screen and still report zero. Counted separately
       so the line describes what is actually visible without inflating M. */
    var soonVisible = currentIndex.filter(function (i) {
      return matchedIds.has(i.id) &&
             i.el.dataset.status === 'soon' &&
             !!i.el.closest('#tools');
    }).length;

    /* Same trap, second occupant. The 4 external destinations (github, gitlab,
       docker, youtube) are excluded from `countable` because they are not our
       tools and must not inflate M — but the empty-state check was reading that
       same number, so searching "github" put three cards on screen underneath
       the words "No tools match your search." Counted separately for exactly
       the reason the Soon cards above are. */
    var externalVisible = currentIndex.filter(function (i) {
      return matchedIds.has(i.id) &&
             i.el.classList.contains('external-card') &&
             !!i.el.closest('#tools');
    }).length;

    /* Third occupant of the same trap. An archived tool is uncountable but
       findable, so searching "skill map" would otherwise put a card on screen
       under the words "No tools match your search." */
    var archivedVisible = currentIndex.filter(function (i) {
      return matchedIds.has(i.id) &&
             i.el.dataset.status === 'archived' &&
             !!i.el.closest('#tools');
    }).length;

    renderCategoryChips(q, ranked.lit);

    var scope = window._neoView && window._neoView.get() ? window._neoView.label() : '';
    if (visible === 0 && soonVisible === 0 && externalVisible === 0 &&
        archivedVisible === 0) {
      renderNoResults(input.value.trim(), scope);
      noResults.classList.add('show');
      countEl.textContent = '';
    } else {
      noResults.classList.remove('show');
      var parts = [];
      if (ranked.how === 'typo') parts.push('Showing “' + ranked.readAs + '”');
      if (ranked.how === 'some') parts.push('No exact match. Closest tools');
      if (visible > 0) parts.push(visible + ' of ' + total + ' tools');
      if (soonVisible > 0) parts.push(soonVisible + ' coming soon');
      if (externalVisible > 0) {
        parts.push(externalVisible + ' external' + (externalVisible === 1 ? '' : 's'));
      }
      if (archivedVisible > 0) parts.push(archivedVisible + ' archived');
      if (scope) parts.push('in ' + scope);
      countEl.textContent = parts.join(' · ');
    }

    updateGroupVisibility();

    runFilterMotion(flipPairs, riseEls);
  }

  /* ── Keyboard walking ────────────────────────────────────────────
     Typing a query used to be a dead end: the catalog filtered, and reaching
     the one card left still meant taking hands off the keyboard. Arrow keys now
     walk the matches and Enter opens the highlighted one — Enter with nothing
     highlighted takes the top match, which is the common case of "type three
     letters, hit Enter".

     Results are read from the DOM at keypress time rather than cached, because
     the merged grid is re-ordered by doFilter and a stale list would highlight
     a card that has since moved. */
  var kbdIndex = -1;

  function kbdResults() {
    if (!document.body.classList.contains('search-active') || !mergedGrid) return [];
    return Array.from(mergedGrid.querySelectorAll('.site-card[data-card-id]'))
      .filter(function (c) {
        return !c.classList.contains('search-hidden') &&
               !c.classList.contains('ghost-card');
      });
  }

  function kbdPaint(list) {
    (list || kbdResults()).forEach(function (c, i) {
      c.classList.toggle('kbd-active', i === kbdIndex);
    });
  }

  function kbdClear() {
    kbdIndex = -1;
    document.querySelectorAll('.site-card.kbd-active').forEach(function (c) {
      c.classList.remove('kbd-active');
    });
  }

  function kbdMove(delta) {
    var list = kbdResults();
    if (!list.length) return;
    kbdIndex = kbdIndex < 0
      ? (delta > 0 ? 0 : list.length - 1)
      : (kbdIndex + delta + list.length) % list.length;
    kbdPaint(list);
    var el = list[kbdIndex];
    var rect = el.getBoundingClientRect();
    var vh = window.innerHeight || document.documentElement.clientHeight;
    /* Only scroll when the highlight would otherwise be off-screen — walking
       through a row that is already visible should not jerk the page. */
    if (rect.top < 90 || rect.bottom > vh - 24) {
      el.scrollIntoView({
        block: 'center',
        behavior: prefersReducedMotion() ? 'auto' : 'smooth'
      });
    }
    if (window._neoSoundPing) window._neoSoundPing(660, 0.012);
  }

  function kbdOpen() {
    var list = kbdResults();
    if (!list.length) return;
    var el = list[kbdIndex < 0 ? 0 : kbdIndex];
    var href = el.getAttribute('href');
    if (href) {
      if (el.classList.contains('external-card') || el.target === '_blank') {
        window.open(href, '_blank', 'noopener');
      } else {
        window.location.href = href;
      }
    } else {
      /* Two kinds of card carry no href. Multi-tool cards are <div>s whose
         sub-tool popup is wired by cards.js, and a click is the only way in.
         Soon cards are <div>s precisely so they cannot navigate anywhere; the
         click finds no handler and the scroll is the whole response. */
      el.click();
      el.scrollIntoView({ block: 'center' });
    }
  }

  input.addEventListener('input', function () {
    kbdClear();
    doFilter();
  });

  input.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); kbdMove(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); kbdMove(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); kbdOpen(); }
  });

  /* Scroll hero search into view only when it is largely off-screen */
  var searchWrap = input.closest('.hero-search-wrap');
  input.addEventListener('focus', function () {
    if (!searchWrap) return;
    var rect = searchWrap.getBoundingClientRect();
    var vh = window.innerHeight || document.documentElement.clientHeight;
    var margin = 48;
    if (rect.top < margin || rect.bottom > vh - margin) {
      var offset = rect.top + window.scrollY - 12;
      window.scrollTo({ top: Math.max(0, offset), behavior: 'smooth' });
    }
  });
  clearBtn.addEventListener('click', function (e) {
    e.preventDefault();
    e.stopPropagation();
    input.value = '';
    kbdClear();
    // Small delay to ensure DOM state is clean
    setTimeout(function() {
      doFilter();
      input.focus();
    }, 10);
  });

  /* Keyboard: / to focus, Esc to clear/blur */
  document.addEventListener('keydown', function (e) {
    if (e.key === '/' && document.activeElement !== input &&
        !document.activeElement.closest('.term-overlay') &&
        document.activeElement.tagName !== 'INPUT' &&
        document.activeElement.tagName !== 'TEXTAREA') {
      e.preventDefault();
      input.focus();
      input.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    if (e.key === 'Escape' && document.activeElement === input) {
      e.preventDefault();
      if (kbdIndex >= 0) {
        /* First Esc drops the highlight, not the query — losing a typed query
           to a keystroke meant for "deselect" is the annoying outcome. */
        kbdClear();
      } else if (input.value) {
        input.value = '';
        doFilter();
      } else {
        input.blur();
      }
    }
  });

  /* A category view changed while a query is live: answer it again inside the
     new view (or across everything, when the view was dropped). */
  document.addEventListener('neorgon:view-change', function () {
    if (input.value.trim()) filterNow();
  });

  /* For js/views.js, which restores ?q= on load and on Back and Forward. */
  window._neoSearch = {
    set: function (q) {
      if (input.value === q) return;
      input.value = q;
      kbdClear();
      filterNow();
    }
  };
})();
