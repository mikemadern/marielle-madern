// Tests of the order of the tracks on the home page and in the footer (app/utils/release-order.ts): by the day of release on Spotify,
// the newest first; the same day: the higher `order` first; a track without a valid day goes last.
// Run: pnpm test:app
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { parse } from 'yaml'
import { listByRelease, releaseTime, sortByRelease } from '../app/utils/release-order.ts'

const t = (slug, released, order = 1) => ({ path: `/over-de-muziek/${slug}`, order, released })

describe('sortByRelease', () => {
  test('newest first, from a string or a Date', () => {
    const list = [t('a', '2024-01-18'), t('b', new Date('2026-03-18')), t('c', '2025-06-18')]
    assert.deepEqual(sortByRelease(list).map((x) => x.path.split('/').pop()), ['b', 'c', 'a'])
  })

  test('the same day: the higher order first; the input is not changed', () => {
    const list = [t('a', '2024-07-18', 1), t('b', '2024-07-18', 3), t('c', '2024-07-18', 2)]
    const copy = [...list]
    assert.deepEqual(sortByRelease(list).map((x) => x.path.split('/').pop()), ['b', 'c', 'a'])
    assert.deepEqual(list, copy)
  })

  test('without a valid day: last', () => {
    const list = [t('a', undefined), t('b', 'soon'), t('c', '2023-06-18'), t('d', null)]
    assert.equal(sortByRelease(list)[0].path, '/over-de-muziek/c')
    assert.equal(sortByRelease(list).length, 4)
  })

  test('releaseTime only accepts a day: YYYY-MM-DD (also with a time after it) or a Date', () => {
    assert.equal(releaseTime('2026-03-18'), Date.UTC(2026, 2, 18))
    assert.equal(releaseTime('2026-03-18T00:00:00.000Z'), Date.UTC(2026, 2, 18))
    for (const bad of ['18-03-2026', '', 'nu', undefined, null]) assert.ok(Number.isNaN(releaseTime(bad)), String(bad))
  })
})

describe('listByRelease', () => {
  const all = [t('a', '2023-06-18'), t('b', '2025-09-12'), t('c', '2026-03-18')]
  test('only the tracks of the list, in the order of release; a name that does not exist is skipped', () => {
    assert.deepEqual(listByRelease(['a', 'c', 'x'], all).map((x) => x.path.split('/').pop()), ['c', 'a'])
    assert.deepEqual(listByRelease([], all), [])
  })
})

describe('the content of the site', () => {
  const dir = new URL('../content/tracks/', import.meta.url)
  const tracks = readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .map((f) => {
      const fm = parse(readFileSync(new URL(f, dir), 'utf-8').match(/^---\n([\s\S]*?)\n---/)[1])
      return { path: `/over-de-muziek/${f.replace(/\.md$/, '')}`, order: fm.order, released: fm.released }
    })
  const home = parse(readFileSync(new URL('../content/home.yml', import.meta.url), 'utf-8'))

  test('every track has a valid day, and the lists contain every track once', () => {
    for (const x of tracks) assert.ok(!Number.isNaN(releaseTime(x.released)), x.path)
    for (const list of [home.videoList, home.footerList])
      assert.deepEqual([...list].sort(), tracks.map((x) => x.path.split('/').pop()).sort())
  })

  test('the order agreed with the owner: by the release day on Spotify, the newest first', () => {
    const order = listByRelease(home.videoList, tracks).map((x) => x.path.split('/').pop())
    assert.deepEqual(order, [
      'drager-van-het-licht',
      'kijk-in-mijn-ogen',
      'het-wordt-lichter',
      'kijk-eens-waar-je-nu-staat',
      'hart-van-glas',
      'voor-nu-en-voor-altijd',
      'u-ziet-mij',
      'spiegel',
      'wat-een-liefde',
      'u-geeft-leven',
      'noem-mijn-naam',
      'in-het-licht',
    ])
    assert.deepEqual(listByRelease(home.footerList, tracks).map((x) => x.path), listByRelease(home.videoList, tracks).map((x) => x.path))
  })
})
