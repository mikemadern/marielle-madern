// Checks all files in content/ for missing or wrong fields.
// Nuxt Content does not do that strictly itself: an error in the header block otherwise silently gives a broken page.
// Runs on every build (pnpm generate). See documenten/inhoud/contentmodel.md.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import { releaseTime } from '../app/utils/release-order.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const errors = []
const fout = (file, text) => errors.push(`${file}: ${text}`)

const filesIn = (map, ext) =>
  readdirSync(join(root, 'content', map))
    .filter((f) => f.endsWith(ext))
    .map((f) => join('content', map, f))

function kopblok(path) {
  const text = readFileSync(join(root, path), 'utf-8')
  const m = text.match(/^---\n([\s\S]*?)\n---\n/)
  if (!m) {
    fout(path, 'geen kopblok tussen --- regels')
    return { data: {}, body: text }
  }
  try {
    return { data: parse(m[1]) ?? {}, body: text.slice(m[0].length) }
  } catch (e) {
    fout(path, `kopblok is geen geldige YAML (${e.message.split('\n')[0]})`)
    return { data: {}, body: '' }
  }
}

const text = (path, d, veld, { min, max, required = true } = {}) => {
  const v = d[veld]
  if (v === undefined || v === null) return required && fout(path, `${veld} ontbreekt`)
  if (typeof v !== 'string')
    return fout(path, `${veld} is geen tekst (staat er een dubbele punt zonder aanhalingstekens?)`)
  if (min && v.length < min) fout(path, `${veld} is ${v.length} tekens, minimaal ${min}`)
  if (max && v.length > max) fout(path, `${veld} is ${v.length} tekens, maximaal ${max}`)
}

const source = (path, src, veld) => {
  const bare = String(src ?? '').replace(/\.[^./]+$/, '')
  const found = ['webp', 'jpg', 'jpeg', 'png'].some((e) =>
    existsSync(join(root, 'app', 'bronafbeeldingen', `${bare}.${e}`)),
  )
  if (!found) fout(path, `${veld}: bronafbeelding ${src} staat niet in app/bronafbeeldingen`)
}

// Pages
for (const path of filesIn('pages', '.md')) {
  const { data: d } = kopblok(path)
  text(path, d, 'title')
  text(path, d, 'description', { min: 70, max: 160 })
  text(path, d, 'seoTitle', { max: 60, required: false })
  if (!['sage', 'light-gold', 'blush'].includes(d.color))
    fout(path, 'color moet sage, light-gold of blush zijn')
  text(path, d, 'accent')
  text(path, d, 'heading', { required: false })
  text(path, d, 'bannerTitle', { required: false })
  // Over de muziek: the texts of the EP part and the singles part
  if (basename(path, '.md') === 'over-de-muziek') {
    for (const veld of ['epAccent', 'epLine', 'singlesAccent', 'singlesHeading', 'singlesLine'])
      text(path, d, veld)
    if (!d.epButton?.text || !d.epButton?.link) fout(path, 'epButton heeft text en link nodig')
  }
}

// The tracks of the EP are in content/releases; a track with release: ep must be there, otherwise
// it disappears from Over de muziek
const epTracks = new Set()
for (const path of filesIn('releases', '.yml')) {
  try {
    for (const slug of parse(readFileSync(join(root, path), 'utf-8'))?.tracks ?? [])
      epTracks.add(slug)
  } catch {
    // an error in the file itself is reported by the check of the releases below
  }
}

