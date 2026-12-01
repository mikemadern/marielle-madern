// Controleert alle bestanden in content/ op ontbrekende of verkeerde velden.
// Nuxt Content doet dat zelf niet streng: een fout in het kopblok geeft anders stilletjes een kapotte pagina.
// Draait bij elke bouw (pnpm generate). Zie documenten/inhoud/contentmodel.md.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'

const root = fileURLToPath(new URL('..', import.meta.url))
const errors = []
const fout = (file, tekst) => errors.push(`${file}: ${tekst}`)

const filesIn = (map, ext) =>
  readdirSync(join(root, 'content', map))
    .filter((f) => f.endsWith(ext))
    .map((f) => join('content', map, f))

function kopblok(path) {
  const tekst = readFileSync(join(root, path), 'utf-8')
  const m = tekst.match(/^---\n([\s\S]*?)\n---\n/)
  if (!m) {
    fout(path, 'geen kopblok tussen --- regels')
    return { data: {}, body: tekst }
  }
  try {
    return { data: parse(m[1]) ?? {}, body: tekst.slice(m[0].length) }
  } catch (e) {
    fout(path, `kopblok is geen geldige YAML (${e.message.split('\n')[0]})`)
    return { data: {}, body: '' }
  }
}

const tekst = (path, d, veld, { min, max, required = true } = {}) => {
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
for (const path of filesIn('paginas', '.md')) {
  const { data: d } = kopblok(path)
  tekst(path, d, 'title')
  tekst(path, d, 'description', { min: 70, max: 160 })
  tekst(path, d, 'seoTitel', { max: 60, required: false })
  if (!['sage', 'lichtgoud', 'blush'].includes(d.kleur))
    fout(path, 'kleur moet sage, lichtgoud of blush zijn')
  tekst(path, d, 'accent')
  tekst(path, d, 'kop', { required: false })
  tekst(path, d, 'bannerTitel', { required: false })
  // Over de muziek: de teksten van het EP-deel en het singles-deel
  if (basename(path, '.md') === 'over-de-muziek') {
    for (const veld of ['epAccent', 'epRegel', 'singlesAccent', 'singlesKop', 'singlesRegel'])
      tekst(path, d, veld)
    if (!d.epKnop?.tekst || !d.epKnop?.link) fout(path, 'epKnop heeft tekst en link nodig')
  }
}

// De nummers van de EP staan in content/uitgaven; een nummer met uitgave: ep moet daar staan, anders
// verdwijnt het van Over de muziek
const epTracks = new Set()
for (const path of filesIn('uitgaven', '.yml')) {
  try {
    for (const slug of parse(readFileSync(join(root, path), 'utf-8'))?.nummers ?? [])
      epTracks.add(slug)
  } catch {
    // een fout in het bestand zelf meldt de controle van de uitgaven hieronder
  }
}

// Nummers
const nummers = []
const releaseOf = {}
const used = new Set()
for (const path of filesIn('nummers', '.md')) {
  const { data: d, body } = kopblok(path)
  const slug = basename(path, '.md')
  nummers.push(slug)
  releaseOf[slug] = d.uitgave
  if (d.uitgave === 'ep' && !epTracks.has(slug))
    fout(path, 'uitgave is ep, maar het nummer staat niet in content/uitgaven')
  tekst(path, d, 'title')
  tekst(path, d, 'description', { min: 70, max: 160 })
  if (!['ep', 'single'].includes(d.uitgave)) fout(path, 'uitgave moet ep of single zijn')
  if (!Number.isInteger(d.volgorde) || d.volgorde < 1)
    fout(path, 'volgorde moet een heel getal vanaf 1 zijn')
  const key = `${d.uitgave}-${d.volgorde}`
  if (used.has(key)) fout(path, `volgorde ${d.volgorde} is al in gebruik bij ${d.uitgave}`)
  used.add(key)
  if (!/^\d{1,2}:\d{2}$/.test(String(d.duur ?? '')))
    fout(path, 'duur moet m:ss zijn, bijvoorbeeld "3:47" (tussen aanhalingstekens)')
  tekst(path, d, 'kaartregel', { min: 10, max: 90 })
  if (d.bladmuziek !== undefined && d.bladmuziek !== true)
    fout(path, 'bladmuziek moet true zijn, of het veld moet ontbreken')
  if (d.appleMusic !== undefined && !String(d.appleMusic).startsWith('https://music.apple.com/'))
    fout(path, 'appleMusic moet een volledige link zijn die met https://music.apple.com/ begint')
  if (!d.cover?.src || !d.cover?.alt) fout(path, 'cover heeft src en alt nodig')
  else source(path, d.cover.src, 'cover')
  if (!d.videoBeeld) fout(path, 'videoBeeld ontbreekt')
  else source(path, d.videoBeeld, 'videoBeeld')
  if (!/^[\w-]{11}$/.test(String(d.youtube ?? '')))
    fout(path, 'youtube moet de video-ID van 11 tekens zijn')
  if (!/^[A-Za-z0-9]{22}$/.test(String(d.spotify ?? '')))
    fout(path, 'spotify moet de track-ID van 22 tekens zijn')
  if (d.origineel && (!d.origineel.titel || !d.origineel.artiest))
    fout(path, 'origineel heeft titel en artiest nodig')
  if (typeof d.liedtekst !== 'string' || d.liedtekst.trim().length < 20)
    fout(path, 'liedtekst ontbreekt of is erg kort')
  if (typeof d.verhaal !== 'string' || d.verhaal.trim().length < 20)
    fout(path, 'verhaal ontbreekt of is erg kort')
  if (typeof d.bijzonder !== 'string' || d.bijzonder.trim().length < 20)
    fout(path, 'bijzonder (wat dit nummer zo bijzonder maakt) ontbreekt')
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
tekst(homePath, home, 'seoTitel', { max: 60 })
tekst(homePath, home, 'description', { min: 70, max: 160 })
tekst(homePath, home, 'deelafbeeldingRegel', { max: 60 })
if (!Array.isArray(home.heroRegels) || !home.heroRegels.length)
  fout(homePath, 'heroRegels ontbreekt')
for (const slug of home.voetlijst ?? [])
  if (!nummers.includes(slug)) fout(homePath, `voetlijst: nummer ${slug} bestaat niet`)
for (const slug of home.videolijst ?? [])
  if (!nummers.includes(slug)) fout(homePath, `videolijst: nummer ${slug} bestaat niet`)
if (!nummers.includes(home.uitgelicht))
  fout(homePath, `uitgelicht: nummer ${home.uitgelicht} bestaat niet`)
else if (!(home.videolijst ?? []).includes(home.uitgelicht))
  fout(homePath, `uitgelicht: nummer ${home.uitgelicht} staat niet in de videolijst`)
for (const veld of [
  'uitgelichtRegel',
  'spelerNoot',
  'luisterSpotify',
  'luisterAppleMusic',
  'luisterYoutube',
  'verhaalKnop',
  'afspeelKnop',
  'duurWoord',
  'epAccent',
  'epRegel',
  'epPrijs',
  'epCoverAlt',
  'contactKop',
  'contactRegel',
])
  tekst(homePath, home, veld)
if (typeof home.epPrijs === 'string' && !home.epPrijs.includes('{prijs}'))
  fout(homePath, 'epPrijs moet {prijs} bevatten (daar komt het bedrag uit de uitgave)')
for (const veld of ['epKnop', 'contactKnop'])
  if (!home[veld]?.tekst || !home[veld]?.link) fout(homePath, `${veld} heeft tekst en link nodig`)

// Toegestane lijst voor de deelafbeeldingen: elk genoemd nummer moet bestaan
const partPath = 'scripts/share-images-allowed.json'
try {
  const part = JSON.parse(readFileSync(join(root, partPath), 'utf-8'))
  if (!Array.isArray(part.nummers)) fout(partPath, 'nummers moet een lijst zijn')
  for (const slug of part.nummers ?? [])
    if (!nummers.includes(slug)) fout(partPath, `nummers: nummer ${slug} bestaat niet`)
  if (typeof part.ep !== 'boolean') fout(partPath, 'ep moet true of false zijn')
} catch (e) {
  fout(partPath, `ontbreekt of is geen geldige JSON (${e.message.split('\n')[0]})`)
}

// Uitgaven
for (const path of filesIn('uitgaven', '.yml')) {
  let d = {}
  try {
    d = parse(readFileSync(join(root, path), 'utf-8')) ?? {}
  } catch (e) {
    fout(path, `geen geldige YAML (${e.message.split('\n')[0]})`)
  }
  source(path, d.cover, 'cover')
  for (const slug of d.nummers ?? []) {
    if (!nummers.includes(slug)) fout(path, `nummer ${slug} bestaat niet`)
    else if (releaseOf[slug] !== 'ep')
      fout(
        path,
        `nummer ${slug} staat bij de EP, maar heeft in zijn eigen bestand uitgave: ${releaseOf[slug]}`,
      )
  }
  if (typeof d.cdPrijs !== 'number' || typeof d.verzendkosten !== 'number')
    fout(path, 'cdPrijs en verzendkosten moeten getallen zijn')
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

if (errors.length) {
  console.error(`Content: ${errors.length} fout(en)\n` + errors.map((f) => `  - ${f}`).join('\n'))
  process.exit(1)
}
console.log(`Content: alles in orde (${nummers.length} nummers).`)
