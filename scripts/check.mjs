// Checks all files in content/ for missing or wrong fields.
// Nuxt Content does not do that strictly itself: an error in the header block otherwise silently gives a broken page.
// Runs on every build (pnpm generate). See documenten/inhoud/contentmodel.md.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import { APPLE_MUSIC_LINK } from '../app/utils/apple-music.ts'
import { authorLineProblem } from '../app/utils/author-line.ts'
import { cardLineProblem, coArtistProblem } from '../app/utils/artists.ts'
import { lyricsProblem } from '../app/utils/lyrics.ts'
import { releaseTime } from '../app/utils/release-order.ts'
import { VIDEO_PUBLISHED } from '../app/utils/track-video.ts'
import { euroProblems } from './euro-check.mjs'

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
    fout(path, 'no header block between --- lines')
    return { data: {}, body: text }
  }
  try {
    return { data: parse(m[1]) ?? {}, body: text.slice(m[0].length) }
  } catch (e) {
    fout(path, `header block is not valid YAML (${e.message.split('\n')[0]})`)
    return { data: {}, body: '' }
  }
}

const text = (path, d, veld, { min, max, required = true } = {}) => {
  const v = d[veld]
  if (v === undefined || v === null) return required && fout(path, `${veld} is missing`)
  if (typeof v !== 'string')
    return fout(path, `${veld} is not text (is there a colon without quotes?)`)
  if (min && v.length < min) fout(path, `${veld} is ${v.length} tekens, minimaal ${min}`)
  if (max && v.length > max) fout(path, `${veld} is ${v.length} tekens, maximaal ${max}`)
}

const source = (path, src, veld) => {
  const bare = String(src ?? '').replace(/\.[^./]+$/, '')
  const found = ['webp', 'jpg', 'jpeg', 'png'].some((e) =>
    existsSync(join(root, 'app', 'bronafbeeldingen', `${bare}.${e}`)),
  )
  if (!found) fout(path, `${veld}: source image ${src} is not in app/bronafbeeldingen`)
}

