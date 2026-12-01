// After the rename of the names in scripts/og, the manifest of the share images (public/afbeeldingen/og/manifest.json) has to
// follow: its keys are the names of the fields that scripts/og/maak.mjs writes, and its `hash` is a hash of data with those
// names in it. The images themselves do not change: only the keys are translated with the names of the rename (ident-map.json,
// written by apply.mjs) and the hash is calculated again with the renamed scripts/og/data.mjs. `bestand` (the hash of the
// image file) stays, so any difference in an image would still be found by `pnpm og:check`.
// Usage: node scripts/rename/og-manifest.mjs [--root <dir>]
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const at = process.argv.indexOf('--root')
const root = resolve(at === -1 ? process.cwd() : process.argv[at + 1])
const maps = JSON.parse(readFileSync(join(root, 'scripts/rename/plan/ident-map.json'), 'utf8'))
const names = new Map([
  ...Object.entries(maps.base),
  ...Object.entries(maps.files['scripts/og/maak.mjs'] ?? {}),
])
// the values of the colour key that were renamed in the content step (lichtgoud is light-gold)
const contentMapFile = join(root, 'scripts/rename/plan/applied-content-map.json')
const colourValues = existsSync(contentMapFile)
  ? new Map(JSON.parse(readFileSync(contentMapFile, 'utf8')).values.map((e) => [e.old, e.new]))
  : new Map()
const data = await import(pathToFileURL(join(root, 'scripts/og/data.mjs')).href)
const file = join(root, 'public/afbeeldingen/og/manifest.json')
const old = JSON.parse(readFileSync(file, 'utf8'))
const items = new Map(data.loadItems().map((item) => [item.key, item]))
const next = {}
for (const [key, entry] of Object.entries(old)) {
  const renamed = Object.fromEntries(
    Object.entries(entry).map(([k, v]) => [
      names.get(k) ?? k,
      names.get(k) === 'color' ? (colourValues.get(v) ?? v) : v,
    ]),
  )
  const item = items.get(key)
  if (!item) throw new Error(`manifest.json names ${key}, which is not a page or a track`)
  renamed.hash = data.hashOf(item)
  next[key] = renamed
}
writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`)
console.log(
  `${Object.keys(next).length} entries of the manifest follow the rename; the images are unchanged`,
)
