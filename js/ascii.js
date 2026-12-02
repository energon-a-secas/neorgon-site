/* ASCII style behaviour. Almost all of the look is css/style-ascii.css; this
   file adds the one thing CSS cannot: a login-style banner at the top of the
   fold, built while the style is ascii and removed the moment it is not, so
   Clean and Classic never carry a trace of it.

   The wordmarks are the terminal's (js/terminal.js), so the hub has one
   lettering. Both are written and CSS shows the one that fits: the block form
   is 66 columns and turns to confetti on a phone. The tool count is computed
   from the catalog with the same counted() rule as the board, never typed.

   Every piece is aria-hidden: the header already says "Neorgon" as the page's
   h1, and the board already carries the counts in words. */
(function () {
  var WIDE = [
    '███╗   ██╗███████╗ ██████╗ ██████╗  ██████╗  ██████╗ ███╗   ██╗',
    '████╗  ██║██╔════╝██╔═══██╗██╔══██╗██╔════╝ ██╔═══██╗████╗  ██║',
    '██╔██╗ ██║█████╗  ██║   ██║██████╔╝██║  ███╗██║   ██║██╔██╗ ██║',
    '██║╚██╗██║██╔══╝  ██║   ██║██╔══██╗██║   ██║██║   ██║██║╚██╗██║',
    '██║ ╚████║███████╗╚██████╔╝██║  ██║╚██████╔╝╚██████╔╝██║ ╚████║',
    '╚═╝  ╚═══╝╚══════╝ ╚═════╝ ╚═╝  ╚═╝ ╚═════╝  ╚═════╝ ╚═╝  ╚═══╝'
  ];
  var NARROW = [
    '┌┐┌┌─┐┌─┐┬─┐┌─┐┌─┐┌┐┌',
    '│││├┤ │ │├┬┘│ ┬│ ││││',
    '┘└┘└─┘└─┘┴└─└─┘└─┘┘└┘'
  ];

  var banner = null;

  function esc(s) {
    return s.replace(/[&<>]/g, function (c) { return c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'; });
  }

  /* Solid blocks in full ink, the box-drawing shadow in the dim tone: the
     same two-weight letter the terminal draws in one colour. */
  function art(lines) {
    return lines.map(function (l) {
      return esc(l).replace(/█+/g, '<b>$&</b>');
    }).join('\n');
  }

  function tools() {
    var v = window._neoView;
    if (!v || typeof v.count !== 'function') return null;
    var n = v.count(null);
    return n > 0 ? n : null;
  }

  function build() {
    var fold = document.querySelector('.fold');
    if (!fold || banner) return;
    var n = tools();
    banner = document.createElement('div');
    banner.className = 'ascii-banner';
    banner.setAttribute('aria-hidden', 'true');
    banner.innerHTML =
      '<pre class="ascii-banner__art ascii-banner__art--wide">' + art(WIDE) + '</pre>' +
      '<pre class="ascii-banner__art ascii-banner__art--narrow">' + art(NARROW) + '</pre>' +
      '<p class="ascii-banner__status">' +
        '<span>neorgon.com</span>' +
        (n ? '<span>' + n + ' tools online</span>' : '') +
        '<span class="ascii-banner__keys">/ search · ⌘K jump · esc esc terminal</span>' +
      '</p>';
    fold.insertBefore(banner, fold.firstChild);
  }

  function teardown() {
    if (banner) { banner.remove(); banner = null; }
  }

  /* Tag rows clip to one line by measuring rendered words (js/tags.js), and
     a monospace face changes every width, so each switch asks for a fresh
     measurement once the new style has painted. */
  function remeasure() {
    var t = window._neoTags;
    if (t && typeof t.refresh === 'function') requestAnimationFrame(function () { t.refresh(); });
  }

  function apply(name) {
    if (name === 'ascii') build(); else teardown();
  }

  var api = window._neoStyle;
  if (!api) return;
  apply(api.get());
  api.onChange(function (name, prev) {
    apply(name);
    if (name === 'ascii' || prev === 'ascii') remeasure();
  });
  /* tags.js loads after this file and measures on its own first pass, so a
     page that opens in ascii needs nothing more here. */
})();
