// Tests of the check for links to other websites (scripts/external-links-check.mjs).
// Run: pnpm test:app
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { externalLinkProblems } from '../scripts/external-links-check.mjs'

const page = (a) => `<html><head><link href="https://fonts.example/x.css" rel="stylesheet"></head><body>${a}</body></html>`
const HOST = 'mariellemadern.nl'

describe('externalLinkProblems', () => {
  test('an icon link with target, rel and the note in the aria-label is fine', () => {
    const a = '<a href="https://www.facebook.com/x" target="_blank" rel="noopener noreferrer" aria-label="Facebook (opent in een nieuw tabblad)">i</a>'
    assert.deepEqual(externalLinkProblems(page(a), HOST), [])
  })

  test('a link in running text with nofollow and a hidden note is fine', () => {
    const a = '<a href="https://www.brevo.com/p/" rel="nofollow noopener noreferrer" target="_blank">tekst<span><span class="visually-hidden"> (opent in een nieuw tabblad)</span></span></a>'
    assert.deepEqual(externalLinkProblems(page(a), HOST), [])
  })

  test('a link without target, without rel or without the note is reported, each with its own message', () => {
    const none = externalLinkProblems(page('<a href="https://open.spotify.com/track/1">Spotify</a>'), HOST)
    assert.equal(none.length, 4)
    assert.ok(none.some((p) => p.includes('target="_blank"')))
    assert.ok(none.some((p) => p.includes('noopener')))
    assert.ok(none.some((p) => p.includes('noreferrer')))
    assert.ok(none.some((p) => p.includes('screen reader')))
    const half = '<a href="https://x.example/" target="_blank" rel="noopener" aria-label="X (opent in een nieuw tabblad)">x</a>'
    assert.deepEqual(externalLinkProblems(page(half), HOST), ['the external link https://x.example/ has no rel="noreferrer"'])
  })

  test('mailto, internal links, the own host and <link> tags are not external links', () => {
    const a =
      '<a href="mailto:a@b.nl">m</a><a href="/privacy/">p</a><a href="#x">x</a><a href="https://mariellemadern.nl/contact/">c</a>'
    assert.deepEqual(externalLinkProblems(page(a), HOST), [])
  })
})
