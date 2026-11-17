#!/usr/bin/env python3
"""Build the hub's category surfaces from the registry and the hub's own cards.

The twelve visitor categories are defined once, in the monorepo's registry
(docs/site-registry.json, `groups`). Four things on neorgon.com are made from
them, and this script writes all four:

  css/categories.css       each category's accent and icon, as CSS tokens
  index.html (board)       the category board in the fold, between the
                           <!-- neo-board:start --> and <!-- neo-board:end --> markers
  <id>/index.html          one static page per category, with its tools as cards
  sitemap.xml (entries)    the twelve pages, between <!-- neo-categories --> markers

Which tool sits in which category is read from the hub itself: the cards under
each `.card-group[data-group]` in index.html, in the order the hub shows them.
The registry only says what a category is called, what it means and how it
looks. A card's one line is the first sentence of its description on the hub,
so a tool is described once.

It also checks what nothing else checks: that the hub's sections carry the
registry's labels and accents in the registry's order, and that every app in
projects/apps-site/data/apps.json has a card in its category, linking to its
page, with the right platform and status.

Usage (from the hub repo, or anywhere):
    python3 tools/build-categories.py            # write everything
    python3 tools/build-categories.py --check    # exit 1 if anything is stale

Python standard library only. Needs the monorepo checkout around the hub, since
the registry lives there; without it the script exits 2 and says so.
"""

import argparse
import base64
import hashlib
import html
import json
import re
import sys
import urllib.parse
from pathlib import Path

HUB = Path(__file__).resolve().parent.parent
ROOT = HUB.parent.parent
REGISTRY = ROOT / "docs" / "site-registry.json"
APPS = HUB.parent / "apps-site" / "data" / "apps.json"
HUB_ICON = ROOT / "packages" / "neorgon-ui" / "header" / "hub-icon.svg"
INDEX = HUB / "index.html"
SITEMAP = HUB / "sitemap.xml"
CSS = HUB / "css" / "categories.css"
ORIGIN = "https://neorgon.com"

ICON_WRAP = ('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
             'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{}</svg>')

# The Header Kit's before-paint theme guard, byte for byte. Its sha256 goes in
# each page's CSP, so a change here changes the hash the pages carry.
THEME_GUARD = ("(function(){var m=location.search.match(/[?&]theme=([\\w-]+)/)||document.cookie"
               ".match(/(?:^|;\\s*)neo_theme=([\\w-]+)/);if(m&&m[1]!=='default')document."
               "documentElement.dataset.theme=decodeURIComponent(m[1]);})();")

TAG = re.compile(r"<(/?)(a|div)\b[^>]*>", re.I)


def esc(text):
    return html.escape(text, quote=True)


def fail(msg, code=2):
    print(msg, file=sys.stderr)
    raise SystemExit(code)


# ── Reading the hub ────────────────────────────────────────────────────────

def element_end(text, start):
    """Index just past the <a> or <div> element that opens at `start`."""
    first = TAG.match(text, start)
    name = first.group(2).lower()
    depth = 0
    for t in TAG.finditer(text, start):
        if t.group(2).lower() != name:
            continue
        if t.group(1):
            depth -= 1
            if depth == 0:
                return t.end()
        elif not t.group(0).endswith("/>"):
            depth += 1
    fail("index.html: unbalanced <%s> at offset %d" % (name, start))


def first_sentence(text):
    text = re.sub(r"\s+", " ", text).strip()
    m = re.match(r"(.+?[.!?])(\s|$)", text)
    return m.group(1) if m else text


