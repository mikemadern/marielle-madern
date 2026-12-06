// Tests of the check for the euro sign (scripts/euro-check.mjs): an ordinary space after '€' is refused, a non-breaking space is right.
// Run: pnpm test:app
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { euroProblems, visibleText } from '../scripts/euro-check.mjs'

const NBSP = ' '

describe('euroProblems', () => {
  test('an ordinary space or a tab after the euro sign is a problem, every time', () => {
    assert.equal(euroProblems('Je betaalt € 11,95 voor de CD').length, 1)
    assert.equal(euroProblems('€ 7,95 en € 4,–').length, 2)
    assert.equal(euroProblems('prijs €\t5').length, 1)
    assert.equal(euroProblems('regel een\nde cd kost € 11,95').length, 1)
    assert.ok(euroProblems('Je betaalt € 11,95')[0].includes('11,95'))
  })

  test('a non-breaking space, no space, or no euro sign is fine', () => {
    assert.deepEqual(euroProblems(`Je betaalt €${NBSP}11,95 en €${NBSP}4,–`), [])
    assert.deepEqual(euroProblems('€11,95'), [])
    assert.deepEqual(euroProblems('Geen bedrag hier, alleen EUR 5 of 5 euro'), [])
  })
})

describe('visibleText', () => {
  test('the text of the page and the meta tags, not scripts and styles', () => {
    const html = '<head><meta name="description" content="Bestel voor € 11,95"><style>a::after{content:"€ 77"}</style></head><body><p>De cd kost €&nbsp;11,95</p><script>var x = "€ 88"</script></body>'
    const text = visibleText(html)
    assert.ok(text.includes('De cd kost'))
    assert.equal(euroProblems(text).length, 1, 'only the meta description has an ordinary space')
    assert.ok(!text.includes('€ 77') && !text.includes('€ 88'))
  })
})

describe('the content of the site', () => {
  test('the amounts on the EP page and in the texts use a non-breaking space', () => {
    const page = readFileSync(new URL('../content/pages/bestel-de-ep.md', import.meta.url), 'utf-8')
    assert.deepEqual(euroProblems(page), [])
    assert.ok(page.includes(`€${NBSP}11,95`) && page.includes(`€${NBSP}7,95`) && page.includes(`€${NBSP}4,–`))
    const index = readFileSync(new URL('../app/pages/index.vue', import.meta.url), 'utf-8')
    assert.ok(index.includes('€\\u00a0${amount}'), 'the price on the home page')
  })
})