// Pages
for (const path of filesIn('pages', '.md')) {
  const { data: d } = kopblok(path)
  text(path, d, 'title')
  text(path, d, 'description', { min: 70, max: 160 })
  text(path, d, 'seoTitle', { max: 60, required: false })
  if (!['sage', 'light-gold', 'blush'].includes(d.color))
    fout(path, 'color must be sage, light-gold or blush')
  text(path, d, 'accent')
  text(path, d, 'heading', { required: false })
  text(path, d, 'bannerTitle', { required: false })
  // Over de muziek: the texts of the EP part and the singles part
  if (basename(path, '.md') === 'over-de-muziek') {
    for (const veld of ['epAccent', 'epLine', 'singlesAccent', 'singlesHeading', 'singlesLine'])
      text(path, d, veld)
    if (!d.epButton?.text || !d.epButton?.link) fout(path, 'epButton needs text and link')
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
    fout(path, 'release is ep, but the track is not in content/releases')
  text(path, d, 'title')
  text(path, d, 'description', { min: 70, max: 160 })
  if (!['ep', 'single'].includes(d.release)) fout(path, 'release must be ep or single')
  if (!Number.isInteger(d.order) || d.order < 1)
    fout(path, 'order must be a whole number from 1')
  // The day the track came out on Spotify: the home page and the footer list the tracks by it (app/utils/release-order.ts)
  releasedOf[slug] = d.released
  if (d.released !== undefined && Number.isNaN(releaseTime(d.released)))
    fout(path, 'released must be a date as YYYY-MM-DD, for example 2026-03-18')
  else if (d.released !== undefined && releaseTime(d.released) > Date.now() + 86400000)
    fout(path, 'released is in the future')
  const key = `${d.release}-${d.order}`
  if (used.has(key)) fout(path, `order ${d.order} is already in use at ${d.release}`)
  used.add(key)
  if (!/^\d{1,2}:\d{2}$/.test(String(d.duration ?? '')))
    fout(path, 'duration must be m:ss, for example "3:47" (between quotes)')
  text(path, d, 'cardLine', { min: 10, max: 90 })
  if (d.sheetMusic !== undefined && d.sheetMusic !== true)
    fout(path, 'sheetMusic must be true, or the field must be missing')
  if (!APPLE_MUSIC_LINK.test(String(d.appleMusic ?? '')))
    fout(
      path,
      'appleMusic is required and must look like https://music.apple.com/nl/album/<name>/<album id>?i=<track id>',
    )
  if (d.coArtist !== undefined) {
    const problem = coArtistProblem(d.coArtist)
    if (problem) fout(path, problem)
  }
  {
    const problem = cardLineProblem(d.cardLine, d.coArtist)
    if (problem) fout(path, problem)
  }
  if (!d.cover?.src || !d.cover?.alt) fout(path, 'cover needs src and alt')
  else source(path, d.cover.src, 'cover')
  if (!d.videoStill) fout(path, 'videoStill is missing')
  else source(path, d.videoStill, 'videoStill')
  if (!/^[\w-]{11}$/.test(String(d.youtube ?? '')))
    fout(path, 'youtube must be the video ID of 11 characters')
  // The moment the video came out on YouTube: the data for search engines (VideoObject.uploadDate). Between quotes, otherwise
  // the YAML reader of Nuxt Content may turn it into a date without the time zone
  if (!VIDEO_PUBLISHED.test(String(d.videoPublished ?? '')))
    fout(
      path,
      'videoPublished is required: the moment the video came out on YouTube, as "2025-06-18T00:00:50+02:00" (between quotes, with the time zone)',
    )
  else if (!/^videoPublished: (["'])[^"'\n]+\1\s*$/m.test(readFileSync(join(root, path), 'utf-8')))
    fout(path, 'videoPublished must be between quotes, for example "2025-06-18T00:00:50+02:00"')
  else if (Number.isNaN(Date.parse(d.videoPublished)))
    fout(path, 'videoPublished is not a real date and time')
  else if (Date.parse(d.videoPublished) > Date.now()) fout(path, 'videoPublished is in the future')
  if (!/^[A-Za-z0-9]{22}$/.test(String(d.spotify ?? '')))
    fout(path, 'spotify must be the track ID of 22 characters')
  if (d.original && (!d.original.title || !d.original.artist))
    fout(path, 'original needs title and artist')
  if (typeof d.lyrics !== 'string' || d.lyrics.trim().length < 20)
    fout(path, 'lyrics is missing or very short')
  else {
    const problem = authorLineProblem(d.lyrics) ?? lyricsProblem(d.lyrics)
    if (problem) fout(path, problem)
  }
  if (typeof d.story !== 'string' || d.story.trim().length < 20)
    fout(path, 'story is missing or very short')
  if (typeof d.special !== 'string' || d.special.trim().length < 20)
    fout(path, 'special (what makes this track so special) is missing')
  if (body.trim())
    fout(path, 'the text is in the fields of the header block, the body must be empty')
}

// The euro sign and the amount stay on one line: a non-breaking space (U+00A0) after '€' in every file of the content (scripts/euro-check.mjs)
for (const map of ['pages', 'releases', 'tracks']) {
  for (const path of readdirSync(join(root, 'content', map)).map((f) => join('content', map, f))) {
    for (const problem of euroProblems(readFileSync(join(root, path), 'utf-8'))) fout(path, problem)
  }
}
for (const path of ['content/home.yml']) {
  for (const problem of euroProblems(readFileSync(join(root, path), 'utf-8'))) fout(path, problem)
}

// Home page
const homePath = 'content/home.yml'
let home = {}
try {
  home = parse(readFileSync(join(root, homePath), 'utf-8')) ?? {}
} catch (e) {
  fout(homePath, `not valid YAML (${e.message.split('\n')[0]})`)
}
text(homePath, home, 'seoTitle', { max: 60 })
text(homePath, home, 'description', { min: 70, max: 160 })
text(homePath, home, 'shareImageLine', { max: 60 })
if (!Array.isArray(home.heroLines) || !home.heroLines.length) fout(homePath, 'heroLines is missing')
// A track in one of the two lists is placed by its day of release: without a valid `released` it cannot be placed
for (const [list, name] of [
  [home.footerList, 'footerList'],
  [home.videoList, 'videoList'],
]) {
  for (const slug of list ?? []) {
    if (!tracks.includes(slug)) fout(homePath, `${name}: track ${slug} does not exist`)
    else if (Number.isNaN(releaseTime(releasedOf[slug])))
      fout(`content/tracks/${slug}.md`, `released is missing (needed for the order in ${name})`)
  }
}
if (!tracks.includes(home.featured))
  fout(homePath, `featured: track ${home.featured} does not exist`)
else if (!(home.videoList ?? []).includes(home.featured))
  fout(homePath, `featured: track ${home.featured} is not in the videoList`)
for (const veld of [
  'featuredImageAlt',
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
  fout(homePath, 'epPrice must contain {prijs} (the amount from the release goes there)')
for (const veld of ['epButton', 'contactButton'])
  if (!home[veld]?.text || !home[veld]?.link) fout(homePath, `${veld} needs text and link`)

// Allowed list for the share images: every track named must exist
const partPath = 'scripts/share-images-allowed.json'
try {
  const part = JSON.parse(readFileSync(join(root, partPath), 'utf-8'))
  if (!Array.isArray(part.tracks)) fout(partPath, 'tracks must be a list')
  for (const slug of part.tracks ?? [])
    if (!tracks.includes(slug)) fout(partPath, `tracks: track ${slug} does not exist`)
  if (typeof part.ep !== 'boolean') fout(partPath, 'ep must be true or false')
} catch (e) {
  fout(partPath, `is missing or not valid JSON (${e.message.split('\n')[0]})`)
}

// Releases
for (const path of filesIn('releases', '.yml')) {
  let d = {}
  try {
    d = parse(readFileSync(join(root, path), 'utf-8')) ?? {}
  } catch (e) {
    fout(path, `not valid YAML (${e.message.split('\n')[0]})`)
  }
  source(path, d.cover, 'cover')
  for (const slug of d.tracks ?? []) {
    if (!tracks.includes(slug)) fout(path, `track ${slug} does not exist`)
    else if (releaseOf[slug] !== 'ep')
      fout(
        path,
        `track ${slug} is in the EP, but in its own file it has release: ${releaseOf[slug]}`,
      )
  }
  if (typeof d.cdPrice !== 'number' || typeof d.shippingCosts !== 'number')
    fout(path, 'cdPrice and shippingCosts must be numbers')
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
              'long dash (em dash), use a comma, full stop, colon or parentheses',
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
              "contains 'TE BEVESTIGEN': solve the open points or remove the text before this goes live",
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
          'does not belong here: in content/ there is only home.yml and the folders pages, tracks and releases',
        )
    } else if (!(entry.name in SHAPE)) {
      fout(
        path,
        'does not belong here: in content/ there are only the folders pages, tracks and releases (an old folder name?)',
      )
    } else {
      for (const inner of readdirSync(join(root, path), { withFileTypes: true }))
        if (!inner.isFile() || !inner.name.endsWith(SHAPE[entry.name]))
          fout(
            `${path}/${inner.name}`,
            `does not belong here: in ${path} there are only files of the type ${SHAPE[entry.name]}, no folders`,
          )
    }
  }
}

if (errors.length) {
  console.error(`Content: ${errors.length} error(s)\n` + errors.map((f) => `  - ${f}`).join('\n'))
  process.exit(1)
}
console.log(`Content: all in order (${tracks.length} tracks).`)
