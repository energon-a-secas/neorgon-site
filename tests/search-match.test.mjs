// The looser half of the hub's search, against the hub's own cards.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const { find } = createRequire(import.meta.url)('./load-match.cjs')

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const cards = html.split(/(?=<(?:a|div) class="site-card)/).slice(1).map((c) => ({
  id: /data-card-id="([^"]+)"/.exec(c)?.[1],
  name: /card-name">([^<]+)/.exec(c)?.[1] || '',
  desc: /card-desc">([^<]+)/.exec(c)?.[1] || '',
  tagText: [...c.matchAll(/card-tag">([^<]+)/g)].map((m) => m[1]).join(' '),
  keywords: /data-keywords="([^"]*)"/.exec(c.slice(0, 900))?.[1] || '',
})).filter((c) => c.id)
const top = (q, n = 3) => (find(q, cards)?.hits || []).slice(0, n).map((h) => h.id)

test('the hub has cards to search', () => assert.ok(cards.length > 60))

for (const [q, id] of [
  ['organizational chart', 'rama'], ['organigrama', 'rama'], ['chart of my organization', 'rama'],
  ['make a powerpoint', 'slides'], ['curriculum', 'resume-forge'], ['piano lessons', 'runcible'],
  ['sismos', 'sitrep'], ['production outage', 'runbook'],
]) test(`"${q}" finds ${id}`, () => assert.ok(top(q).includes(id), top(q).join(', ')))

test('a misspelling is corrected, and says so', () => {
  const r = find('org chrt', cards)
  assert.equal(r.how, 'typo')
  assert.equal(r.query, 'org chart')
  assert.ok(top('headahce').some((id) => /head/.test(id)))
  assert.equal(top('kubernets')[0], 'infradrills')
  assert.equal(find('orgnization chart', cards).hits[0].id, 'rama')
})

test('nonsense finds nothing', () => assert.equal(find('zzzqqq', cards), null))
test('a partial answer is marked as one', () => assert.equal(find('kanji spreadsheet', cards).how, 'some'))
