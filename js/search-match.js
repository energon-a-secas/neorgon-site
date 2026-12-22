/* ── What to try when a search matched nothing as typed ───────────────────────
   js/search.js ranks literal matches, and that stays the first answer. "org
   chart" found Rama and "organizational chart" found nothing, because the whole
   query had to appear, in order, in one field. This file is asked only then, and
   tries three things, each looser than the one before:

     words   every word of the query, in any order, by its stem or a synonym
     typo    the same, after moving each unknown word to the nearest known one
     some    the tools that answer most of the words

   It returns which one worked, so the page can say so instead of presenting a
   guess as a match. No DOM and no network: tests/search-match.test.mjs reads it. */
(function (root) {
  var STOP = 'a an and the to of for in on my me i we our your with from how do does is are it that this some make need want tool tools app un una el la los las de del para con mi que como hacer'.split(' ');

  /* One line per idea. A word on a line also searches for the others on it.
     Spanish sits beside English: the site is in English, its visitors are not
     all. Add a line when a real search came back empty. */
  var SYNONYMS = [
    'organigrama orgchart hierarchy org',
    'organization organisation org company empresa organizacion',
    'chart diagram graph grafico diagrama',
    'boss manager jefe supervisor',
    'team teams equipo squad',
    'resume cv curriculum hoja vida',
    'job jobs career careers trabajo empleo',
    'interview interviews entrevista entrevistas hiring recruiting',
    'slides deck presentation powerpoint pptx keynote presentacion diapositivas',
    'outage incident downtime alert pager incidente caida',
    'todo tasks task checklist tareas pendientes',
    'flashcards flashcard anki srs tarjetas',
    'japanese japones nihongo kanji',
    'piano keyboard music teclado musica',
    'photo photos picture image foto fotos imagen',
    'collage montage',
    'headache migraine cefalea migrana jaqueca',
    'quake earthquake earthquakes sismo sismos temblor terremoto',
    'weather clima forecast pronostico',
    'subway metro underground',
    'palette palettes color colour colors colores paleta',
    'password credential credentials secret token contrasena',
    'security hardening seguridad',
    'book books reading libro libros',
    'game games juego juegos videogame',
    'camera photography camara fotografia',
    'quiz exam test examen prueba',
    'cost price pricing spend costo precio gasto',
    'robot lego robotics robotica',
    'phone mobile iphone android celular telefono',
    'shortcut shortcuts hotkey hotkeys atajos',
    'timezone timezones zona horaria',
    'hobby hobbies pasatiempo pasatiempos'
  ].map(function (l) { return l.split(' '); });

  function fold(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }
  function words(s) { return fold(s).match(/[a-z0-9]+/g) || []; }

  /* Enough to meet "organizational" and "organization" halfway, no more. */
  function stem(w) {
    if (w.length < 5) return w;
    var out = w.replace(/(izational|isational|ization|isation|ational|ations|ation|ings|ing|ies|ers|er|ed|es|s)$/, '');
    return out.length >= 4 ? out : w;
  }

  var byWord = Object.create(null);
  SYNONYMS.forEach(function (line) {
    line.forEach(function (w) {
      (byWord[w] = byWord[w] || []).push.apply(byWord[w], line);
    });
  });
  function alternatives(w) {
    var s = stem(w);
    var out = [w];
    Object.keys(byWord).forEach(function (k) {
      if (k === w || (w.length > 4 && stem(k) === s)) out = out.concat(byWord[k]);
    });
    return out.filter(function (x, i) { return out.indexOf(x) === i; });
  }

  /* Edit distance with neighbouring letters swapped counted once, given up past `max`. */
  function distance(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    var prev2 = [], prev = [], i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      var row = [i], low = i;
      for (j = 1; j <= b.length; j++) {
        var c = a[i - 1] === b[j - 1] ? 0 : 1;
        row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + c);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], prev2[j - 2] + 1);
        low = Math.min(low, row[j]);
      }
      if (low > max) return max + 1;
      prev2 = prev; prev = row;
    }
    return prev[b.length];
  }

  /* One fielded word list per tool. A name counts most, then its tags. */
  function prepare(item) {
    return {
      id: item.id,
      fields: [
        { w: 5, words: words(item.name) },
        { w: 4, words: words(item.tagText) },
        { w: 3, words: words(item.keywords) },
        { w: 1, words: words(item.desc) }
      ]
    };
  }

  /* A long word may match by its stem's start; a short one must start the word,
     and a short synonym must be the word: "org" is not "organize". */
  function wordHits(have, want, loose) {
    if (have === want) return 1;
    if (want.length >= (loose ? 4 : 3) && have.indexOf(want) === 0) return 0.8;
    var s = stem(want);
    return s.length >= 4 && have.indexOf(s) === 0 ? 0.6 : 0;
  }

  function wordScore(doc, w) {
    var best = 0;
    alternatives(w).forEach(function (alt, n) {
      doc.fields.forEach(function (f) {
        f.words.forEach(function (have) {
          best = Math.max(best, wordHits(have, alt, n > 0) * f.w * (n ? 0.7 : 1));
        });
      });
    });
    return best;
  }

  function matchAll(docs, tokens, need) {
    var out = [];
    docs.forEach(function (doc) {
      var got = 0, sum = 0;
      tokens.forEach(function (t) {
        var s = wordScore(doc, t);
        if (s) { got += 1; sum += s; }
      });
      if (got >= need) out.push({ id: doc.id, score: got * 10 + sum });
    });
    out.sort(function (a, b) { return b.score - a.score; });
    return out;
  }

  function find(query, items) {
    var all = words(query);
    var tokens = all.filter(function (w) { return STOP.indexOf(w) < 0; });
    if (!tokens.length) tokens = all;
    tokens = tokens.filter(function (w) { return w.length > 1; });
    if (!tokens.length) return null;
    var docs = items.map(prepare);

    var hits = matchAll(docs, tokens, tokens.length);
    if (hits.length) return { how: 'words', hits: hits, query: tokens.join(' ') };

    /* Only words nothing knows are moved, so a real word is never "corrected". */
    var known = Object.create(null);
    docs.forEach(function (d) {
      d.fields.forEach(function (f) { f.words.forEach(function (w) { known[w] = Math.max(known[w] || 0, f.w); }); });
    });
    Object.keys(byWord).forEach(function (w) { known[w] = known[w] || 2; });
    var vocab = Object.keys(known);
    var moved = false;
    var fixed = tokens.map(function (t) {
      if (t.length < 4 || docs.some(function (d) { return wordScore(d, t) > 0; })) return t;
      var max = t.length >= 7 ? 2 : 1;
      var best = null, bestD = max + 1;
      vocab.forEach(function (v) {
        if (v.length < 4) return;
        var d = distance(t, v, max);
        if (d < bestD || (d === bestD && best && known[v] > known[best])) { best = v; bestD = d; }
      });
      if (!best || bestD > max) return t;
      moved = true;
      return best;
    });
    if (moved) {
      hits = matchAll(docs, fixed, fixed.length);
      if (hits.length) return { how: 'typo', hits: hits, query: fixed.join(' ') };
    }

    if (tokens.length > 1) {
      hits = matchAll(docs, fixed, Math.ceil(tokens.length / 2)).slice(0, 6);
      if (hits.length) return { how: 'some', hits: hits, query: fixed.join(' ') };
    }
    return null;
  }

  var api = { find: find, distance: distance, stem: stem };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root._neoMatch = api;
})(typeof window !== 'undefined' ? window : globalThis);