def read_card(block):
    """The fields a category page shows, from one hub card's markup."""
    opening = re.match(r"<(a|div)\b([^>]*)>", block)
    attrs = opening.group(2)
    cls = re.search(r'\bclass="([^"]*)"', attrs).group(1).split()

    def attr(name):
        m = re.search(r'\b%s="([^"]*)"' % name, attrs)
        return html.unescape(m.group(1)) if m else None

    href = attr("href") or attr("data-href")
    if not href:
        # A multi-tool card is a <div> whose sub-tools carry the links; the
        # page links its first one, which is the tool's own front door.
        sub = re.search(r'class="subtool-item"[^>]*href="([^"]+)"|href="([^"]+)"[^>]*class="subtool-item"', block)
        if sub and "soon" not in (attr("data-status") or ""):
            href = html.unescape(sub.group(1) or sub.group(2))
    name = re.search(r'<h3 class="card-name">(.*?)</h3>', block, re.S)
    desc = re.search(r'<div class="card-desc">(.*?)</div>', block, re.S)
    icon = re.search(r"--icon:\s*url\('([^']+)'\)", block)
    img = re.search(r'<img class="card-(?:app|site)-icon[^"]*" src="([^"]+)"', block)
    brand = re.search(r'<img src="([^"]+)" class="card-site-icon"', block)
    platform = re.search(r'<span class="card-platform">([^<]+)</span>', block)
    accent = re.search(r"--card-accent:\s*([^;\"]+)", attrs)
    art = (img or brand).group(1) if (img or brand) else None
    if art and not art.startswith(("/", "http")):
        art = "/" + art
    return {
        "id": attr("data-card-id"),
        "href": href,
        "name": html.unescape(re.sub(r"<[^>]+>", "", name.group(1)).strip()) if name else attr("data-card-id"),
        "line": html.unescape(first_sentence(re.sub(r"<[^>]+>", "", desc.group(1)))) if desc else "",
        "status": attr("data-status"),
        "app": "app-card" in cls,
        "external": "external-card" in cls,
        "icon": icon.group(1) if icon else None,
        "img": art,
        "platform": platform.group(1).strip() if platform else None,
        "accent": accent.group(1).strip() if accent else "#94a3b8",
    }


def read_hub(text):
    """Each catalog section in order: id, label, accent, and its cards by shelf."""
    sections = []
    for m in re.finditer(r'<div class="card-group"([^>]*)>', text):
        attrs = m.group(1)
        gid = re.search(r'\bdata-group="([^"]+)"', attrs)
        if not gid:
            continue
        end = element_end(text, m.start())
        body = text[m.end():end]
        # The name may sit inside the link to the category page (<a class="group-link">).
        label = re.search(r'<h2 class="group-label">(?:<span[^>]*></span>)?\s*(?:<a [^>]*>)?([^<]+)(?:</a>)?</h2>', body)
        color = re.search(r"--group-color:\s*(#[0-9a-fA-F]{6})", attrs)
        shelves = []
        for g in re.finditer(r'<div class="sites-grid"([^>]*)>', body):
            gend = element_end(body, g.start())
            shelf = re.search(r'\bdata-shelf="([^"]+)"', g.group(1))
            cards = []
            for c in re.finditer(r'<(?:a|div)\b[^>]*\bclass="site-card[^"]*"[^>]*>', body[g.end():gend]):
                start = g.end() + c.start()
                cards.append(read_card(body[start:element_end(body, start)]))
            shelves.append({"id": shelf.group(1) if shelf else None, "cards": cards})
        sections.append({
            "id": gid.group(1),
            "label": html.unescape(label.group(1).strip()) if label else gid.group(1),
            "accent": color.group(1).lower() if color else None,
            "parent": (re.search(r'\bdata-parent="([^"]+)"', attrs) or [None, None])[1],
            "shelves": shelves,
        })
    return sections


# ── Pieces ─────────────────────────────────────────────────────────────────

def icon_svg(group, cls):
    svg = ICON_WRAP.format(group["icon_svg"])
    return svg.replace("<svg ", '<svg class="%s" ' % cls, 1)


def icon_data_uri(group):
    svg = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" '
           'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">%s</svg>'
           % group["icon_svg"].replace("currentColor", "#000"))
    # '#' must be escaped: unescaped, it ends the URL and the icon draws nothing.
    return "data:image/svg+xml," + urllib.parse.quote(svg, safe=" =:/,;'.-")


def build_css(groups):
    lines = [
        "/* Generated by tools/build-categories.py from docs/site-registry.json.",
        "   Do not edit: change the registry's GROUPS, run make registry, then the",
        "   script. Each category's accent and icon, as tokens any element can wear",
        "   through [data-cat] (the board, the rail, the category pages) or through",
        "   its catalog section. The icon is a mask, so it takes the colour around it. */",
        "",
    ]
    for g in groups:
        lines.append('[data-cat="%s"],\n.card-group[data-group="%s"] {\n  --cat-accent: %s;\n  --cat-icon: url("%s");\n}'
                     % (g["id"], g["id"], g["accent"], icon_data_uri(g)))
    lines.append("")
    return "\n".join(lines)


