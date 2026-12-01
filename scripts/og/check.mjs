// Checks whether the share images in public/afbeeldingen/og still match the data. Fails (exit 1) if an
// image is missing, no longer matches title, color, cover, logo, leaf, branches, font or template, is not
// 1200 x 630, is too large, was changed by hand, belongs to nothing any more, uses a cover of a track outside the
// allowed list, or has a title that is on more than two lines. Makes nothing itself: pnpm og does that.
// Runs without satori or sharp and without network, in the build (pnpm generate) and so also in Workers Builds.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  HEIGHT,
  MAX_BYTES,
  OUT_DIR,
  ROOT,
  WIDTH,
  hashOf,
  jpegSize,
  loadItems,
  readManifest,
  sha256,
} from './data.mjs'

const items = loadItems()
const manifest = readManifest()
const allowed = JSON.parse(
  readFileSync(join(ROOT, 'scripts', 'share-images-allowed.json'), 'utf-8'),
)
const errors = []

for (const item of items) {
  const naam = `${item.key}.jpg`
  const file = join(OUT_DIR, naam)
  const line = manifest[item.key]
  if (!existsSync(file)) {
    errors.push(`${naam} is missing`)
    continue
  }
  const buffer = readFileSync(file)
  if (!line) errors.push(`${naam} is not in manifest.json`)
  else if (line.hash !== hashOf(item))
    errors.push(
      `${naam} no longer matches the data (title, color, cover, logo, leaf, branches, font or template has changed)`,
    )
  else if (line.file !== sha256(buffer))
    errors.push(`${naam} was changed after it was made (not by pnpm og)`)
  const size = jpegSize(buffer)
  if (!size || size.width !== WIDTH || size.height !== HEIGHT)
    errors.push(
      `${naam} is ${size ? `${size.width} x ${size.height}` : 'not a valid jpg'}, must be ${WIDTH} x ${HEIGHT}`,
    )
  if (buffer.length > MAX_BYTES)
    errors.push(
      `${naam} is ${Math.round(buffer.length / 1000)} KB, groter dan ${MAX_BYTES / 1000} KB`,
    )

  // Privacy: a cover may only be used if the track is on the allowed list (and at Bestel de EP if the EP cover is allowed)
  const isAllowed =
    item.key === 'bestel-de-ep' ? allowed.ep === true : allowed.tracks.includes(item.key)
  if (line?.cover && !isAllowed)
    errors.push(
      `${naam} uses a cover that is not on the allowed list (scripts/share-images-allowed.json)`,
    )
  if (line && line.lines > 2)
    errors.push(`${naam}: the title is on ${line.lines} lines, at most 2`)
  // The title is in the middle of the panel and within the column (and so within the square crop, x 344 to 856)
  if (line && !(line.titleWidth <= 512))
    errors.push(`${naam}: the title is ${line.titleWidth} px wide, at most 512`)
  if (line && !(line.titleDeviation <= 2))
    errors.push(`${naam}: the title is ${line.titleDeviation} px off the middle, at most 2`)
}

const names = new Set(items.map((item) => item.key))
for (const f of readdirSync(OUT_DIR))
  if (f.endsWith('.jpg') && !names.has(f.slice(0, -4)))
    errors.push(`${f} belongs to no page or track any more`)
for (const key of Object.keys(manifest))
  if (!names.has(key))
    errors.push(`manifest.json names ${key}, but that is no longer a page or track`)

if (errors.length) {
  console.error('Share images no longer match the data:')
  for (const fout of errors) console.error(`  - ${fout}`)
  console.error(
    'Make them again with: pnpm og   (explanation: README.md, "Share images"), and commit public/afbeeldingen/og/.',
  )
  process.exit(1)
}
console.log(
  `Share images in order: ${items.length} of ${items.length} (public/afbeeldingen/og/).`,
)
