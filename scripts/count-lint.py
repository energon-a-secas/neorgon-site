#!/usr/bin/env python3
"""Keep hand-typed tool counts and ages out of the hub's pages.

Why this exists
---------------
The hub's front pages used to state how many tools there were and how old the
catalog was, in five places: the hero sentence (computed at load), and the meta
`description`, the OpenGraph and Twitter descriptions and the JSON-LD
`description` (typed by hand, because crawlers read them before any script
runs). The typed copies went stale more than once. Commit 0db8374, "tool count
is 63, Carnet and Rewind shipped", exists because two cards shipped and those
four kept saying 61 while the hero said 63, and nothing reported it: the page
looked right in a browser precisely where it was wrong everywhere else.

The 2026-11-14 design pass removed the count and the age from all of them
(decision D11, and the copy rule in VOICE.md: counts are computed or absent, no
relative ages in static copy). The board's per-category numbers are computed
from the catalog by js/views.js and are not in the HTML at all. So this check
now holds the opposite line from the one it was written for:

  1. The crawler copy (meta description, og:description, twitter:description,
     and every JSON-LD "description") of each page below carries no number of
     tools and no age ("six months old", "3 weeks ago").
  2. Any count of tools that is still typed anywhere in those pages ("N tools")
     must equal the catalog's live count. Nothing should carry one today; if
     one comes back, it is held here rather than left to drift.
  3. A card's description on index.html (the line the category pages copy)
     carries no inventory count: "66 guides", "255 terminal commands", "six
     templates". Those are counts of a tool's own contents, typed on a page
     that tool does not own, and Agent Lore's went stale (53 against 66). A
     number that is part of what the tool does ("eight quarters", "30 days",
     "50 Kindle readers") names no inventory noun and passes.

Pages checked: index.html, about.html, and the twelve category pages at
<id>/index.html that tools/build-categories.py writes.

The live count reproduces the catalog's own exclusions (external, ghost, Soon
and archived cards), and refuses to pass on fewer than MIN_LIVE cards, which
would mean the card markup changed shape and this script is reading nothing.

Smoke check 21 in the monorepo runs a sibling of rule 2 over index.html and
about.html; keep the two in step.

Usage:
    python3 scripts/count-lint.py     # exit 1 on a finding, 2 if it cannot read the catalog
"""

import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
INDEX = ROOT / "index.html"

# The catalog has never held fewer than 40 live tools. A count near zero means
# the card markup changed shape and this script is comparing against nothing.
MIN_LIVE = 40

COUNT = re.compile(r"\b(\d+)\s+(?:open-source\s+|free\s+|small\s+)?(tools|apps|sites)\b", re.I)
WORD_NUMBERS = ("one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|"
                "a few|several|\\d+")
AGE = re.compile(r"\b(?:%s)\s+(?:day|week|month|year)s?\s+(?:old|ago)\b" % WORD_NUMBERS, re.I)

META = re.compile(
    r'<meta\s+(?:name|property)="(description|og:description|twitter:description)"\s+content="([^"]*)"',
    re.I)
LD = re.compile(r'<script type="application/ld\+json">(.*?)</script>', re.S)

CARD_DESC = re.compile(r'<div class="card-desc">(.*?)</div>', re.S)
# Nouns that name what a tool holds. Kept to inventory words on purpose, so a
# rule of the tool ("five virtues", "eight quarters") is not mistaken for one.
INVENTORY = ("guides|questions|commands|references|templates|countries|categories|"
             "lessons|recipes|entries|words|cards|decks|patterns|drills|chapters|"
             "tutorials|articles|channels|memes|emojis|badges|books|items|tips|"
             "snippets|prompts|games|tools|apps|sites|courses|exercises|phrases")
CARD_COUNT = re.compile(r"\b(?:%s)\s+(?:[a-z-]+\s+){0,2}(?:%s)\b" % (WORD_NUMBERS, INVENTORY), re.I)


def live_count(html):
    """Cards the catalog counts as live tools: the four exclusions, nothing else.

    Echoes are excluded for free: favorites.js retags its clones to
    `data-echo-id`, which is what that attribute is for.
    """
    catalog = html.split('id="secretSection"')[0]
    kept = 0
    for _, attrs in re.findall(r"<(a|div)\b([^>]*\bdata-card-id=\"[^\"]+\"[^>]*)>", catalog):
        if "external-card" in attrs or "ghost-card" in attrs:
            continue
        if 'data-status="soon"' in attrs or 'data-status="archived"' in attrs:
            continue
        kept += 1
    return kept


def ld_descriptions(text):
    out = []
    for block in LD.findall(text):
        try:
            data = json.loads(block)
        except ValueError:
            out.append(("JSON-LD (unparsed)", block))
            continue
        stack = [data]
        while stack:
            node = stack.pop()
            if isinstance(node, dict):
                for k, v in node.items():
                    if k == "description" and isinstance(v, str):
                        out.append(("JSON-LD description", v))
                    else:
                        stack.append(v)
            elif isinstance(node, list):
                stack.extend(node)
    return out


def line_of(text, needle):
    i = text.find(needle)
    return text[:i].count("\n") + 1 if i >= 0 else 0


def pages():
    yield INDEX
    about = ROOT / "about.html"
    if about.exists():
        yield about
    for page in sorted(ROOT.glob("*/index.html")):
        if 'Generated by tools/build-categories.py' in page.read_text(encoding="utf-8")[:400]:
            yield page


def main():
    live = live_count(INDEX.read_text(encoding="utf-8"))
    if live < MIN_LIVE:
        print(f"ERROR: only {live} live cards matched (expected at least {MIN_LIVE}). "
              "This check is not reading the catalog, so its 'pass' means nothing.",
              file=sys.stderr)
        return 2

    findings = []
    checked = 0
    for page in pages():
        text = page.read_text(encoding="utf-8")
        rel = page.relative_to(ROOT)
        checked += 1
        crawler = [(m.group(1), m.group(2)) for m in META.finditer(text)] + ld_descriptions(text)
        for field, value in crawler:
            for pat, what in ((COUNT, "a count"), (AGE, "an age")):
                m = pat.search(value)
                if m:
                    findings.append(f"CRAWLER {rel}:{line_of(text, value)} {field} carries {what}: "
                                    f"\"{m.group(0)}\". Crawler copy names what the tools do, never how many or how old.")
        for m in re.finditer(r"\b(\d+)\s+tools\b", text):
            if int(m.group(1)) != live:
                findings.append(f"COUNT   {rel}:{text[:m.start()].count(chr(10)) + 1} says {m.group(1)} tools, "
                                f"the catalog holds {live}. Drop the number, or compute it.")

    index = INDEX.read_text(encoding="utf-8")
    for m in CARD_DESC.finditer(index):
        hit = CARD_COUNT.search(re.sub(r"<[^>]+>", "", m.group(1)))
        if hit:
            findings.append(f"CARD    index.html:{index[:m.start()].count(chr(10)) + 1} card copy carries an "
                            f"inventory count: \"{hit.group(0)}\". Say what the tool holds, not how many.")

    for f in findings:
        print(f)
    print(f"\ncounts: {live} live tools, {checked} pages checked, {len(findings)} finding(s)")
    return 1 if findings else 0


if __name__ == "__main__":
    raise SystemExit(main())
