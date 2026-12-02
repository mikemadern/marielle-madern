// Tests of the answers to requests for a part of a video (worker/video.mjs): 206 with Content-Range, 416, the whole file, the headers.
// The static assets are simulated. Run: pnpm test:worker
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { clearVideoCache, handleVideo, parseRange } from './video.mjs'

const FILE = Uint8Array.from({ length: 1000 }, (_, i) => i % 251)
const ETAG = '"abc123"'
const env = {
  ASSETS: {
    calls: [],
    async fetch(request) {
      this.calls.push({ url: request.url, method: request.method, range: request.headers.get('range') })
      const path = new URL(request.url).pathname
      if (path !== '/video/hero.mp4') return new Response('not found', { status: 404 })
      return new Response(request.method === 'HEAD' ? null : FILE, {
        status: 200,
        headers: { 'content-type': 'video/mp4', 'content-length': String(FILE.length), etag: ETAG, 'cache-control': 'public, max-age=604800' },
      })
    },
  },
}
const get = (headers = {}, method = 'GET', path = '/video/hero.mp4') =>
  handleVideo(new Request(`https://mariellemadern.nl${path}`, { method, headers }), env)
const bytes = async (res) => new Uint8Array(await res.arrayBuffer())

describe('parseRange', () => {
  test('one range in the forms of the browsers', () => {
    assert.deepEqual(parseRange('bytes=0-1', 1000), { start: 0, end: 1 })
    assert.deepEqual(parseRange('bytes=0-', 1000), { start: 0, end: 999 })
    assert.deepEqual(parseRange('bytes=500-', 1000), { start: 500, end: 999 })
    assert.deepEqual(parseRange('bytes=-100', 1000), { start: 900, end: 999 })
    assert.deepEqual(parseRange('bytes=900-5000', 1000), { start: 900, end: 999 }, 'the end is cut at the end of the file')
    assert.deepEqual(parseRange('bytes=-5000', 1000), { start: 0, end: 999 })
  })

  test('outside the file: unsatisfiable; not a single valid range: null (the whole file)', () => {
    assert.equal(parseRange('bytes=1000-', 1000), 'unsatisfiable')
    assert.equal(parseRange('bytes=2000-3000', 1000), 'unsatisfiable')
    assert.equal(parseRange('bytes=-0', 1000), 'unsatisfiable')
    for (const odd of ['bytes=5-2', 'bytes=0-1,5-6', 'items=0-1', 'bytes=-', 'bytes=a-b', '', null, undefined])
      assert.equal(parseRange(odd, 1000), null, String(odd))
  })
})

