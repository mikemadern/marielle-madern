// Maakt de deelafbeeldingen (og:image en twitter:image, 1200 x 630) in public/afbeeldingen/og en schrijft
// manifest.json daar. Sjabloon: Designer (design/deelafbeeldingen.md): kleurvlak per pagina, twee takken, een
// crème paneel met logo, blaadje en titel (of hoes, titel en logo). Techniek: satori (tekst en vormen) en sharp (jpg).
//
// Gebruik:  pnpm og                  alle afbeeldingen opnieuw maken
//           pnpm og over-mij         alleen de genoemde (naam van de pagina of het nummer)
// Niets hiervan draait in de bouw: de afbeeldingen staan in git en de bouw controleert ze met pnpm og:check.
// Lettertype: Mukta 400 (SIL Open Font License 1.1) uit @fontsource/mukta, als woff (satori leest geen woff2).
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import satori from 'satori'
import sharp from 'sharp'
import {
  FILES,
  CREME,
  HEIGHT,
  COLORS,
  MANIFEST,
  MAX_BYTES,
  OUT_DIR,
  TEXT,
  WIDTH,
  hashOf,
  loadItems,
  sha256,
  titleSize,
} from './data.mjs'

const fonts = [
  { name: 'Mukta', data: readFileSync(FILES.fontLatin), weight: 400, style: 'normal' },
  { name: 'Mukta', data: readFileSync(FILES.fontExt), weight: 400, style: 'normal' },
]
const uri = (svg) => 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64')
const logo = uri(readFileSync(FILES.logo, 'utf-8'))
// Het blaadje tekent met currentColor; als afbeelding is dat zwart
const sheet = uri(readFileSync(FILES.sheet, 'utf-8').replaceAll('currentColor', '#000000'))
// De takken: de lijn in een donkere tint (de dekking van 20% staat al in het bestand)
const branches = uri(readFileSync(FILES.branches, 'utf-8').replaceAll('#52613b', '#2d3520'))

const el = (type, style, props = {}) => ({
  type,
  props: { style: { display: 'flex', ...style }, ...props },
})
const img = (src, width, height, style = {}) => ({
  type: 'img',
  props: { src, width, height, style: { display: 'flex', ...style } },
})

const only = process.argv.slice(2)
const items = loadItems()
const unrecognized = only.filter((naam) => !items.some((item) => item.key === naam))
if (unrecognized.length) {
  console.error(
    `Onbekende naam: ${unrecognized.join(', ')}. Mogelijk: ${items.map((i) => i.key).join(', ')}`,
  )
  process.exit(1)
}

function titleElement(item, size, extra = {}, wrap = 'wrap') {
  return el(
    'div',
    {
      fontFamily: 'Mukta',
      fontWeight: 400,
      fontSize: size,
      lineHeight: 1.1,
      letterSpacing: '-0.02em',
      color: TEXT,
      textAlign: 'center',
      justifyContent: 'center',
      maxWidth: 512,
      textWrap: wrap,
      ...extra,
    },
    { children: item.title },
  )
}

// De titel meten: satori zonder ingebed lettertype zet elk woord als eigen <text> met x, y en breedte. Daaruit
// komen het aantal regels, de uiterste randen en hoe ver het midden van de regels van het midden van de kolom
// ligt. De kolom is 512 breed (600 paneel min 2 x 44) en ligt precies in de vierkante uitsnede (x 344 tot 856).
const COLUMN = 512
async function measureTitle(item, size, extra, wrap) {
  const tree = el(
    'div',
    { width: COLUMN, alignItems: 'center', flexDirection: 'column' },
    {
      children: titleElement(item, size, extra, wrap),
    },
  )
  const svg = await satori(tree, { width: COLUMN, height: 400, fonts, embedFont: false })
  const lines = new Map()
  for (const [, attrs, content] of svg.matchAll(/<text([^>]*)>([^<]*)<\/text>/g)) {
    if (!content.trim()) continue
    const num = (naam) => Number(attrs.match(new RegExp(`\\s${naam}="([\\d.]+)"`))[1])
    const line = lines.get(num('y')) ?? { min: Infinity, max: -Infinity }
    line.min = Math.min(line.min, num('x'))
    line.max = Math.max(line.max, num('x') + num('width'))
    lines.set(num('y'), line)
  }
  const lineList = [...lines.values()]
  const deviation = Math.max(...lineList.map((l) => Math.abs((l.min + l.max) / 2 - COLUMN / 2)))
  return {
    lines: lineList.length,
    width: Math.round(Math.max(...lineList.map((l) => l.max - l.min))),
    deviation: Math.round(deviation * 10) / 10,
  }
}

async function coverUri(path) {
  const buffer = await sharp(path).resize(500, 500, { fit: 'cover' }).png().toBuffer()
  return 'data:image/png;base64,' + buffer.toString('base64')
}

// Grootte en marges van de titel per variant (Designer, design/deelafbeeldingen.md, punt 3 en 4)
function titleStyle(item) {
  if (item.variant === 'home') return { size: 36, extra: { lineHeight: 1.25, marginTop: 4 } }
  if (item.variant === 'hoes')
    return { size: titleSize(item.title.length, 'hoes'), extra: { marginTop: 22 } }
  return { size: titleSize(item.title.length, 'pagina'), extra: {} }
}