// Tracks
const tracks = []
const releaseOf = {}
const releasedOf = {}
const used = new Set()
for (const path of filesIn('tracks', '.md')) {
  const { data: d, body } = kopblok(path)
  const slug = basename(path, '.md')
  tracks.push(slug)
  releaseOf[slug] = d.release
  if (d.release === 'ep' && !epTracks.has(slug))
    fout(path, 'release is ep, maar het nummer staat niet in content/releases')
  text(path, d, 'title')
  text(path, d, 'description', { min: 70, max: 160 })
  if (!['ep', 'single'].includes(d.release)) fout(path, 'release moet ep of single zijn')
  if (!Number.isInteger(d.order) || d.order < 1)
    fout(path, 'order moet een heel getal vanaf 1 zijn')
  // The day the track came out on Spotify: the home page and the footer list the tracks by it (app/utils/release-order.ts)
  releasedOf[slug] = d.released
  if (d.released !== undefined && Number.isNaN(releaseTime(d.released)))
    fout(path, 'released must be a date as YYYY-MM-DD, for example 2026-03-18')
  else if (d.released !== undefined && releaseTime(d.released) > Date.now() + 86400000)
    fout(path, 'released is in the future')
  const key = `${d.release}-${d.order}`
  if (used.has(key)) fout(path, `order ${d.order} is al in gebruik bij ${d.release}`)
  used.add(key)
  if (!/^\d{1,2}:\d{2}$/.test(String(d.duration ?? '')))
    fout(path, 'duration moet m:ss zijn, bijvoorbeeld "3:47" (tussen aanhalingstekens)')
  text(path, d, 'cardLine', { min: 10, max: 90 })
  if (d.sheetMusic !== undefined && d.sheetMusic !== true)
    fout(path, 'sheetMusic moet true zijn, of het veld moet ontbreken')
  if (d.appleMusic !== undefined && !String(d.appleMusic).startsWith('https://music.apple.com/'))
    fout(path, 'appleMusic moet een volledige link zijn die met https://music.apple.com/ begint')
  if (!d.cover?.src || !d.cover?.alt) fout(path, 'cover heeft src en alt nodig')
  else source(path, d.cover.src, 'cover')
  if (!d.videoStill) fout(path, 'videoStill ontbreekt')
  else source(path, d.videoStill, 'videoStill')
  if (!/^[\w-]{11}$/.test(String(d.youtube ?? '')))
    fout(path, 'youtube moet de video-ID van 11 tekens zijn')
  if (!/^[A-Za-z0-9]{22}$/.test(String(d.spotify ?? '')))
    fout(path, 'spotify moet de track-ID van 22 tekens zijn')
  if (d.original && (!d.original.title || !d.original.artist))
    fout(path, 'original heeft title en artist nodig')
  if (typeof d.lyrics !== 'string' || d.lyrics.trim().length < 20)
    fout(path, 'lyrics ontbreekt of is erg kort')
  if (typeof d.story !== 'string' || d.story.trim().length < 20)
    fout(path, 'story ontbreekt of is erg kort')
  if (typeof d.special !== 'string' || d.special.trim().length < 20)
    fout(path, 'special (wat dit nummer zo bijzonder maakt) ontbreekt')
  if (body.trim())
    fout(path, 'de tekst staat in de velden van het kopblok, de body hoort leeg te zijn')
}

// Home page
const homePath = 'content/home.yml'
let home = {}
try {
  home = parse(readFileSync(join(root, homePath), 'utf-8')) ?? {}
} catch (e) {
  fout(homePath, `geen geldige YAML (${e.message.split('\n')[0]})`)
}
text(homePath, home, 'seoTitle', { max: 60 })
text(homePath, home, 'description', { min: 70, max: 160 })
text(homePath, home, 'shareImageLine', { max: 60 })
if (!Array.isArray(home.heroLines) || !home.heroLines.length) fout(homePath, 'heroLines ontbreekt')
// A track in one of the two lists is placed by its day of release: without a valid `released` it cannot be placed
for (const [list, name] of [
  [home.footerList, 'footerList'],
  [home.videoList, 'videoList'],
]) {
  for (const slug of list ?? []) {
    if (!tracks.includes(slug)) fout(homePath, `${name}: nummer ${slug} bestaat niet`)
    else if (Number.isNaN(releaseTime(releasedOf[slug])))
      fout(`content/tracks/${slug}.md`, `released is missing (needed for the order in ${name})`)
  }
}
if (!tracks.includes(home.featured))
  fout(homePath, `featured: nummer ${home.featured} bestaat niet`)
else if (!(home.videoList ?? []).includes(home.featured))
  fout(homePath, `featured: nummer ${home.featured} staat niet in de videolijst`)
for (const veld of [
  'featuredLine',
  'listenSpotify',
  'listenAppleMusic',
  'listenYoutube',
  'storyButton',
  'playButton',
  'durationWord',
  'epAccent',
  'epLine',
  'epPrice',
  'epCoverAlt',
  'contactHeading',
  'contactLine',
])
  text(homePath, home, veld)
if (typeof home.epPrice === 'string' && !home.epPrice.includes('{prijs}'))
  fout(homePath, 'epPrice moet {prijs} bevatten (daar komt het bedrag uit de uitgave)')
for (const veld of ['epButton', 'contactButton'])
  if (!home[veld]?.text || !home[veld]?.link) fout(homePath, `${veld} heeft tekst en link nodig`)

// Allowed list for the share images: every track named must exist
const partPath = 'scripts/share-images-allowed.json'
try {
  const part = JSON.parse(readFileSync(join(root, partPath), 'utf-8'))
  if (!Array.isArray(part.tracks)) fout(partPath, 'tracks moet een lijst zijn')
  for (const slug of part.tracks ?? [])
    if (!tracks.includes(slug)) fout(partPath, `tracks: nummer ${slug} bestaat niet`)
  if (typeof part.ep !== 'boolean') fout(partPath, 'ep moet true of false zijn')
} catch (e) {
  fout(partPath, `ontbreekt of is geen geldige JSON (${e.message.split('\n')[0]})`)
}

