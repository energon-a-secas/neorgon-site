/* The page's style: clean (the board), classic (the constellation) or ascii
   (a terminal). One owner. Loaded in <head> without defer so the attribute is
   on <html> before first paint; everything else waits for the DOM.

   The choice lives in localStorage under `neorgon-style` (its own key:
   settings.js rewrites the whole `neorgon-prefs` object on every save, so a
   value another file wrote there would be lost). `?style=classic` applies
   and saves, like the header kit's `?theme=`.

   Every control is a `button[data-style-set]`; this file handles the click,
   keeps aria-pressed (and .active, for .settings-seg) in step on all of them,
   and announces a change with `neorgon:style-change` (detail.style). */
(function () {
  var KEY = 'neorgon-style';
  var LIST = ['clean', 'classic', 'ascii'];
  var root = document.documentElement;
  var listeners = [];

  function valid(v) { return LIST.indexOf(v) !== -1 ? v : null; }

  function saved() {
    try { return valid(localStorage.getItem(KEY)); } catch (e) { return null; }
  }

  var m = location.search.match(/[?&]style=([a-z]+)/);
  var fromQuery = m && valid(m[1]);
  var current = fromQuery || saved() || 'clean';
  root.dataset.style = current;
  if (fromQuery) { try { localStorage.setItem(KEY, fromQuery); } catch (e) { /* this visit only */ } }

  function paint() {
    var btns = document.querySelectorAll('button[data-style-set]');
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].getAttribute('data-style-set') === current;
      btns[i].setAttribute('aria-pressed', String(on));
      btns[i].classList.toggle('active', on);
    }
  }

  function set(name) {
    name = valid(name);
    if (!name) return false;
    if (name === current) { paint(); return true; }
    var prev = current;
    current = name;
    root.dataset.style = name;
    try { localStorage.setItem(KEY, name); } catch (e) { /* this visit only */ }
    paint();
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](name, prev); } catch (e) { console.error(e); }
    }
    document.dispatchEvent(new CustomEvent('neorgon:style-change', { detail: { style: name, previous: prev } }));
    return true;
  }

  window._neoStyle = {
    list: LIST.slice(),
    get: function () { return current; },
    set: set,
    onChange: function (fn) { if (typeof fn === 'function') listeners.push(fn); }
  };

  document.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('button[data-style-set]');
    if (btn) set(btn.getAttribute('data-style-set'));
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', paint);
  else paint();
})();
