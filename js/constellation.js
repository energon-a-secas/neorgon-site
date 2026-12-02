/* Classic style: the category board laid out as the old constellation.

   The twelve tiles are the board's own buttons, not clones, so views.js keeps
   every click, aria-pressed, count and ?c=; this file only places their list
   items on two orbits and paints the orbits, routes and signals behind them.
   Ported from the pre-2026-11-17 search.js, minus the sonar entrance.
   Live switching is the contract (js/style.js), so enter() builds everything
   and leave() takes every node, inline style, observer and listener back out.
   The board is left byte-for-byte what a clean load gives. */
(function () {
  'use strict';

  var board = document.getElementById('catBoard');
  if (!board || !window._neoStyle) return;

  var phoneMQ = window.matchMedia('(max-width: 700px)');
  var motionMQ = window.matchMedia('(prefers-reduced-motion: reduce)');

  var PAD = 30;          /* canvas bleed past the box, so a glow is not clipped */
  var EDGE_GAP = 7;      /* clear space between a pill's edge and its routes */
  var PILL_GAP = 8;      /* the least air allowed between two pills */
  var TRIM_STEPS = 48, SIGNAL_LEN = 0.17, SIGNAL_SEGS = 5;
  var LIT_SCALE = 1.06;  /* the stylesheet's hover/pressed scale; the gaps clear it */

  /* Two orbits; the phasing between them is chosen by layout() below. */
  var RINGS = [
    { rx: 0.20, ry: 0.19, depth: 1.05 },
    { rx: 0.43, ry: 0.45, depth: 0.95 }
  ];

  var active = false, orbiting = false;  /* orbiting: the desktop chart, not the phone row */
  var canvas = null, ctx = null, stat = null, sctx = null;
  var pills = [], links = [];
  var W = 0, H = 0, rxPx = [0, 0], ryPx = [0, 0];
  var raf = 0, last = 0, inView = true, staticDirty = true;
  var io = null, mo = null, resizeTimer = 0, hovered = null, focused = null;

  /* ── Colour ───────────────────────────────────────────────────────── */
  /* Accents come from css/categories.css as #rrggbb. Anything else is
     normalised by a canvas, which hands back hex or rgba() for any colour. */
  var probe = document.createElement('canvas').getContext('2d');
  function toRgb(c) {
    probe.fillStyle = '#818cf8';
    probe.fillStyle = c || '#818cf8';
    var v = probe.fillStyle;
    if (v.charAt(0) === '#') {
      var n = parseInt(v.slice(1), 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    var m = v.match(/[\d.]+/g) || [129, 140, 248];
    return [+m[0], +m[1], +m[2]];
  }
  function rgba(rgb, a) {
    return 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + a.toFixed(3) + ')';
  }
  var WHITE = [255, 255, 255];

  /* FNV-1a folded to 0..1: per-route phase, speed and bow are a function of
     the pair, so the same two categories get the same route on every load. */
  function hash(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) / 4294967296;
  }

  /* ── Layout ───────────────────────────────────────────────────────── */
  function collect() {
    var items = board.querySelectorAll(':scope > li');
    var counts = [0, 0];
    pills = [];
    for (var i = 0; i < items.length; i++) {
      var btn = items[i].querySelector('button[data-cat]');
      if (!btn) continue;
      /* Every third category takes the inner orbit, drawn from across the
         board's order rather than seating the first four together. */
      var ring = pills.length % 3 === 0 ? 0 : 1;
      pills.push({
        li: items[i], btn: btn, cat: btn.getAttribute('data-cat'),
        ring: ring, slot: counts[ring]++,
        rgb: toRgb(getComputedStyle(btn).getPropertyValue('--cat-accent').trim()),
        x: 0, y: 0, w: 0, h: 0, depth: 1
      });
    }
    pills.forEach(function (p) {
      p.n = counts[p.ring];
      p.depth = RINGS[p.ring].depth + ((p.slot % 3) - 1) * 0.015;
    });
  }

  function positions(phase) {
    var cx = W / 2, cy = H / 2;
    pills.forEach(function (p) {
      var ang = ((p.slot + phase[p.ring]) / p.n) * Math.PI * 2;
      p.x = cx + Math.cos(ang) * rxPx[p.ring];
      p.y = cy + Math.sin(ang) * ryPx[p.ring];
    });
  }

  function half(p, pad) {
    var s = p.depth * LIT_SCALE;
    return [p.w * s / 2 + pad, p.h * s / 2 + pad];
  }

  function overlaps() {
    for (var i = 0; i < pills.length; i++) {
      for (var j = i + 1; j < pills.length; j++) {
        var a = half(pills[i], PILL_GAP / 2), b = half(pills[j], PILL_GAP / 2);
        if (Math.abs(pills[i].x - pills[j].x) < a[0] + b[0] &&
            Math.abs(pills[i].y - pills[j].y) < a[1] + b[1]) return true;
      }
    }
    return false;
  }

  /* Radii are fractions of the box but the pills are a fixed size, so a
     narrow box runs out of room: at 701px the inner ring's side pills meet the
     outer ring's on the centre line, which no added height can fix. So a few
     arrangements are tried (the old quarter-step phasing first, then the
     outer ring turned half a slot to free the centre line, then the inner
     ring pulled in), each in a box grown in small steps, and the first one
     with no two pills touching at the least height wins. The outer ring is
     also held inside the box, since a pill past its edge would push the
     page sideways. */
  var TRIES = [[0, 0.25, 1], [0.5, 0, 1], [0.5, 0.5, 1], [0, 0.25, 0.75], [0.5, 0, 0.75]];
  function layout() {
    board.style.removeProperty('height');
    W = board.clientWidth;
    var base = board.clientHeight;
    if (!W || !base) return false;
    var widest = 0;
    pills.forEach(function (p) {
      p.w = p.btn.offsetWidth;
      p.h = p.btn.offsetHeight;
      widest = Math.max(widest, p.w * p.depth * LIT_SCALE);
    });
    var rxOut = Math.min(RINGS[1].rx * W, W / 2 - widest / 2), best = null;
    for (var step = 0; step < 8 && !best; step++) {
      H = Math.round(base * Math.pow(1.07, step));
      for (var t = 0; t < TRIES.length && !best; t++) {
        rxPx = [RINGS[0].rx * W * TRIES[t][2], rxOut];
        ryPx = [RINGS[0].ry * H, RINGS[1].ry * H];
        positions([TRIES[t][1], TRIES[t][0]]);
        if (!overlaps()) best = TRIES[t];
      }
    }
    if (H !== base) board.style.height = H + 'px';
    pills.forEach(function (p) {
      p.li.style.left = p.x.toFixed(1) + 'px';
      p.li.style.top = p.y.toFixed(1) + 'px';
      p.li.style.setProperty('--pill-depth', p.depth.toFixed(3));
    });
    sizeCanvas();
    buildLinks();
    return true;
  }

  function sizeCanvas() {
    var dpr = window.devicePixelRatio || 1;
    canvas.style.left = (board.offsetLeft - PAD) + 'px';
    canvas.style.top = (board.offsetTop - PAD) + 'px';
    canvas.style.width = (W + PAD * 2) + 'px';
    canvas.style.height = (H + PAD * 2) + 'px';
    [[canvas, ctx], [stat, sctx]].forEach(function (pair) {
      pair[0].width = Math.round((W + PAD * 2) * dpr);
      pair[0].height = Math.round((H + PAD * 2) * dpr);
      pair[1].setTransform(dpr, 0, 0, dpr, PAD * dpr, PAD * dpr);
    });
    staticDirty = true;
  }

  /* ── Routes ───────────────────────────────────────────────────────── */
  /* Each pill links to its two nearest neighbours, deduped: a star chart
     joins what is near, which is what makes a line read as a route. */
  function bezier(g, t) {
    var it = 1 - t;
    return [it * it * g.ax + 2 * it * t * g.cx + t * t * g.bx,
            it * it * g.ay + 2 * it * t * g.cy + t * t * g.by];
  }

  /* Restricting a quadratic to [t0, t1] is another quadratic, exactly, so
     the signal keeps sampling one curve. */
  function subCurve(g, t0, t1) {
    var p0 = bezier(g, t0), p1 = bezier(g, t1), u0 = 1 - t0, u1 = 1 - t1;
    return {
      ax: p0[0], ay: p0[1], bx: p1[0], by: p1[1],
      cx: u0 * u1 * g.ax + (u0 * t1 + u1 * t0) * g.cx + t0 * t1 * g.bx,
      cy: u0 * u1 * g.ay + (u0 * t1 + u1 * t0) * g.cy + t0 * t1 * g.by
    };
  }

  function inside(pt, p, pad) {
    var hb = half(p, pad);
    return Math.abs(pt[0] - p.x) < hb[0] && Math.abs(pt[1] - p.y) < hb[1];
  }

  function buildLinks() {
    var seen = {};
    links = [];
    pills.forEach(function (pa, i) {
      var near = pills.map(function (pb, j) {
        return [j, (pa.x - pb.x) * (pa.x - pb.x) + (pa.y - pb.y) * (pa.y - pb.y)];
      }).filter(function (e) { return e[0] !== i; })
        .sort(function (a, b) { return a[1] - b[1]; });
      for (var k = 0; k < 2 && k < near.length; k++) {
        var a = Math.min(i, near[k][0]), b = Math.max(i, near[k][0]);
        var key = pills[a].cat + ':' + pills[b].cat;
        if (seen[key]) continue;
        seen[key] = true;
        links.push({
          a: a, b: b,
          phase: hash(key),
          speed: 0.0011 + hash(key + 's') * 0.0009,
          bow: (hash(key + 'b') < 0.5 ? -1 : 1) * (0.06 + hash(key + 'w') * 0.13),
          dir: hash(key + 'd') < 0.5 ? -1 : 1
        });
      }
    });
    trim();
  }

  /* Routes run edge to edge, not centre to centre: a pill is translucent, so
     a line under one shows through it. A route that would tunnel under a
     third pill is dropped whole (one broken in two reads as two routes), and
     a pill left with no route gets back its shortest clean one. */
  function trim() {
    links.forEach(function (l) {
      var a = pills[l.a], b = pills[l.b];
      var dx = b.x - a.x, dy = b.y - a.y;
      var full = { ax: a.x, ay: a.y, bx: b.x, by: b.y,
                   cx: (a.x + b.x) / 2 - dy * l.bow, cy: (a.y + b.y) / 2 + dx * l.bow };
      var t0 = 0, t1 = 1, i;
      for (i = 0; i <= TRIM_STEPS; i++) {
        if (!inside(bezier(full, i / TRIM_STEPS), a, EDGE_GAP)) { t0 = i / TRIM_STEPS; break; }
      }
      for (i = TRIM_STEPS; i >= 0; i--) {
        if (!inside(bezier(full, i / TRIM_STEPS), b, EDGE_GAP)) { t1 = i / TRIM_STEPS; break; }
      }
      l.visible = t1 - t0 > 0.04;
      l.clean = l.visible;
      if (!l.visible) return;
      l.g = subCurve(full, t0, t1);
      for (i = 0; i <= TRIM_STEPS && l.clean; i++) {
        var pt = bezier(l.g, i / TRIM_STEPS);
        for (var m = 0; m < pills.length; m++) {
          if (m !== l.a && m !== l.b && inside(pt, pills[m], 2)) { l.clean = false; break; }
        }
      }
      l.visible = l.clean;
    });
    var degree = pills.map(function () { return 0; });
    links.forEach(function (l) { if (l.visible) { degree[l.a]++; degree[l.b]++; } });
    pills.forEach(function (_, i) {
      if (degree[i]) return;
      var best = null, bestLen = Infinity;
      links.forEach(function (l) {
        if (l.visible || !l.g || (l.a !== i && l.b !== i)) return;
        var len = Math.pow(l.g.bx - l.g.ax, 2) + Math.pow(l.g.by - l.g.ay, 2);
        if (len < bestLen) { bestLen = len; best = l; }
      });
      if (best) { best.visible = true; degree[best.a]++; degree[best.b]++; }
    });
    staticDirty = true;
  }

  /* ── Drawing ──────────────────────────────────────────────────────── */
  /* Lit is hover, focus or pressed: the pill brightens in CSS and its routes
     brighten here. A pressed filter also dims routes that do not touch it,
     the way the old chart answered a query by lighting up. */
  function isLit(p) {
    return p === hovered || p === focused || p.btn.getAttribute('aria-pressed') === 'true';
  }
  function anyPressed() {
    return pills.some(function (p) { return p.btn.getAttribute('aria-pressed') === 'true'; });
  }

  function clear(c) { c.clearRect(-PAD, -PAD, W + PAD * 2, H + PAD * 2); }

  /* Orbits and base routes do not change between frames, so they are drawn
     once into an offscreen canvas and blitted; a frame pays one drawImage
     plus the signals. Marked dirty by a layout and by any lit change. */
  function drawStatic() {
    staticDirty = false;
    clear(sctx);
    var cx = W / 2, cy = H / 2, filtering = anyPressed();
    sctx.lineWidth = 1;
    sctx.strokeStyle = 'rgba(226,232,240,' + (filtering ? 0.06 : 0.09) + ')';
    for (var r = 0; r < 2; r++) {
      sctx.beginPath();
      sctx.ellipse(cx, cy, rxPx[r], ryPx[r], 0, 0, Math.PI * 2);
      sctx.stroke();
    }
    sctx.lineCap = 'round';
    links.forEach(function (l) {
      if (!l.visible) return;
      var a = pills[l.a], b = pills[l.b], g = l.g;
      var lit = isLit(a) || isLit(b);
      var alpha = lit ? 0.7 : (filtering ? 0.08 : 0.38);
      var grad = sctx.createLinearGradient(g.ax, g.ay, g.bx, g.by);
      grad.addColorStop(0, rgba(a.rgb, alpha));
      grad.addColorStop(0.5, rgba(WHITE, alpha * 0.8));
      grad.addColorStop(1, rgba(b.rgb, alpha));
      sctx.beginPath();
      sctx.moveTo(g.ax, g.ay);
      sctx.quadraticCurveTo(g.cx, g.cy, g.bx, g.by);
      sctx.strokeStyle = grad;
      sctx.lineWidth = (lit ? 1.6 : 1.1) * (a.depth + b.depth) / 2;
      sctx.stroke();
    });
  }

  /* One frame. `dt` null is the still frame (reduced motion): orbits and
     routes, no signals. */
  function draw(dt) {
    if (staticDirty) drawStatic();
    clear(ctx);
    ctx.drawImage(stat, -PAD, -PAD, W + PAD * 2, H + PAD * 2);
    if (dt === null) return;
    var filtering = anyPressed();
    ctx.lineCap = 'round';
    links.forEach(function (l) {
      if (!l.visible) return;
      var a = pills[l.a], b = pills[l.b], g = l.g;
      var lit = isLit(a) || isLit(b);
      if (filtering && !lit) return;
      l.phase += l.speed * (lit ? 1.8 : 1) * dt / 16.67;
      if (l.phase > 1 + SIGNAL_LEN) l.phase = -SIGNAL_LEN;
      /* The signal takes the colour of the pill it is heading toward and is
         born at one pill's edge and dies at the other's. */
      var toward = l.dir > 0 ? b : a;
      var head = l.dir > 0 ? l.phase : 1 - l.phase;
      var peak = lit ? 0.9 : 0.6;
      for (var i = 0; i < SIGNAL_SEGS; i++) {
        var t0 = head - l.dir * (SIGNAL_LEN * i / SIGNAL_SEGS);
        var t1 = head - l.dir * (SIGNAL_LEN * (i + 1) / SIGNAL_SEGS);
        if (Math.min(t0, t1) < 0 || Math.max(t0, t1) > 1) continue;
        var p0 = bezier(g, t0), p1 = bezier(g, t1), fall = 1 - i / SIGNAL_SEGS;
        ctx.beginPath();
        ctx.moveTo(p0[0], p0[1]);
        ctx.lineTo(p1[0], p1[1]);
        ctx.strokeStyle = rgba(toward.rgb, peak * fall * fall);
        ctx.lineWidth = (lit ? 2.1 : 1.5) * fall;
        ctx.stroke();
      }
      /* A bloom at the head as two wide low-alpha dots, cheaper than shadowBlur. */
      if (head >= 0 && head <= 1) {
        var hp = bezier(g, head);
        [[6, 0.1], [3, 0.22]].forEach(function (d) {
          ctx.beginPath();
          ctx.arc(hp[0], hp[1], d[0] * (lit ? 1.25 : 1), 0, Math.PI * 2);
          ctx.fillStyle = rgba(toward.rgb, d[1] * (lit ? 1.4 : 1));
          ctx.fill();
        });
      }
    });
  }

  /* ── Loop ─────────────────────────────────────────────────────────── */
  /* Runs only while it can be seen: classic, a desktop, motion allowed, the
     box on screen and the tab visible. Anything else stops it, and reduced
     motion gets one still frame instead. */
  function wantLoop() {
    return orbiting && inView && !motionMQ.matches && !document.hidden;
  }
  function frame(now) {
    raf = 0;
    if (!wantLoop()) return;
    var dt = last ? Math.min(now - last, 50) : 16.67;
    last = now;
    draw(dt);
    raf = requestAnimationFrame(frame);
  }
  function sync() {
    if (wantLoop()) {
      if (!raf) { last = 0; raf = requestAnimationFrame(frame); }
      return;
    }
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (orbiting && motionMQ.matches) draw(null);
  }
  /* A state change repaints the still frame at once when no loop will. */
  function repaint() {
    staticDirty = true;
    if (orbiting && !raf) draw(motionMQ.matches ? null : 0);
  }

  /* ── Mode ─────────────────────────────────────────────────────────── */
  function clearInline() {
    pills.forEach(function (p) {
      ['left', 'top', '--pill-depth'].forEach(function (k) { p.li.style.removeProperty(k); });
      if (!p.li.getAttribute('style')) p.li.removeAttribute('style');
    });
    board.style.removeProperty('height');
    if (!board.getAttribute('style')) board.removeAttribute('style');
  }

  /* Desktop orbits, or the phone's wrapped row with no physics and no canvas. */
  function arrange() {
    if (!active) return;
    var want = !phoneMQ.matches;
    board.classList.toggle('classic-orbit', want);
    if (!want) {
      orbiting = false;
      clearInline();
      sync();
      return;
    }
    if (layout()) { orbiting = true; repaint(); }
    sync();
  }

  function onResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(arrange, 150);
  }
  function pillOf(el) {
    var li = el && el.closest && el.closest('#catBoard > li');
    for (var i = 0; i < pills.length; i++) if (pills[i].li === li) return pills[i];
    return null;
  }
  function onOver(e) { var p = pillOf(e.target); if (p !== hovered) { hovered = p; repaint(); } }
  function onLeave() { if (hovered) { hovered = null; repaint(); } }
  function onFocusIn(e) { focused = pillOf(e.target); repaint(); }
  function onFocusOut() { focused = null; repaint(); }

  /* One table for adding and removing, so leave() cannot miss one enter() added. */
  function listen(how) {
    [[board, 'pointerover', onOver], [board, 'pointerleave', onLeave],
     [board, 'focusin', onFocusIn], [board, 'focusout', onFocusOut],
     [window, 'resize', onResize], [document, 'visibilitychange', sync],
     [phoneMQ, 'change', arrange], [motionMQ, 'change', sync]
    ].forEach(function (l) { l[0][how](l[1], l[2]); });
  }

  function enter() {
    if (active) return;
    active = true;
    collect();
    canvas = document.createElement('canvas');
    canvas.className = 'classic-sky';
    canvas.setAttribute('aria-hidden', 'true');
    ctx = canvas.getContext('2d');
    stat = document.createElement('canvas');
    sctx = stat.getContext('2d');
    board.parentNode.insertBefore(canvas, board);

    listen('addEventListener');

    /* views.js owns aria-pressed; watching the attribute is how the routes
       follow a filter without this file listening for clicks. */
    mo = new MutationObserver(repaint);
    mo.observe(board, { subtree: true, attributes: true, attributeFilter: ['aria-pressed'] });

    /* Off screen, and hidden while a search is typed (style.css drops the
       board under body.search-active): no loop. Coming back re-measures, in
       case the window was resized while the box had no size to measure. */
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver(function (entries) {
        var now = entries[entries.length - 1].isIntersecting;
        if (now && !inView) { inView = true; arrange(); return; }
        inView = now;
        sync();
      });
      io.observe(board);
    }
    arrange();
    /* Web fonts change every pill's width once they land. */
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { if (active) arrange(); });
    }
  }

  function leave() {
    if (!active) return;
    active = orbiting = false;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    clearTimeout(resizeTimer);
    if (io) { io.disconnect(); io = null; }
    if (mo) { mo.disconnect(); mo = null; }
    listen('removeEventListener');
    board.classList.remove('classic-orbit');
    if (!board.getAttribute('class')) board.removeAttribute('class');
    clearInline();
    if (canvas) canvas.remove();
    canvas = ctx = stat = sctx = null;
    pills = []; links = [];
    hovered = focused = null;
    inView = true;
  }

  function apply(name) { if (name === 'classic') enter(); else leave(); }
  window._neoStyle.onChange(function (name) { apply(name); });
  apply(window._neoStyle.get());
})();