def sample_html(samples):
    """Each sample in its own span, the separator inside the second, so a
    narrow board can drop the second whole instead of cutting it mid-word."""
    return "".join('<span class="cat-tile__sample">%s%s</span>' % (" · " if i else "", esc(name))
                   for i, name in enumerate(samples))


def board_html(groups, sections):
    by_id = {s["id"]: s for s in sections}
    out = ['<ul class="cat-board" id="catBoard" aria-labelledby="board-heading">']
    for g in groups:
        sec = by_id.get(g["id"])
        cards = [c for shelf in (sec["shelves"] if sec else []) for c in shelf["cards"]]
        samples = [c["name"] for c in cards if not c["app"] and not c["external"]
                   and c["status"] not in ("soon", "archived")][:2]
        out.append(
            '      <li><button type="button" class="cat-tile" data-cat="%s" aria-pressed="false">'
            '<span class="cat-icon" aria-hidden="true"></span>'
            '<span class="cat-tile__name">%s</span>'
            '<span class="cat-tile__count" data-board-count></span>'
            '<span class="cat-tile__samples"><span class="visually-hidden">, including </span>%s</span>'
            '</button></li>' % (g["id"], esc(g["label"]), sample_html(samples)))
    out.append("    </ul>")
    return "\n".join(out)


def facet_labels(registry):
    return {f["id"]: f["label"] for f in registry.get("facets", [])}


PLATFORM_FACETS = {"iphone", "android"}


def card_facets(card, facets_by_card, labels, apps_listed=False):
    """A tool's facets. When the category also lists the app as its own card,
    the platform chip lives on the app card only, so the web tool and its app
    (HeadPain and HeadPain for iPhone) are told apart at a glance."""
    if card["app"]:
        return [card["platform"]] if card["platform"] else []
    return [labels[f] for f in facets_by_card.get(card["id"], [])
            if f in labels and not (apps_listed and f in PLATFORM_FACETS)]


def item_html(card, facets_by_card, labels, apps_listed=False):
    pills = []
    if card["status"] == "soon":
        pills.append('<span class="neo-pill" data-state="soon">Soon</span>')
    if card["status"] == "archived":
        pills.append('<span class="neo-pill" data-state="archived">Archived</span>')
    chips = "".join('<span class="neo-chip neo-chip--facet">%s</span>' % esc(f) for f in card_facets(card, facets_by_card, labels, apps_listed))
    if card["icon"]:
        art = '<span class="card-site-icon" aria-hidden="true" style="--icon: url(\'%s\')"></span>' % esc(card["icon"])
    elif card["img"]:
        art = '<img src="%s" alt="" width="40" height="40" loading="lazy" decoding="async">' % esc(card["img"])
    else:
        art = ""
    inner = (
        '<span class="cat-item__icon" aria-hidden="true">%s</span>'
        '<span class="cat-item__text"><span class="cat-item__head"><span class="cat-item__name">%s</span>%s</span>'
        '<span class="cat-item__line">%s</span></span>'
        % (art, esc(card["name"]), "".join(pills), esc(card["line"])))
    if chips:
        inner += '<span class="cat-item__facets">%s</span>' % chips
    style = ' style="--card-accent: %s"' % esc(card["accent"])
    if card["href"]:
        return '        <li class="cat-item"%s><a class="cat-item__link" href="%s">%s</a></li>' % (
            style, esc(card["href"]), inner)
    return '        <li class="cat-item cat-item--soon"%s><div class="cat-item__link">%s</div></li>' % (style, inner)


# "Neorgon tools on Neorgon" says nothing, and half that page is the code's
# homes (GitHub, GitLab, Docker Hub), not tools: it gets a name of its own.
PAGE_NAMES = {"neorgon": "News, apps and code"}
OG_TITLES = {"neorgon": "News, apps and code from Neorgon"}


