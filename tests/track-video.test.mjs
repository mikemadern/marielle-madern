// Tests of the VideoObject of a track (app/utils/track-video.ts): the data for search engines about the YouTube video on the page.
// Run: pnpm test:app
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { trackVideo, VIDEO_PUBLISHED, videoThumbnail } from '../app/utils/track-video.ts'

const SITE = 'https://example.org'
const TRACK = {
  path: '/over-de-muziek/voorbeeld',
  title: 'Voorbeeld',
  cardLine: 'Een korte regel over het nummer.',
  videoStill: '/videos/voorbeeld.webp',
  videoPublished: '2025-06-18T00:00:50+02:00',
  youtube: 'abcdefghijk',
}

describe('trackVideo', () => {
  test('has what Google asks for: name, thumbnailUrl, uploadDate and embedUrl, with description and duration', () => {
    assert.deepEqual(trackVideo(SITE, TRACK, 'PT4M0S'), {
      '@type': 'VideoObject',
      '@id': 'https://example.org/over-de-muziek/voorbeeld/#video',
      name: 'Voorbeeld',
      description: 'Een korte regel over het nummer.',
      thumbnailUrl: 'https://example.org/afbeeldingen/videos/voorbeeld-1280.webp',
      uploadDate: '2025-06-18T00:00:50+02:00',
      duration: 'PT4M0S',
      embedUrl: 'https://www.youtube-nocookie.com/embed/abcdefghijk',
      inLanguage: 'nl',
    })
  })

  test('the player address is the one without cookies, never youtube.com itself', () => {
    assert.match(
      trackVideo(SITE, TRACK, 'PT4M0S').embedUrl,
      /^https:\/\/www\.youtube-nocookie\.com\/embed\//,
    )
  })
})

describe('videoThumbnail', () => {
  test('the still in its largest size, from the path in the content', () => {
    assert.equal(videoThumbnail('/videos/spiegel.webp'), '/afbeeldingen/videos/spiegel-1280.webp')
    assert.equal(videoThumbnail('videos/spiegel.jpg'), '/afbeeldingen/videos/spiegel-1280.webp')
  })
})

describe('VIDEO_PUBLISHED', () => {
  test('a date with time and time zone is fine', () => {
    assert.match('2025-06-18T00:00:50+02:00', VIDEO_PUBLISHED)
    assert.match('2026-12-07T12:00:04+01:00', VIDEO_PUBLISHED)
    assert.match('2024-09-05T05:55:03-07:00', VIDEO_PUBLISHED)
  })

  test('without time, without time zone or in another form it is refused', () => {
    for (const value of [
      '2025-06-18',
      '2025-06-18T00:00:50',
      '2025-06-18T00:00:50Z',
      '18-06-2025 00:00',
      '',
    ])
      assert.doesNotMatch(value, VIDEO_PUBLISHED, value)
  })
})
