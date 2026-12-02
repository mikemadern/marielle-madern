// Range requests for the files in /video/. Cloudflare's static assets answer a request for a part of a file (the header `Range`) with
// the whole file and status 200, and without `Accept-Ranges`. iOS Safari plays a video through requests for parts (`Range: bytes=0-1` first,
// then more) and may not start a video from a server that does not answer them with 206: the header video then starts late or only after a
// few tries, when the whole file happens to be in the cache. This answers them: 206 with `Content-Range` for one range, 416 for a range that
// is outside the file, and the whole file (200) for anything else, always with `Accept-Ranges: bytes`. Only /video/* goes through here
// (wrangler.jsonc: assets.run_worker_first); the file itself comes from the static assets, with its own headers (public/_headers).
export const VIDEO_PREFIX = '/video/'

// Reads a header value 'bytes=<from>-<to>', 'bytes=<from>-' or 'bytes=-<last>' for a file of `size` bytes. Gives { start, end } (both included),
// 'unsatisfiable' (a range outside the file) or null (not a single valid range: the whole file is sent).
export function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec((header ?? '').trim())
  if (!m || (m[1] === '' && m[2] === '')) return null
  if (m[1] === '') {
    const last = Number(m[2])
    if (last === 0) return 'unsatisfiable'
    return { start: Math.max(0, size - last), end: size - 1 }
  }
  const start = Number(m[1])
  const end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1)
  if (start >= size) return 'unsatisfiable'
  if (end < start) return null
  return { start, end }
}

// The bytes of the last videos that were asked for in parts, kept in the memory of the Worker (one instance serves many requests): a video is asked for in
// several parts, and without this every part would read the whole file from the static assets again (the file is 2.9 MB). Kept per path and checked against the
// etag of the file, so a replaced file is never served from here. At most CACHE_MAX bytes in total (a Worker has 128 MB).
const CACHE_MAX = 8 * 1024 * 1024
const cache = new Map()
export const clearVideoCache = () => cache.clear()

async function bytesOf(env, url, etag) {
  const hit = cache.get(url.pathname)
  if (hit && etag && hit.etag === etag) return hit.bytes
  const asset = await env.ASSETS.fetch(new Request(url, { method: 'GET' }))
  if (!asset.ok) return null
  const bytes = new Uint8Array(await asset.arrayBuffer())
  cache.delete(url.pathname)
  let total = bytes.byteLength
  for (const v of cache.values()) total += v.bytes.byteLength
  while (total > CACHE_MAX && cache.size) {
    const [oldest, v] = cache.entries().next().value
    cache.delete(oldest)
    total -= v.bytes.byteLength
  }
  if (bytes.byteLength <= CACHE_MAX && etag) cache.set(url.pathname, { etag, bytes })
  return bytes
}

// The size of the file for a HEAD with a Range: from the Content-Length of the HEAD to the assets (Cloudflare's assets give it; the local `wrangler dev` does
// not, and neither does a GET inside the Worker: the length is added later), else from the copy in the memory, else by reading the file once (it is then in the
// memory for the next time). A HEAD with a Range is rare (video players do not use it), so that one read is the simplest thing that is right. 0 when the file
// cannot be read: the HEAD then gets 200 with only the headers, which is allowed.
async function sizeOf(env, url, meta) {
  const fromHead = Number(meta.headers.get('content-length'))
  if (Number.isInteger(fromHead) && fromHead > 0) return fromHead
  const bytes = await bytesOf(env, url, meta.headers.get('etag'))
  return bytes ? bytes.byteLength : 0
}

// Gives a Response for a request to /video/..., or null for everything else (then the static assets answer).
export async function handleVideo(request, env) {
  const url = new URL(request.url)
  if (!url.pathname.startsWith(VIDEO_PREFIX)) return null
  if (request.method !== 'GET' && request.method !== 'HEAD') return null
  const range = request.headers.get('range')
  const head = request.method === 'HEAD'
  if (!range) {
    // The whole file, as a stream (nothing is held in memory), now with Accept-Ranges
    const asset = await env.ASSETS.fetch(new Request(url, { method: request.method }))
    if (!asset.ok) return asset
    const headers = new Headers(asset.headers)
    headers.set('accept-ranges', 'bytes')
    return new Response(head ? null : asset.body, { status: 200, headers })
  }
  // A range: the headers of the file first (a HEAD of the assets does not read the file), then the bytes (from the memory if the etag is the same)
  const meta = await env.ASSETS.fetch(new Request(url, { method: 'HEAD' }))
  if (!meta.ok) return meta
  const etag = meta.headers.get('etag')
  const headers = new Headers(meta.headers)
  headers.set('accept-ranges', 'bytes')
  // A HEAD only needs the headers: the size comes from the HEAD of the assets, the file itself is not read
  if (head) {
    const size = await sizeOf(env, url, meta)
    const same = !request.headers.get('if-range') || request.headers.get('if-range') === etag
    const r = size > 0 && same ? parseRange(range, size) : null
    if (r === null) return new Response(null, { status: 200, headers })
    if (r === 'unsatisfiable') {
      headers.set('content-range', `bytes */${size}`)
      headers.delete('content-length')
      return new Response(null, { status: 416, headers })
    }
    headers.set('content-range', `bytes ${r.start}-${r.end}/${size}`)
    headers.set('content-length', String(r.end - r.start + 1))
    return new Response(null, { status: 206, headers })
  }
  // If-Range: only a range of the same version of the file (the etag); otherwise the whole file
  const ifRange = request.headers.get('if-range')
  const same = !ifRange || ifRange === etag
  const body = await bytesOf(env, url, etag)
  if (!body) return meta
  const size = body.byteLength
  const r = same ? parseRange(range, size) : null
  if (r === null) {
    headers.set('content-length', String(size))
    return new Response(head ? null : body, { status: 200, headers })
  }
  if (r === 'unsatisfiable') {
    headers.set('content-range', `bytes */${size}`)
    headers.delete('content-length')
    return new Response(null, { status: 416, headers })
  }
  headers.set('content-range', `bytes ${r.start}-${r.end}/${size}`)
  headers.set('content-length', String(r.end - r.start + 1))
  return new Response(head ? null : body.slice(r.start, r.end + 1), { status: 206, headers })
}
