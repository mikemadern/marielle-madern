// Gegevens voor de deelafbeeldingen (og:image en twitter:image, 1200 x 630): welke afbeeldingen er zijn,
// wat erop staat en waar de invoer van de hash uit bestaat. Eén bron voor scripts/og/make.mjs (maakt de
// afbeeldingen) en scripts/og/check.mjs (controleert ze in de bouw, zonder satori of sharp).
// Opmaak: Designer, design/deelafbeeldingen.md (sjabloon met kleurvlak, crème paneel, logo, blaadje en titel).
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'

export const ROOT = fileURLToPath(new URL('../..', import.meta.url))
export const OUT_DIR = join(ROOT, 'public', 'afbeeldingen', 'og')
export const MANIFEST = join(OUT_DIR, 'manifest.json')
export const WIDTH = 1200
export const HEIGHT = 630
export const MAX_BYTES = 150_000

// Verander je iets aan de opmaak in maak.mjs, verhoog dit getal: dan klopt geen enkele hash meer en maakt
// pnpm og alles opnieuw.
export const TEMPLATE_VERSION = 2

export const COLORS = { sage: '#acb897', lichtgoud: '#e3d49b', blush: '#f2d5cd' }
export const TEXT = '#41423c'
export const CREME = '#faf5ef'

export const FILES = {
  logo: join(ROOT, 'public', 'logo', 'mariellemadern-logo-donker.svg'),
  sheet: join(ROOT, 'public', 'illustraties', 'blad.svg'),
  branches: join(ROOT, 'scripts', 'og', 'illustration-branches.svg'),
  fontLatin: join(
    ROOT,
    'node_modules',
    '@fontsource',
    'mukta',
    'files',
    'mukta-latin-400-normal.woff',
  ),
  fontExt: join(
    ROOT,
    'node_modules',
    '@fontsource',
    'mukta',
    'files',
    'mukta-latin-ext-400-normal.woff',
  ),
}

export const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex')

// Grootte van de titel, volgens het aantal tekens (spaties tellen mee) en de variant
export function titleSize(characters, variant) {
  if (variant === 'pagina') return characters <= 16 ? 68 : characters <= 19 ? 58 : 50
  return characters <= 19 ? 58 : 50
}

const kopblok = (path) => {
  const m = readFileSync(path, 'utf-8').match(/^---\n([\s\S]*?)\n---/)
  return parse(m?.[1] ?? '') ?? {}
}

const searchSource = (src) => {
  const bare = String(src)
    .replace(/^\//, '')
    .replace(/\.[^./]+$/, '')
  for (const ext of ['webp', 'jpg', 'jpeg', 'png']) {
    const path = join(ROOT, 'app', 'bronafbeeldingen', `${bare}.${ext}`)
    if (existsSync(path)) return path
  }
  throw new Error(`Bronafbeelding ${src} staat niet in app/bronafbeeldingen`)
}

// Alle afbeeldingen: de home, elke pagina in content/paginas en elk nummer in content/nummers.
// Een nieuwe pagina of een nieuw nummer komt dus vanzelf mee (een nummer krijgt zijn hoes pas als het op de
// toegestane lijst staat, anders het logo).
export function loadItems() {
  const allowed = JSON.parse(
    readFileSync(join(ROOT, 'scripts', 'share-images-allowed.json'), 'utf-8'),
  )
  const home = parse(readFileSync(join(ROOT, 'content', 'home.yml'), 'utf-8')) ?? {}
  const uitgave = readdirSync(join(ROOT, 'content', 'uitgaven'))
    .filter((f) => f.endsWith('.yml'))
    .map((f) => parse(readFileSync(join(ROOT, 'content', 'uitgaven', f), 'utf-8')) ?? {})[0]
  const items = []

  if (!home.deelafbeeldingRegel) throw new Error('content/home.yml: deelafbeeldingRegel ontbreekt')
  items.push({
    key: 'home',
    variant: 'home',
    kleur: 'sage',
    titel: home.deelafbeeldingRegel,
    cover: null,
  })

  for (const f of readdirSync(join(ROOT, 'content', 'paginas'))
    .filter((f) => f.endsWith('.md'))
    .sort()) {
    const d = kopblok(join(ROOT, 'content', 'paginas', f))
    const key = f.replace(/\.md$/, '')
    // Bestel de EP toont de hoes van de EP, als de eigenaar dat heeft toegestaan
    const withEpCover = key === 'bestel-de-ep' && allowed.ep === true
    items.push({
      key,
      variant: withEpCover ? 'hoes' : 'pagina',
      kleur: d.kleur ?? 'sage',
      titel: d.title,
      cover: withEpCover ? searchSource(uitgave.cover) : null,
    })
  }

  for (const f of readdirSync(join(ROOT, 'content', 'nummers'))
    .filter((f) => f.endsWith('.md'))
    .sort()) {
    const d = kopblok(join(ROOT, 'content', 'nummers', f))
    const key = f.replace(/\.md$/, '')
    const withCover = allowed.nummers.includes(key)
    items.push({
      key,
      variant: withCover ? 'hoes' : 'pagina',
      kleur: 'lichtgoud',
      titel: d.title,
      cover: withCover ? searchSource(d.cover?.src) : null,
    })
  }
  return items
}

// De hash van alles wat de afbeelding bepaalt: de gegevens van het item, de bestanden waar hij uit is gemaakt
// (logo, blaadje, takken, lettertype, hoes) en de versie van het sjabloon.
export function hashOf(item) {
  const input = {
    version: TEMPLATE_VERSION,
    item: { ...item, cover: item.cover ? item.cover.replace(ROOT, '') : null },
    kleur: COLORS[item.kleur],
    files: Object.fromEntries(
      Object.entries(FILES).map(([naam, path]) => [naam, sha256(readFileSync(path))]),
    ),
    coverFile: item.cover ? sha256(readFileSync(item.cover)) : null,
  }
  return sha256(JSON.stringify(input))
}

export function readManifest() {
  return existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf-8')) : {}
}

// Breedte en hoogte uit een JPEG, zonder pakket (voor de controle in de bouw)
export function jpegSize(buffer) {
  if (buffer[0] !== 0xff || buffer[1] !== 0xd8) return null
  let i = 2
  while (i + 9 < buffer.length) {
    if (buffer[i] !== 0xff) return null
    const marker = buffer[i + 1]
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return { height: buffer.readUInt16BE(i + 5), width: buffer.readUInt16BE(i + 7) }
    i += 2 + buffer.readUInt16BE(i + 2)
  }
  return null
}
