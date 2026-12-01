// Controleert alle bestanden in content/ op ontbrekende of verkeerde velden.
// Nuxt Content doet dat zelf niet streng: een fout in het kopblok geeft anders stilletjes een kapotte pagina.
// Draait bij elke bouw (pnpm generate). Zie documenten/inhoud/contentmodel.md.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'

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

// Pagina's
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
  // Over de muziek: de teksten van het EP-deel en het singles-deel
  if (basename(path, '.md') === 'over-de-muziek') {
    for (const veld of ['epAccent', 'epLine', 'singlesAccent', 'singlesHeading', 'singlesLine'])
      text(path, d, veld)
    if (!d.epButton?.text || !d.epButton?.link) fout(path, 'epButton heeft text en link nodig')
  }
}

// De nummers van de EP staan in content/uitgaven; een nummer met uitgave: ep moet daar staan, anders
// verdwijnt het van Over de muziek
const epTracks = new Set()
for (const path of filesIn('releases', '.yml')) {
  try {
    for (const slug of parse(readFileSync(join(root, path), 'utf-8'))?.tracks ?? [])
      epTracks.add(slug)
  } catch {
    // een fout in het bestand zelf meldt de controle van de uitgaven hieronder
  }
}

// Nummers
const tracks = []
const releaseOf = {}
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

// Homepage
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
for (const slug of home.footerList ?? [])
  if (!tracks.includes(slug)) fout(homePath, `footerList: nummer ${slug} bestaat niet`)
for (const slug of home.videoList ?? [])
  if (!tracks.includes(slug)) fout(homePath, `videoList: nummer ${slug} bestaat niet`)
if (!tracks.includes(home.featured))
  fout(homePath, `featured: nummer ${home.featured} bestaat niet`)
else if (!(home.videoList ?? []).includes(home.featured))
  fout(homePath, `featured: nummer ${home.featured} staat niet in de videolijst`)
for (const veld of [
  'featuredLine',
  'playerNote',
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

// Toegestane lijst voor de deelafbeeldingen: elk genoemd nummer moet bestaan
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

// Uitgaven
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

// Geen lang gedachtestreepje (em dash) in de tekst van de site: niet het teken zelf, niet &mdash;,
// &#8212; of &#x2014; en niet als \u2014. Gebruik een komma, punt, dubbele punt of haakjes, en
// ' | ' tussen delen van een titel. Het korte streepje (en dash) en het koppelteken mogen wel.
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

// Open punten in de content: een tekst die nog 'TE BEVESTIGEN' bevat is nog niet goedgekeurd en mag niet
// live. Een samenvoeging in main rolt automatisch uit, dus laat de bouw hier falen (hoofdletterongevoelig,
// alle bestanden in content/).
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