def page_html(g, groups, sections, registry, hub_icon):
    labels = facet_labels(registry)
    facets_by_card = {s["card_id"]: s.get("facets") or [] for s in registry["sites"] if s.get("card_id")}
    sec = next(s for s in sections if s["id"] == g["id"])
    shelf_labels = {sh["id"]: sh["label"] for sh in g.get("shelves", [])}
    apps_listed = any(c["app"] for sh in sec["shelves"] for c in sh["cards"])
    lists = []
    for shelf in sec["shelves"]:
        if shelf["id"]:
            lists.append('      <h2 class="cat-shelf" id="%s">%s</h2>' % (
                esc(shelf["id"]), esc(shelf_labels.get(shelf["id"], shelf["id"]))))
        lists.append('      <ul class="cat-list">')
        lists += [item_html(c, facets_by_card, labels, apps_listed) for c in shelf["cards"]]
        lists.append("      </ul>")
    for child in sections:
        if child["parent"] == g["id"]:
            lists.append('      <h2 class="cat-shelf" id="archive">%s</h2>' % esc(child["label"]))
            lists.append('      <ul class="cat-list cat-list--archive">')
            lists += [item_html(c, facets_by_card, labels) for shelf in child["shelves"] for c in shelf["cards"]]
            lists.append("      </ul>")

    others = []
    for o in groups:
        current = ' aria-current="page"' if o["id"] == g["id"] else ""
        others.append('        <li><a class="neo-chip neo-chip--category" href="/%s/" data-cat="%s"%s><span class="cat-icon neo-chip__icon" aria-hidden="true"></span><span class="neo-chip__label">%s</span></a></li>'
                      % (o["id"], o["id"], current, esc(o["label"])))

    name = PAGE_NAMES.get(g["id"], "%s tools" % g["label"])
    title = "%s | Neorgon" % name
    desc = g["definition"]
    url = "%s/%s/" % (ORIGIN, g["id"])
    guard_hash = base64.b64encode(hashlib.sha256(THEME_GUARD.encode()).digest()).decode()
    csp = ("default-src 'self'; base-uri 'self'; form-action 'none'; object-src 'none'; "
           "script-src 'self' 'sha256-%s' https://gc.zgo.at https://static.cloudflareinsights.com; "
           "style-src 'self' 'unsafe-inline' https://cdn.neorgon.org; img-src 'self' data: https://neorgon.goatcounter.com; "
           "font-src 'self'; connect-src 'self' https://neorgon.goatcounter.com https://cloudflareinsights.com; "
           "frame-src 'none'; worker-src 'none'; upgrade-insecure-requests" % guard_hash)
    hub_home = "\n".join("      " + line if line else line for line in hub_icon.split("\n"))
    jsonld = json.dumps({
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        "name": name,
        "description": desc,
        "url": url,
        "isPartOf": {"@type": "WebSite", "name": "Neorgon", "url": ORIGIN + "/"},
    }, ensure_ascii=False)

    return """<!DOCTYPE html>
<!-- Generated by tools/build-categories.py from docs/site-registry.json and the
     hub's own cards. Do not edit: change the card on index.html or the
     registry's GROUPS, then run the script. -->
<html lang="en" style="color-scheme: dark;">
<head>
  <meta charset="UTF-8">
  <meta name="color-scheme" content="dark">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="{csp}">
  <meta name="referrer" content="strict-origin-when-cross-origin">
  <link rel="icon" type="image/svg+xml" href="/favicon.svg">
  <link rel="icon" type="image/x-icon" href="/favicon.ico" sizes="16x16 32x32 48x48">
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
  <meta name="apple-mobile-web-app-title" content="Neorgon">
  <link rel="manifest" href="/site.webmanifest">
  <meta name="neo-mark" content="on">
  <title>{title}</title>
  <meta name="description" content="{desc}">
  <meta property="og:title" content="{og_title}">
  <meta property="og:description" content="{desc}">
  <meta property="og:type" content="website">
  <meta property="og:url" content="{url}">
  <meta property="og:site_name" content="Neorgon">
  <meta property="og:locale" content="en_US">
  <meta property="og:image" content="https://neorgon.com/og-preview.jpg">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{og_title}">
  <meta name="twitter:description" content="{desc}">
  <meta name="twitter:image" content="https://neorgon.com/og-preview.jpg">
  <meta name="robots" content="index, follow">
  <link rel="canonical" href="{url}">
  <meta name="theme-color" content="#000912">
  <meta name="neo-repo" content="energon-a-secas/neorgon-site">
  <script type="application/ld+json">{jsonld}</script>
  <link rel="stylesheet" href="https://cdn.neorgon.org/v1.0.0/styles/base.css">
  <link rel="stylesheet" href="/css/style.css">
  <link rel="stylesheet" href="/css/categories.css">
  <link rel="stylesheet" href="/css/category-page.css">
  <script>{guard}</script>
  <link rel="stylesheet" href="/css/neorgon-header.css">
  <link rel="stylesheet" href="/css/neorgon-themes.css">
  <link rel="stylesheet" href="https://cdn.neorgon.org/v1.0.0/header/season.css">
  <script defer src="/js/neorgon-header.js"></script>
  <link rel="stylesheet" href="/css/neorgon-footer.css">
  <script defer src="/js/neorgon-footer.js"></script>
  <link rel="stylesheet" href="/css/neorgon-parts.css">
</head>
<body class="cat-page-body">

<div class="orb orb-1"></div>
<div class="orb orb-2"></div>
<div class="grid-bg"></div>

<div class="page">
  <a class="skip-link" href="#tools">Skip to the tools</a>

  <header class="header-bar" data-header-mode="hub">
    <div class="header-logo">
      <a href="./" class="header-title-link">
        <img class="header-logo-img" src="/energon-classic-logo.png" alt="" width="36" height="36">
        <div class="header-title-wrap"><h1>{label}</h1></div>
      </a>
    </div>
    <div class="header-right">
      <a class="header-home" href="https://neorgon.com/" title="neorgon.com" aria-label="Neorgon home">
{hub_home}
      </a>
    </div>
  </header>

  <main class="cat-page sites-section" id="tools" data-cat="{gid}">
    <nav class="neo-crumb" aria-label="Breadcrumb">
      <a href="/?c={gid}">Neorgon</a><span class="neo-crumb__sep" aria-hidden="true">/</span><span aria-current="page">{label}</span>
    </nav>
    <div class="cat-mast">
      <span class="cat-mast__icon" aria-hidden="true">{icon}</span>
      <p class="cat-mast__def">{definition}</p>
    </div>
{lists}
    <nav class="cat-others" aria-label="Categories">
      <ul>
{others}
      </ul>
    </nav>
  </main>

  <footer class="neo-footer" data-footer-mode="minimal">
    Neorgon · Tools for Engineers ·
    <a href="/about.html">About</a> ·
    <a href="/blog/">Blog</a> ·
    <a href="/privacy/">Privacy</a> ·
    <a href="https://github.com/energon-a-secas" target="_blank" rel="noopener noreferrer">GitHub</a>
  </footer>
</div>

</body>
</html>
""".format(
        csp=csp, title=esc(title), desc=esc(desc), og_title=esc(OG_TITLES.get(g["id"], "%s tools on Neorgon" % g["label"])),
        url=esc(url), jsonld=jsonld.replace("</", "<\\/"), guard=THEME_GUARD, label=esc(g["label"]),
        hub_home=hub_home, gid=esc(g["id"]), icon=icon_svg(g, "cat-mast__svg"),
        definition=esc(g["definition"]), lists="\n".join(lists), others="\n".join(others))