describe('handleVideo', () => {
  test('a request for the first two bytes (what iOS Safari starts with): 206, Content-Range, the right bytes', async () => {
    const res = await get({ range: 'bytes=0-1' })
    assert.equal(res.status, 206)
    assert.equal(res.headers.get('content-range'), 'bytes 0-1/1000')
    assert.equal(res.headers.get('content-length'), '2')
    assert.equal(res.headers.get('accept-ranges'), 'bytes')
    assert.equal(res.headers.get('content-type'), 'video/mp4')
    assert.deepEqual([...(await bytes(res))], [0, 1])
  })

  test('the middle, an open end and the last bytes', async () => {
    const mid = await get({ range: 'bytes=100-199' })
    assert.equal(mid.headers.get('content-range'), 'bytes 100-199/1000')
    assert.deepEqual(await bytes(mid), FILE.slice(100, 200))
    const open = await get({ range: 'bytes=900-' })
    assert.equal(open.status, 206)
    assert.deepEqual(await bytes(open), FILE.slice(900))
    const last = await get({ range: 'bytes=-10' })
    assert.equal(last.headers.get('content-range'), 'bytes 990-999/1000')
    assert.deepEqual(await bytes(last), FILE.slice(990))
  })

  test('without a Range: the whole file, 200, now with Accept-Ranges, and the headers of the file stay', async () => {
    const res = await get()
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('accept-ranges'), 'bytes')
    assert.equal(res.headers.get('cache-control'), 'public, max-age=604800')
    assert.equal(res.headers.get('etag'), ETAG)
    assert.equal((await bytes(res)).byteLength, 1000)
  })

  test('a range outside the file: 416 with the size; a range that is not understood: the whole file', async () => {
    const out = await get({ range: 'bytes=5000-' })
    assert.equal(out.status, 416)
    assert.equal(out.headers.get('content-range'), 'bytes */1000')
    const odd = await get({ range: 'bytes=0-1,5-6' })
    assert.equal(odd.status, 200)
    assert.equal((await bytes(odd)).byteLength, 1000)
    assert.equal(odd.headers.get('content-length'), '1000')
  })

  test('If-Range: the same etag keeps the range, another one gives the whole file', async () => {
    assert.equal((await get({ range: 'bytes=0-9', 'if-range': ETAG })).status, 206)
    assert.equal((await get({ range: 'bytes=0-9', 'if-range': '"other"' })).status, 200)
  })

  test('HEAD with a range: the same headers without a body; with a Content-Length on the HEAD of the assets the file is not read (a cold memory too)', async () => {
    clearVideoCache()
    env.ASSETS.calls.length = 0
    const res = await get({ range: 'bytes=0-1' }, 'HEAD')
    assert.equal(res.status, 206)
    assert.equal(res.headers.get('content-range'), 'bytes 0-1/1000')
    assert.equal(res.headers.get('content-length'), '2')
    assert.equal((await bytes(res)).byteLength, 0)
    assert.deepEqual(env.ASSETS.calls.map((c) => c.method), ['HEAD'], 'no GET of the whole file')
    assert.equal((await get({ range: 'bytes=5000-' }, 'HEAD')).status, 416)
    assert.equal((await get({ range: 'bytes=0-1,5-6' }, 'HEAD')).status, 200)
    const whole = await get({}, 'HEAD')
    assert.equal(whole.status, 200)
    assert.equal(whole.headers.get('accept-ranges'), 'bytes')
  })

  test('the assets are never asked with the Range of the visitor: a HEAD for the headers and a GET for the whole file', async () => {
    clearVideoCache()
    env.ASSETS.calls.length = 0
    await get({ range: 'bytes=0-1' })
    assert.deepEqual(env.ASSETS.calls, [
      { url: 'https://mariellemadern.nl/video/hero.mp4', method: 'HEAD', range: null },
      { url: 'https://mariellemadern.nl/video/hero.mp4', method: 'GET', range: null },
    ])
  })

  test('the next parts of the same file are cut from the memory: only a HEAD to compare the etag', async () => {
    clearVideoCache()
    await get({ range: 'bytes=0-1' })
    env.ASSETS.calls.length = 0
    const res = await get({ range: 'bytes=500-509' })
    assert.deepEqual(await bytes(res), FILE.slice(500, 510))
    assert.deepEqual(env.ASSETS.calls.map((c) => c.method), ['HEAD'])
  })

  test('a replaced file (another etag) is read again and never served from the memory', async () => {
    clearVideoCache()
    await get({ range: 'bytes=0-1' })
    const before = env.ASSETS.fetch
    let version = 0
    env.ASSETS.fetch = async function (request) {
      const res = await before.call(this, request)
      const headers = new Headers(res.headers)
      headers.set('etag', '"new"')
      version++
      return new Response(request.method === 'HEAD' ? null : FILE.map((b) => 255 - b), { status: 200, headers })
    }
    const res = await get({ range: 'bytes=0-1' })
    env.ASSETS.fetch = before
    assert.deepEqual([...(await bytes(res))], [255, 254])
    assert.ok(version >= 2)
  })

  test('HEAD with a range when the assets give no Content-Length (as `wrangler dev`): 206 all the same; the file is read once and then comes from the memory', async () => {
    clearVideoCache()
    const before = env.ASSETS.fetch
    const calls = []
    env.ASSETS.fetch = async function (request) {
      calls.push(request.method)
      if (request.method === 'HEAD') return new Response(null, { status: 200, headers: { 'content-type': 'video/mp4', etag: ETAG } })
      return new Response(FILE, { status: 200, headers: { 'content-type': 'video/mp4', etag: ETAG } })
    }
    try {
      const res = await get({ range: 'bytes=0-1' }, 'HEAD')
      assert.equal(res.status, 206)
      assert.equal(res.headers.get('content-range'), 'bytes 0-1/1000')
      assert.equal(res.headers.get('content-length'), '2')
      assert.equal((await bytes(res)).byteLength, 0, 'no body')
      assert.deepEqual(calls, ['HEAD', 'GET'], 'the file was read once')
      calls.length = 0
      assert.equal((await get({ range: 'bytes=0-9' }, 'HEAD')).status, 206)
      assert.deepEqual(calls, ['HEAD'], 'the second time the size comes from the memory')
    } finally {
      env.ASSETS.fetch = before
    }
  })

  test('HEAD with a range when the size cannot be found at all: 200 with only the headers (allowed)', async () => {
    clearVideoCache()
    const before = env.ASSETS.fetch
    env.ASSETS.fetch = async () => new Response(null, { status: 200, headers: { 'content-type': 'video/mp4', etag: ETAG } })
    try {
      const res = await get({ range: 'bytes=0-1' }, 'HEAD')
      assert.equal(res.status, 200)
      assert.equal(res.headers.get('accept-ranges'), 'bytes')
    } finally {
      env.ASSETS.fetch = before
    }
  })

  test('HEAD without a range goes to the assets as a HEAD and gets Accept-Ranges', async () => {
    env.ASSETS.calls.length = 0
    const res = await get({}, 'HEAD')
    assert.equal(res.headers.get('accept-ranges'), 'bytes')
    assert.deepEqual(env.ASSETS.calls.map((c) => c.method), ['HEAD'])
  })

  test('another path, another method, or a file that does not exist: not changed', async () => {
    assert.equal(await get({}, 'GET', '/over-mij/'), null)
    assert.equal(await get({}, 'GET', '/videos/hero.mp4'), null)
    assert.equal(await get({}, 'POST'), null)
    const missing = await get({ range: 'bytes=0-1' }, 'GET', '/video/niet-bestaand.mp4')
    assert.equal(missing.status, 404)
  })
})

describe('the Worker and its configuration', () => {
  test('the Worker asks handleVideo first and leaves the rest to the API and the static assets (index.mjs cannot be imported by Node: it needs the bundler for the json)', () => {
    const source = readFileSync(new URL('./index.mjs', import.meta.url), 'utf-8')
    const video = source.indexOf('await handleVideo(request, env)')
    assert.ok(video > 0)
    assert.ok(video < source.indexOf('await handle(request, env'))
    assert.ok(source.includes('return result ?? env.ASSETS.fetch(request)'))
  })

  test('wrangler.jsonc sends /api/* and /video/* to the Worker first, and nothing else', () => {
    const text = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf-8').replace(/^\s*\/\/.*$/gm, '')
    const config = JSON.parse(text.replace(/,(\s*[}\]])/g, '$1'))
    assert.deepEqual(config.assets.run_worker_first, ['/api/*', '/video/*'])
  })
})
