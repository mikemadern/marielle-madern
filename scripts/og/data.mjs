// Data for the share images (og:image and twitter:image, 1200 x 630): which images there are,
// what is on them and what the input of the hash consists of. One source for scripts/og/make.mjs (makes the
// images) and scripts/og/check.mjs (checks them in the build, without satori or sharp).
// Layout: Designer, design/deelafbeeldingen.md (template with color field, cream panel, logo, leaf and title).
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

// If you change something in the layout in make.mjs, raise this number: then no hash matches any more and
// pnpm og makes everything again.
export const TEMPLATE_VERSION = 2

export const COLORS = { sage: '#acb897', 'light-gold': '#e3d49b', blush: '#f2d5cd' }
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

// Size of the title, by the number of characters (spaces count) and the variant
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

// All images: the home, every page in content/pages and every track in content/tracks.
// A new page or a new track therefore comes along by itself (a track only gets its cover once it is on the
// allowed list, otherwise the logo).
export function loadItems() {
  const allowed = JSON.parse(
    readFileSync(join(ROOT, 'scripts', 'share-images-allowed.json'), 'utf-8'),
  )
  const home = parse(readFileSync(join(ROOT, 'content', 'home.yml'), 'utf-8')) ?? {}
  const release = readdirSync(join(ROOT, 'content', 'releases'))
    .filter((f) => f.endsWith('.yml'))
    .map((f) => parse(readFileSync(join(ROOT, 'content', 'releases', f), 'utf-8')) ?? {})[0]
  const items = []

  if (!home.shareImageLine) throw new Error('content/home.yml: shareImageLine ontbreekt')
  items.push({
    key: 'home',
    variant: 'home',
    color: 'sage',
    title: home.shareImageLine,
    cover: null,
  })

  for (const f of readdirSync(join(ROOT, 'content', 'pages'))
    .filter((f) => f.endsWith('.md'))
    .sort()) {
    const d = kopblok(join(ROOT, 'content', 'pages', f))
    const key = f.replace(/\.md$/, '')
    // Bestel de EP shows the cover of the EP, if the owner has allowed that
    const withEpCover = key === 'bestel-de-ep' && allowed.ep === true
    items.push({
      key,
      variant: withEpCover ? 'hoes' : 'pagina',
      color: d.color ?? 'sage',
      title: d.title,
      cover: withEpCover ? searchSource(release.cover) : null,
    })
  }

  for (const f of readdirSync(join(ROOT, 'content', 'tracks'))
    .filter((f) => f.endsWith('.md'))
    .sort()) {
    const d = kopblok(join(ROOT, 'content', 'tracks', f))
    const key = f.replace(/\.md$/, '')
    const withCover = allowed.tracks.includes(key)
    items.push({
      key,
      variant: withCover ? 'hoes' : 'pagina',
      color: 'light-gold',
      title: d.title,
      cover: withCover ? searchSource(d.cover?.src) : null,
    })
  }
  return items
}

// The hash of everything that determines the image: the data of the item, the files it is made from
// (logo, leaf, branches, font, cover) and the version of the template.
export function hashOf(item) {
  const input = {
    version: TEMPLATE_VERSION,
    item: { ...item, cover: item.cover ? item.cover.replace(ROOT, '') : null },
    color: COLORS[item.color],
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

// Width and height from a JPEG, without a package (for the check in the build)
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