def sitemap_block(groups):
    rows = ["  <!-- neo-categories: generated by tools/build-categories.py -->"]
    rows += ["  <url><loc>%s/%s/</loc><changefreq>monthly</changefreq><priority>0.6</priority></url>"
             % (ORIGIN, g["id"]) for g in groups]
    rows.append("  <!-- /neo-categories -->")
    return "\n".join(rows)


def splice(text, start_marker, end_marker, block, where):
    a = text.find(start_marker)
    b = text.find(end_marker)
    if a < 0 or b < 0 or b < a:
        fail("%s: markers %s ... %s not found" % (where, start_marker, end_marker))
    return text[:a] + block + text[b + len(end_marker):]


# ── Checks nothing else makes ──────────────────────────────────────────────

def check_sections(groups, sections, problems):
    hub = [s for s in sections if s["id"] in {g["id"] for g in groups}]
    if [s["id"] for s in hub] != [g["id"] for g in groups]:
        problems.append("index.html: the catalog sections are %s; the registry's order is %s"
                        % ([s["id"] for s in hub], [g["id"] for g in groups]))
    for g in groups:
        s = next((x for x in sections if x["id"] == g["id"]), None)
        if not s:
            continue
        if s["label"] != g["label"]:
            problems.append("index.html: section %s is labelled %r, the registry says %r" % (g["id"], s["label"], g["label"]))
        if s["accent"] != g["accent"]:
            problems.append("index.html: section %s uses %s, the registry's accent is %s" % (g["id"], s["accent"], g["accent"]))


