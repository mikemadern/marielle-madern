// Writes a light record (manifest) of a generated site: per file the normalised path, size, and a SHA-256 of the
// normalised content (images, fonts and videos: of the raw bytes), plus gzip sizes for HTML, CSS and JS and the total
// size of the `_nuxt` chunks.
// Usage: node scripts/rename/snapshot.mjs <output dir> <manifest.json>            (write)
//        node scripts/rename/snapshot.mjs <output dir> --check <manifest.json>    (compare with a written one, exit 1 if not equal)
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSize, readBuild, sha256 } from './normalise.mjs'

export function makeManifest(dir) {
  const files = {}
  const chunks = []
  let chunkBytes = 0
  let chunkGzip = 0
  for (const f of readBuild(dir)) {
    const body = f.text ?? f.bytes
    const entry = { bytes: f.bytes.length, sha256: sha256(body) }
    if (f.text !== null && /\.(html|css|js)$/.test(f.path)) entry.gzip = gzipSize(f.text)
    if (f.path === '_nuxt/HASH.js' || f.path === '_nuxt/HASH.css') {
      chunks.push({ path: f.path, ...entry })
      chunkBytes += entry.bytes
      chunkGzip += entry.gzip ?? 0
    } else files[f.path] = entry
  }
  chunks.sort((a, b) => (a.sha256 < b.sha256 ? -1 : 1))
  return {
    files,
    chunks,
    totals: { files: Object.keys(files).length, chunks: chunks.length, chunkBytes, chunkGzip },
  }
}

// Lists what is different between two manifests: changed, added and removed files, and the chunk set
export function diffManifests(expected, actual) {
  const out = {
    changed: [],
    added: [],
    removed: [],
    chunks:
      expected.chunks.length === actual.chunks.length &&
      expected.chunks.every((c, i) => c.sha256 === actual.chunks[i].sha256)
        ? 'equal'
        : 'different',
  }
  for (const [path, e] of Object.entries(expected.files)) {
    const a = actual.files[path]
    if (!a) out.removed.push(path)
    else if (a.sha256 !== e.sha256) out.changed.push(path)
  }
  for (const path of Object.keys(actual.files)) if (!expected.files[path]) out.added.push(path)
  return out
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [, , dir, second, third] = process.argv
  if (dir && second === '--check' && third) {
    const diff = diffManifests(JSON.parse(readFileSync(third, 'utf8')), makeManifest(dir))
    const same =
      !diff.changed.length && !diff.added.length && !diff.removed.length && diff.chunks === 'equal'
    console.log(
      same
        ? 'equal to the reference'
        : `different: ${diff.changed.length} changed, ${diff.added.length} added, ${diff.removed.length} removed, chunks ${diff.chunks}`,
    )
    for (const [label, list] of [
      ['changed', diff.changed],
      ['added', diff.added],
      ['removed', diff.removed],
    ]) {
      for (const f of list.slice(0, 20)) console.log(`  ${label}: ${f}`)
    }
    process.exit(same ? 0 : 1)
  }
  if (!dir || !second) {
    console.error(
      'Usage: node scripts/rename/snapshot.mjs <output dir> <manifest.json> | <output dir> --check <manifest.json>',
    )
    process.exit(2)
  }
  const manifest = makeManifest(dir)
  writeFileSync(second, `${JSON.stringify(manifest, null, 2)}\n`)
  console.log(
    `${second}: ${manifest.totals.files} files, ${manifest.totals.chunks} chunks (${manifest.totals.chunkBytes} bytes)`,
  )
}
