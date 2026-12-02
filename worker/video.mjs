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

// Gives a Response for a request to /video/..., or null for everything else (then the static assets answer).
export async function handleVideo(request, env) {
  const url = new URL(request.url)
  if (!url.pathname.startsWith(VIDEO_PREFIX)) return null
  if (request.method !== 'GET' && request.method !== 'HEAD') return null
  // The whole file from the static assets, without the conditional headers of the visitor (the range is cut here)
  const asset = await env.ASSETS.fetch(new Request(url, { method: 'GET' }))
  if (!asset.ok) return asset
  const headers = new Headers(asset.headers)
  headers.set('accept-ranges', 'bytes')
  const head = request.method === 'HEAD'
  const range = request.headers.get('range')
  // If-Range: only a range of the same version of the file (the etag); otherwise the whole file
  const ifRange = request.headers.get('if-range')
  const same = !ifRange || ifRange === asset.headers.get('etag')
  if (!range || !same) return new Response(head ? null : asset.body, { status: 200, headers })

  const body = new Uint8Array(await asset.arrayBuffer())
  const size = body.byteLength
  const r = parseRange(range, size)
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