def check_apps(sections, problems):
    if not APPS.is_file():
        print("note: %s not found, app cards not checked" % APPS)
        return
    apps = json.loads(APPS.read_text(encoding="utf-8"))["apps"]
    cards = {c["id"]: (s["id"], c) for s in sections for sh in s["shelves"] for c in sh["cards"] if c["app"]}
    for app in apps:
        cid = "app-" + app["id"]
        if cid not in cards:
            problems.append("index.html: %s (apps.json) has no card %s" % (app["name"], cid))
            continue
        section, card = cards[cid]
        page = (app.get("pages", {}).get("help") or [{}])[0].get("url")
        if section != app["category"]:
            problems.append("index.html: %s sits in %s, apps.json says %s" % (cid, section, app["category"]))
        if page and card["href"] != page:
            problems.append("index.html: %s links %s, its page is %s" % (cid, card["href"], page))
        if card["platform"] != app["platforms"][0]:
            problems.append("index.html: %s says %s, apps.json says %s" % (cid, card["platform"], app["platforms"][0]))
        if (card["status"] == "soon") != (app["status"] != "available"):
            problems.append("index.html: %s is %s on the hub, apps.json says %s"
                            % (cid, card["status"] or "available", app["status"]))
    extra = set(cards) - {"app-" + a["id"] for a in apps}
    for cid in sorted(extra):
        problems.append("index.html: app card %s has no entry in apps.json" % cid)


# ── Main ───────────────────────────────────────────────────────────────────

def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--check", action="store_true", help="write nothing; exit 1 if anything is stale")
    args = ap.parse_args()

    if not REGISTRY.is_file():
        fail("build-categories: %s not found. The registry lives in the monorepo around "
             "this repo; run the script from that checkout." % REGISTRY)
    registry = json.loads(REGISTRY.read_text(encoding="utf-8"))
    groups = registry.get("groups") or []
    if len(groups) != 12:
        fail("build-categories: expected twelve categories in the registry, found %d" % len(groups))

    index = INDEX.read_text(encoding="utf-8")
    sections = read_hub(index)
    if sum(len(sh["cards"]) for s in sections for sh in s["shelves"]) < 40:
        fail("build-categories: found fewer than 40 cards in index.html; the card markup "
             "changed shape and this script is reading nothing")
    hub_icon = HUB_ICON.read_text(encoding="utf-8").strip() if HUB_ICON.is_file() else None
    if not hub_icon:
        m = re.search(r'<svg class="nh-hub-icon".*?</svg>', (HUB / "workspace" / "index.html").read_text(encoding="utf-8"), re.S)
        hub_icon = re.sub(r"\n\s+", "\n  ", m.group(0)) if m else ""

    problems = []
    check_sections(groups, sections, problems)
    check_apps(sections, problems)

    wanted = {}
    wanted[CSS] = build_css(groups)
    wanted[INDEX] = splice(index, "<!-- neo-board:start -->", "<!-- neo-board:end -->",
                           "<!-- neo-board:start -->\n    " + board_html(groups, sections) + "\n    <!-- neo-board:end -->",
                           "index.html")
    wanted[SITEMAP] = splice(SITEMAP.read_text(encoding="utf-8"), "  <!-- neo-categories", "<!-- /neo-categories -->",
                             sitemap_block(groups), "sitemap.xml")
    for g in groups:
        wanted[HUB / g["id"] / "index.html"] = page_html(g, groups, sections, registry, hub_icon)

    stale = [p for p, body in wanted.items() if not p.is_file() or p.read_text(encoding="utf-8") != body]
    if args.check:
        for p in stale:
            problems.append("%s is not what the script writes: run tools/build-categories.py" % p.relative_to(HUB))
        for p in problems:
            print("STALE  " + p)
        print("categories: %d pages, %d problem(s)" % (len(groups), len(problems)))
        return 1 if problems else 0

    for p in stale:
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(wanted[p], encoding="utf-8")
        print("wrote " + str(p.relative_to(HUB)))
    for p in problems:
        print("PROBLEM  " + p)
    print("categories: %d pages, %d file(s) written, %d problem(s)" % (len(groups), len(stale), len(problems)))
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
