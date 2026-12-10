(function () {
  const PREFS_KEY = 'neorgon-prefs';
  const btn = document.getElementById('settingsBtn');
  const panel = document.getElementById('settingsPanel');
  if (!btn || !panel) return;

  /* Quiet by default: sound and the cursor glow are opt-in, so a first visit
     is a list of tools, not a show. A visitor who turned them on keeps them. */
  const defaults = { sound: false, glow: false, previews: false, bg: 'stars', musicAutoMatch: true, musicTrack: null };

  function loadPrefs() {
    try { return Object.assign({}, defaults, JSON.parse(localStorage.getItem(PREFS_KEY))); }
    catch { return { ...defaults }; }
  }

  function savePrefs(p) {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); }
    catch { /* Preferences still work for this visit when storage is unavailable. */ }
  }

  const prefs = loadPrefs();

  function applyPref(key, val) {
    prefs[key] = val;
    savePrefs(prefs);
    if (key === 'sound') window._neoSoundEnabled = val;
    if (key === 'glow') {
      const glow = document.getElementById('cursorGlow');
      if (glow) glow.style.display = val ? '' : 'none';
    }
    if (key === 'previews') {
      window._neoPreviewsEnabled = val;
      document.dispatchEvent(new Event('neorgon:previews-change'));
    }
  }

  function initToggle(id, key) {
    const tog = document.getElementById(id);
    if (!tog) return;
    tog.classList.toggle('on', prefs[key]);
    tog.setAttribute('aria-checked', String(prefs[key]));
    applyPref(key, prefs[key]);
    tog.addEventListener('click', () => {
      const val = !prefs[key];
      tog.classList.toggle('on', val);
      tog.setAttribute('aria-checked', String(val));
      applyPref(key, val);
    });
  }

  initToggle('togSound', 'sound');
  initToggle('togGlow', 'glow');
  initToggle('togPreviews', 'previews');

  /* Music auto-match toggle */
  const togMusicMatch = document.getElementById('togMusicMatch');
  const musicTrackRow = document.getElementById('musicTrackRow');

  function applyMusicAutoMatch(val) {
    prefs.musicAutoMatch = val;
    savePrefs(prefs);
    if (togMusicMatch) {
      togMusicMatch.classList.toggle('on', val);
      togMusicMatch.setAttribute('aria-checked', String(val));
    }
    if (musicTrackRow) musicTrackRow.style.display = val ? 'none' : '';
    if (window._neoMusicAutoMatch) window._neoMusicAutoMatch(val);
  }

  applyMusicAutoMatch(prefs.musicAutoMatch);

  if (togMusicMatch) {
    togMusicMatch.addEventListener('click', () => applyMusicAutoMatch(!prefs.musicAutoMatch));
  }

  /* Music track picker */
  const musicPicker = document.getElementById('musicPicker');
  if (musicPicker) {
    const trackBtns = musicPicker.querySelectorAll('button[data-track]');
    const activeTrack = prefs.musicTrack || prefs.bg || 'stars';
    trackBtns.forEach(b => b.classList.toggle('active', b.dataset.track === activeTrack));

    trackBtns.forEach(b => {
      b.addEventListener('click', () => {
        prefs.musicTrack = b.dataset.track;
        savePrefs(prefs);
        trackBtns.forEach(btn => btn.classList.toggle('active', btn.dataset.track === b.dataset.track));
        if (window._neoMusicTrackSwitch) window._neoMusicTrackSwitch(b.dataset.track);
      });
    });
  }

  /* Background picker */
  const bgPicker = document.getElementById('bgPicker');
  if (bgPicker) {
    const bgBtns = bgPicker.querySelectorAll('button[data-bg]');

    function applyBg(mode) {
      prefs.bg = mode;
      savePrefs(prefs);
      bgBtns.forEach(b => b.classList.toggle('active', b.dataset.bg === mode));

      if (mode === 'stars') {
        if (window.matrixOff) window.matrixOff();
        if (window.interventionOff) window.interventionOff();
        if (window.evangelionOff) window.evangelionOff();
        if (window.eggOff) window.eggOff();
      } else {
        if (window.matrixKill) window.matrixKill();
        if (window.interventionKill) window.interventionKill();
        if (window.evangelionKill) window.evangelionKill();
        if (window.eggKill) window.eggKill();
        if (mode === 'matrix' && window.matrixOn) window.matrixOn();
        if (mode === 'intervention' && window.interventionOn) window.interventionOn();
        if (mode === 'evangelion' && window.evangelionOn) window.evangelionOn();
        if (mode === 'egg' && window.eggOn) window.eggOn();
      }

      /* Switch music to match background */
      if (window._neoMusicSwitch) window._neoMusicSwitch(mode);
    }

    /* Restore saved bg */
    bgBtns.forEach(b => b.classList.toggle('active', b.dataset.bg === prefs.bg));
    const eggBg = document.getElementById('eggBackground');
    if (eggBg && prefs.bg === 'egg') {
      setTimeout(() => { eggBg.classList.add('active'); }, 100);
    }
    if (prefs.bg === 'matrix') {
      setTimeout(() => { if (window.matrixOn) window.matrixOn(); }, 100);
    } else if (prefs.bg === 'intervention') {
      setTimeout(() => { if (window.interventionOn) window.interventionOn(); }, 100);
    } else if (prefs.bg === 'evangelion') {
      setTimeout(() => { if (window.evangelionOn) window.evangelionOn(); }, 100);
    }

    bgBtns.forEach(b => {
      b.addEventListener('click', () => applyBg(b.dataset.bg));
    });

    /* Sync: if terminal toggles matrix, update picker */
    window._neoBgSync = function (mode) {
      prefs.bg = mode;
      savePrefs(prefs);
      bgBtns.forEach(b => b.classList.toggle('active', b.dataset.bg === prefs.bg));
    };
  }

  /* Global flags fall back to the saved pref, so a consumer still reads the
     visitor's choice when its toggle element is missing from the panel. */
  if (window._neoSoundEnabled === undefined) window._neoSoundEnabled = prefs.sound;
  if (window._neoPreviewsEnabled === undefined) window._neoPreviewsEnabled = prefs.previews;

  /* A disclosure: the button says whether the panel is open, Escape closes it
     and hands focus back to the button. The panel itself leaves the tab order
     when closed (visibility in style.css), so it is never a Tab stop nobody
     can see. */
  function setOpen(open) {
    const focusInside = panel.contains(document.activeElement);
    panel.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', String(open));
    /* Lifts the page above the Antenne layer while open (style.css). */
    document.body.classList.toggle('settings-open', open);
    /* Closing hides the panel, so focus inside it would drop to <body>. */
    if (!open && focusInside) btn.focus();
  }

  btn.addEventListener('click', e => {
    const open = !panel.classList.contains('open');
    setOpen(open);
    /* A pointer close should not leave focus parked on the button: the header
       kit keeps the bar on screen for as long as it holds focus. */
    if (!open && e.detail > 0) btn.blur();
  });

  document.addEventListener('click', e => {
    if (!panel.contains(e.target) && !btn.contains(e.target)) setOpen(false);
  });

  /* Escape closes the panel wherever focus is, including after the "," key
     opened it without moving focus. Capture phase, so it runs before
     terminal.js counts Escapes toward opening the terminal. */
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !panel.classList.contains('open')) return;
    e.stopPropagation();
    const here = document.activeElement;
    const giveBack = here === btn || here === document.body || panel.contains(here);
    setOpen(false);
    if (giveBack) btn.focus();
  }, true);

  /* ── Keyboard shortcut: , ───────────────────────────────────────── */
  document.addEventListener('keydown', e => {
    if (e.key !== ',') return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement.isContentEditable) return;
    if (document.activeElement.closest('.term-overlay')) return;
    btn.click();
  });
})();
