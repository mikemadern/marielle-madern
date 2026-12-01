// Controleert of de deelafbeeldingen in public/afbeeldingen/og nog bij de gegevens passen. Faalt (exit 1) als een
// afbeelding ontbreekt, niet meer past bij titel, kleur, hoes, logo, blaadje, takken, lettertype of sjabloon, niet
// 1200 x 630 is, te groot is, handmatig is aangepast, bij niets meer hoort, een hoes gebruikt van een nummer buiten de
// toegestane lijst, of een titel heeft die op meer dan twee regels staat. Maakt zelf niets: dat doet pnpm og.
// Draait zonder satori of sharp en zonder netwerk, in de bouw (pnpm generate) en dus ook in Workers Builds.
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
    errors.push(`${naam} ontbreekt`)
    continue
  }
  const buffer = readFileSync(file)
  if (!line) errors.push(`${naam} staat niet in manifest.json`)
  else if (line.hash !== hashOf(item))
    errors.push(
      `${naam} past niet meer bij de gegevens (titel, kleur, hoes, logo, blaadje, takken, lettertype of sjabloon is gewijzigd)`,
    )
  else if (line.file !== sha256(buffer))
    errors.push(`${naam} is gewijzigd na het maken (niet door pnpm og)`)
  const size = jpegSize(buffer)
  if (!size || size.width !== WIDTH || size.height !== HEIGHT)
    errors.push(
      `${naam} is ${size ? `${size.width} x ${size.height}` : 'geen geldige jpg'}, moet ${WIDTH} x ${HEIGHT} zijn`,
    )
  if (buffer.length > MAX_BYTES)
    errors.push(
      `${naam} is ${Math.round(buffer.length / 1000)} KB, groter dan ${MAX_BYTES / 1000} KB`,
    )

  // Privacy: een hoes mag alleen als het nummer op de toegestane lijst staat (en bij Bestel de EP als de EP-hoes is toegestaan)
  const isAllowed =
    item.key === 'bestel-de-ep' ? allowed.ep === true : allowed.nummers.includes(item.key)
  if (line?.cover && !isAllowed)
    errors.push(
      `${naam} gebruikt een hoes die niet op de toegestane lijst staat (scripts/share-images-allowed.json)`,
    )
  if (line && line.lines > 2)
    errors.push(`${naam}: de titel staat op ${line.lines} regels, hoogstens 2`)
  // De titel staat in het midden van het paneel en binnen de kolom (en dus binnen de vierkante uitsnede, x 344 tot 856)
  if (line && !(line.titleWidth <= 512))
    errors.push(`${naam}: de titel is ${line.titleWidth} px breed, hoogstens 512`)
  if (line && !(line.titleDeviation <= 2))
    errors.push(`${naam}: de titel staat ${line.titleDeviation} px naast het midden, hoogstens 2`)
}

const names = new Set(items.map((item) => item.key))
for (const f of readdirSync(OUT_DIR))
  if (f.endsWith('.jpg') && !names.has(f.slice(0, -4)))
    errors.push(`${f} hoort bij geen pagina of nummer meer`)
for (const key of Object.keys(manifest))
  if (!names.has(key))
    errors.push(`manifest.json noemt ${key}, maar dat is geen pagina of nummer meer`)

if (errors.length) {
  console.error('Deelafbeeldingen kloppen niet meer met de gegevens:')
  for (const fout of errors) console.error(`  - ${fout}`)
  console.error(
    'Maak ze opnieuw met: pnpm og   (uitleg: README.md, "Deelafbeeldingen"), en commit public/afbeeldingen/og/.',
  )
  process.exit(1)
}
console.log(
  `Deelafbeeldingen in orde: ${items.length} van ${items.length} (public/afbeeldingen/og/).`,
)
