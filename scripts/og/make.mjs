// Makes the share images (og:image and twitter:image, 1200 x 630) in public/afbeeldingen/og and writes
// manifest.json there. Template: Designer (design/deelafbeeldingen.md): color field per page, two branches, a
// cream panel with logo, leaf and title (or cover, title and logo). Technique: satori (text and shapes) and sharp (jpg).
//
// Usage:  pnpm og                  make all images again
//         pnpm og over-mij         only the ones named (name of the page or the track)
// None of this runs in the build: the images are in git and the build checks them with pnpm og:check.
// Font: Mukta 400 (SIL Open Font License 1.1) from @fontsource/mukta, as woff (satori does not read woff2).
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
// The leaf draws with currentColor; as an image that is black
const sheet = uri(readFileSync(FILES.sheet, 'utf-8').replaceAll('currentColor', '#000000'))
// The branches: the line in a dark tint (the opacity of 20% is already in the file)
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

// Measuring the title: satori without an embedded font puts every word as its own <text> with x, y and width. From that
// come the number of lines, the outer edges and how far the middle of the lines is from the middle of the column.
// The column is 512 wide (600 panel minus 2 x 44) and lies exactly in the square crop (x 344 to 856).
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

// Size and margins of the title per variant (Designer, design/deelafbeeldingen.md, points 3 and 4)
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
  // First simply break. If the title does not fit on one line, then break evenly over two lines
  // (textWrap: balance); with one word on one line satori does not put that in the middle with balance. The line
  // of the home always breaks simply on the width ('Oprechte en authentieke' / 'aanbidding').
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

// Clean up: images and lines in the manifest that belong to nothing any more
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