async function buildTree(item, style, wrap) {
  let content
  if (item.variant === 'home') {
    content = [
      img(logo, 440, 114),
      img(sheet, 170, 52, { marginTop: 22, marginBottom: 14 }),
      titleElement(item, style.size, style.extra, wrap),
    ]
  } else if (item.variant === 'hoes') {
    content = [
      el(
        'div',
        {
          width: 250,
          height: 250,
          borderRadius: 14,
          border: '1px solid rgba(65,66,60,0.15)',
          overflow: 'hidden',
        },
        { children: img(await coverUri(item.cover), 248, 248, { borderRadius: 13 }) },
      ),
      titleElement(item, style.size, style.extra, wrap),
      img(logo, 190, 49, { marginTop: 18 }),
    ]
  } else {
    content = [
      img(logo, 300, 78),
      img(sheet, 170, 52, { marginTop: 22, marginBottom: 14 }),
      titleElement(item, style.size, style.extra, wrap),
    ]
  }
  const tree = el(
    'div',
    {
      position: 'relative',
      width: WIDTH,
      height: HEIGHT,
      background: COLORS[item.color],
      overflow: 'hidden',
    },
    {
      children: [
        img(branches, 980, 426, { position: 'absolute', left: -470, top: 150 }),
        img(branches, 980, 426, {
          position: 'absolute',
          left: 690,
          top: -150,
          transform: 'scaleX(-1)',
        }),
        el(
          'div',
          {
            position: 'absolute',
            left: 300,
            top: 55,
            width: 600,
            height: 520,
            boxSizing: 'border-box',
            borderRadius: 28,
            background: CREME,
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '34px 44px',
          },
          { children: content },
        ),
      ],
    },
  )
  return tree
}

mkdirSync(OUT_DIR, { recursive: true })
const manifest = JSON.parse(readFileSync(MANIFEST, 'utf-8').trim() || '{}')
const errors = []

for (const item of items) {
  if (only.length && !only.includes(item.key)) continue
  const style = titleStyle(item)
  // Eerst gewoon afbreken. Past de titel niet op één regel, dan evenwichtig afbreken over twee regels
  // (textWrap: balance); bij één woord op één regel zet satori dat met balance niet in het midden. De regel
  // van de home breekt altijd gewoon op de breedte ('Oprechte en authentieke' / 'aanbidding').
  let wrap = 'wrap'
  let measurement = await measureTitle(item, style.size, {}, wrap)
  if (measurement.lines > 1 && item.variant !== 'home') {
    wrap = 'balance'
    measurement = await measureTitle(item, style.size, {}, wrap)
  }
  const problem =
    measurement.lines > 2
      ? `de titel "${item.title}" is ${measurement.lines} regels op ${style.size} px; hoogstens 2 (kort de titel in of overleg met de Designer)`
      : measurement.width > COLUMN
        ? `de titel "${item.title}" is ${measurement.width} px breed, de kolom is ${COLUMN} (de vierkante uitsnede loopt van x 344 tot 856)`
        : measurement.deviation > 2
          ? `de titel "${item.title}" staat ${measurement.deviation} px naast het midden`
          : null
  if (problem) {
    errors.push(`${item.key}: ${problem}`)
    continue
  }
  const tree = await buildTree(item, style, wrap)
  const svg = await satori(tree, { width: WIDTH, height: HEIGHT, fonts })
  const jpg = await sharp(Buffer.from(svg))
    .jpeg({ quality: 82, mozjpeg: true, progressive: true })
    .toBuffer()
  if (jpg.length > MAX_BYTES) {
    errors.push(`${item.key}.jpg is ${jpg.length} bytes, maximaal ${MAX_BYTES}`)
    continue
  }
  writeFileSync(join(OUT_DIR, `${item.key}.jpg`), jpg)
  manifest[item.key] = {
    variant: item.variant,
    title: item.title,
    color: item.color,
    cover: item.cover !== null,
    lines: measurement.lines,
    titleWidth: measurement.width,
    titleDeviation: measurement.deviation,
    width: WIDTH,
    height: HEIGHT,
    bytes: jpg.length,
    format: 'jpeg',
    hash: hashOf(item),
    file: sha256(jpg),
  }
  console.log(`${item.key.padEnd(28)} ${Math.round(jpg.length / 1024)} KB`)
}

// Opruimen: afbeeldingen en regels in het manifest die bij niets meer horen
if (!only.length) {
  const names = new Set(items.map((i) => i.key))
  for (const f of readdirSync(OUT_DIR))
    if (f.endsWith('.jpg') && !names.has(f.slice(0, -4))) rmSync(join(OUT_DIR, f))
  for (const key of Object.keys(manifest)) if (!names.has(key)) delete manifest[key]
}
writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n')

if (errors.length) {
  console.error('\nDeelafbeeldingen niet gemaakt:\n' + errors.map((f) => `  - ${f}`).join('\n'))
  process.exit(1)
}
