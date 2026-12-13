// Tests of byArtist (app/utils/artists.ts): the artists of a track in the data for search engines.
// Run: pnpm test:app
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { byArtist, cardLineProblem, coArtistProblem } from '../app/utils/artists.ts'

const SITE = 'https://example.org'

describe('byArtist', () => {
  test('a track of Mariëlle alone points to the Person of the site', () => {
    assert.deepEqual(byArtist(SITE), { '@id': 'https://example.org/#identity' })
    assert.deepEqual(byArtist(SITE, ''), { '@id': 'https://example.org/#identity' })
  })

  test('a collaboration has the Person of the site and the second artist by name only', () => {
    assert.deepEqual(byArtist(SITE, 'Voorbeeld Naam'), [
      { '@id': 'https://example.org/#identity' },
      { '@type': 'Person', name: 'Voorbeeld Naam' },
    ])
  })
})

describe('coArtistProblem', () => {
  test('a short plain name is fine', () => {
    assert.equal(coArtistProblem('Voorbeeld Naam'), undefined)
    assert.equal(coArtistProblem('Zoë van der Voorbeeld-Test'), undefined)
  })

  test('an empty value, a number, marks, an address, a bar, a long dash, a line break or spaces are reported', () => {
    for (const v of ['', '   ', 3, null, '**Naam**', '[Naam](/x/)', 'naam@voorbeeld.example', 'Naam | Naam', 'Naam \u2014 Naam', 'Naam\nNaam', ' Naam', 'Naam ', 'Naam  Naam', 'TE BEVESTIGEN', 'A'.repeat(61)])
      assert.ok(coArtistProblem(v), String(v))
  })
})

describe('cardLineProblem', () => {
  test('a collaboration has the card line "Samen met {name}."', () => {
    assert.equal(cardLineProblem('Samen met Voorbeeld Naam.', 'Voorbeeld Naam'), undefined)
    assert.match(cardLineProblem('Single uit december 2026.', 'Voorbeeld Naam') ?? '', /must be "Samen met Voorbeeld Naam\."/)
    assert.ok(cardLineProblem('Samen met Voorbeeld Naam', 'Voorbeeld Naam'))
    assert.ok(cardLineProblem('Samen met Andere Naam.', 'Voorbeeld Naam'))
  })

  test('a track without a coArtist may not have such a card line, any other line is fine', () => {
    assert.equal(cardLineProblem('Over iets moois.'), undefined)
    assert.equal(cardLineProblem('Over samen met je buren.'), undefined)
    assert.match(cardLineProblem('Samen met Voorbeeld Naam.') ?? '', /has no coArtist/)
  })
})