// Releases
for (const path of filesIn('releases', '.yml')) {
  let d = {}
  try {
    d = parse(readFileSync(join(root, path), 'utf-8')) ?? {}
  } catch (e) {
    fout(path, `geen geldige YAML (${e.message.split('\n')[0]})`)
  }
  source(path, d.cover, 'cover')
  for (const slug of d.tracks ?? []) {
    if (!tracks.includes(slug)) fout(path, `nummer ${slug} bestaat niet`)
    else if (releaseOf[slug] !== 'ep')
      fout(
        path,
        `nummer ${slug} staat bij de EP, maar heeft in zijn eigen bestand release: ${releaseOf[slug]}`,
      )
  }
  if (typeof d.cdPrice !== 'number' || typeof d.shippingCosts !== 'number')
    fout(path, 'cdPrice en shippingCosts moeten getallen zijn')
}

// No long dash (em dash) in the text of the site: not the character itself, not &mdash;,
// &#8212; or &#x2014; and not as the escape sequence u+2014. Use a comma, full stop, colon or parentheses, and
// ' | ' between parts of a title. The short dash (en dash) and the hyphen are allowed.
const EM_DASH = /\u2014|&mdash;|&#8212;|&#x2014;|\\u2014/i
const TEXT_FILE =
  /\.(md|vue|ts|mjs|js|json|ya?ml|svg|txt|html|css|xml)$|(^|\/)_(headers|redirects)$/
function searchEmDash(map) {
  for (const naam of readdirSync(join(root, map))) {
    const path = `${map}/${naam}`
    if (statSync(join(root, path)).isDirectory()) searchEmDash(path)
    else if (TEXT_FILE.test(path)) {
      readFileSync(join(root, path), 'utf-8')
        .split('\n')
        .forEach((line, i) => {
          if (EM_DASH.test(line))
            fout(
              `${path}:${i + 1}`,
              'lang gedachtestreepje (em dash), gebruik een komma, punt, dubbele punt of haakjes',
            )
        })
    }
  }
}
for (const map of ['app', 'content', 'public']) if (existsSync(join(root, map))) searchEmDash(map)

// Open points in the content: a text that still contains 'TE BEVESTIGEN' is not yet approved and must not go
// live. A merge into main rolls out automatically, so let the build fail here (case-insensitive,
// all files in content/).
const OPEN_POINT = /te bevestigen/i
function searchOpenPoints(map) {
  for (const naam of readdirSync(join(root, map))) {
    const path = `${map}/${naam}`
    if (statSync(join(root, path)).isDirectory()) searchOpenPoints(path)
    else if (TEXT_FILE.test(path)) {
      readFileSync(join(root, path), 'utf-8')
        .split('\n')
        .forEach((line, i) => {
          if (OPEN_POINT.test(line))
            fout(
              `${path}:${i + 1}`,
              "bevat 'TE BEVESTIGEN': los de open punten op of haal de tekst weg voordat dit live gaat",
            )
        })
    }
  }
}
searchOpenPoints('content')

// The shape of content/: only home.yml and the folders pages, tracks and releases with files of the right kind directly in them. The
// build and the checks above read a folder one level deep, so a file in a subfolder, a folder with an old name or any other file
// would be missed: it is an error.
{
  const SHAPE = { pages: '.md', tracks: '.md', releases: '.yml' }
  for (const entry of readdirSync(join(root, 'content'), { withFileTypes: true })) {
    const path = `content/${entry.name}`
    if (entry.isFile()) {
      if (entry.name !== 'home.yml')
        fout(
          path,
          'hoort hier niet: in content/ staat alleen home.yml en de mappen pages, tracks en releases',
        )
    } else if (!(entry.name in SHAPE)) {
      fout(
        path,
        'hoort hier niet: in content/ staan alleen de mappen pages, tracks en releases (een oude mapnaam?)',
      )
    } else {
      for (const inner of readdirSync(join(root, path), { withFileTypes: true }))
        if (!inner.isFile() || !inner.name.endsWith(SHAPE[entry.name]))
          fout(
            `${path}/${inner.name}`,
            `hoort hier niet: in ${path} staan alleen bestanden van het type ${SHAPE[entry.name]}, geen mappen`,
          )
    }
  }
}

if (errors.length) {
  console.error(`Content: ${errors.length} fout(en)\n` + errors.map((f) => `  - ${f}`).join('\n'))
  process.exit(1)
}
console.log(`Content: alles in orde (${tracks.length} nummers).`)
