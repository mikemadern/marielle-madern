// Tests of byArtist (app/utils/artists.ts): the artists of a track in the data for search engines.
// Run: pnpm test:app
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { byArtist } from '../app/utils/artists.ts'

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
