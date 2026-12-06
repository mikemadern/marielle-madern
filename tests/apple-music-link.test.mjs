// Tests of the form of the Apple Music link of a track (app/utils/apple-music.ts).
// Run: pnpm test:app
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { APPLE_MUSIC_LINK } from '../app/utils/apple-music.ts'

describe('APPLE_MUSIC_LINK', () => {
  test('the form of the links of the site is accepted', () => {
    for (const url of [
      'https://music.apple.com/nl/album/kijk-in-mijn-ogen/6832287146?i=6832287147',
      'https://music.apple.com/nl/album/voor-nu-en-voor-altijd-feat-ralph-van-manen/1819990802?i=1819990954',
    ])
      assert.equal(APPLE_MUSIC_LINK.test(url), true, url)
  })

  test('another host, the album only, the artist page, http, a tracking parameter or other text around it are refused', () => {
    for (const url of [
      'https://example.com/nl/album/x/1?i=2',
      'https://music.apple.com/nl/album/x/1',
      'https://music.apple.com/nl/artist/mari%C3%ABlle-madern/1692097525',
      'http://music.apple.com/nl/album/x/1?i=2',
      'https://music.apple.com/nl/album/x/1?i=2&uo=4',
      'https://music.apple.com/us/album/x/1?i=2',
      ' https://music.apple.com/nl/album/x/1?i=2',
      '',
    ])
      assert.equal(APPLE_MUSIC_LINK.test(url), false, url)
  })
})
