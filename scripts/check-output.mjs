// Checks the built HTML in .output/public (runs at the end of pnpm generate).
// First the data in content/ (scripts/check.mjs), now what is really in the pages.
// An error stops the build, so also the build of Cloudflare Workers Builds.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { euroProblems, visibleText } from './euro-check.mjs'
import { headerProblems, NOINDEX_PAGES } from './headers-check.mjs'
import { parse } from 'yaml'
import { listByRelease } from '../app/utils/release-order.ts'
import { videoThumbnail } from '../app/utils/track-video.ts'
import { externalLinkProblems } from './external-links-check.mjs'
import { jsonLdProblems, privacyProblems, telLinkProblems, visibleProblems } from './contact-details-check.mjs'

const SITE = 'https://mariellemadern.nl'
const root = fileURLToPath(new URL('..', import.meta.url))
const output = join(root, '.output', 'public')
const errors = []

// What the build must match: the channels, the EP and the order on Over de muziek come from the source
const countChannels = [
  ...readFileSync(join(root, 'app', 'data', 'channels.ts'), 'utf-8').matchAll(/link:/g),
].length
const kopblok = (path) =>
  parse(readFileSync(join(root, path), 'utf-8').match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '') ?? {}
const home = parse(readFileSync(join(root, 'content', 'home.yml'), 'utf-8')) ?? {}
// The details block on /contact/ (one source for the block, the JSON-LD and the privacy statement)
const contactDetails = kopblok('content/pages/contact.md').details
// The tracks as the page sees them (path, order, released), for the order checks
const trackFiles = () =>
  readdirSync(join(root, 'content', 'tracks'))
    .filter((f) => f.endsWith('.md'))
    .map((f) => {
      const d = kopblok(`content/tracks/${f}`)
      return { path: `/over-de-muziek/${f.replace(/\.md$/, '')}`, order: d.order, released: d.released }
    })
const ep = parse(readFileSync(join(root, 'content', 'releases', 'u-ziet-mij.yml'), 'utf-8'))
// Over de muziek shows the tracks of the EP and all singles
const countSingles = readdirSync(join(root, 'content', 'tracks'))
  .filter((f) => f.endsWith('.md'))
  .filter((f) => kopblok(`content/tracks/${f}`).release === 'single').length
const expectedCountTracks = ep.tracks.length + countSingles
// Personal data does not belong in the schema.org data (decision of the owner, 2026-11-16)
const FORBIDDEN = [
  'birthDate',
  'deathDate',
  'spouse',
  'children',
  'parent',
  'sibling',
  'relatedTo',
  'telephone',
  'homeLocation',
  'gender',
  'email',
]

function* pages(map) {
  for (const item of readdirSync(map, { withFileTypes: true })) {
    const path = join(map, item.name)
    if (item.isDirectory()) {
      if (!item.name.startsWith('_') && !item.name.startsWith('__')) yield* pages(path)
    } else if (item.name === 'index.html') yield path
  }
}

// All <meta> tags of a page as a list of { property or name, content }
function metaTags(html) {
  return [...html.matchAll(/<meta\s+([^>]*?)\/?>/g)].map(([, attrs]) => {
    const o = {}
    for (const [, k, v] of attrs.matchAll(/([\w:-]+)="([^"]*)"/g)) o[k] = v
    return o
  })
}

const meta = (tags, key) =>
  tags.find((t) => t.property === key || t.name === key)?.content

// The allowed list and the manifest of the share images (scripts/og, public/afbeeldingen/og)
const allowed = JSON.parse(
  readFileSync(join(root, 'scripts', 'share-images-allowed.json'), 'utf-8'),
)
const manifest = JSON.parse(
  readFileSync(join(output, 'afbeeldingen', 'og', 'manifest.json'), 'utf-8'),
)
// What Cloudflare could put in the HTML if its settings for the domain are on (checkGoLivePage)
const CLOUDFLARE_INTERVENTION = [
  'cdn-cgi/l/email-protection',
  '[email protected]',
  'email-decode',
  'beacon.min.js',
  'cloudflareinsights',
]
const pageHtml = {}
const list = [...pages(output)]
if (list.length < 15)
  errors.push(`Only ${list.length} pages were built, expected at least 15`)

for (const path of list) {
  const route = '/' + relative(output, path).replace(/index\.html$/, '')
  const fout = (text) => errors.push(`${route}: ${text}`)
  const html = readFileSync(path, 'utf-8')
  const tags = metaTags(html)

  // Canonical: absolute, on the real domain, with a slash at the end
  const canonical = html.match(/<link rel="canonical" href="([^"]*)"/)?.[1]
  if (canonical !== `${SITE}${route}`) fout(`canonical is ${canonical}, expected ${SITE}${route}`)
  if (meta(tags, 'og:url') !== `${SITE}${route}`) fout(`og:url is ${meta(tags, 'og:url')}`)

  // Share image: JPEG of 1200 x 630 on the real domain, with alt, and the same for Twitter
  const ogImage = meta(tags, 'og:image')
  if (!ogImage?.startsWith(`${SITE}/afbeeldingen/og/`) || !ogImage.endsWith('.jpg')) {
    fout(`og:image is ${ogImage}, expected ${SITE}/afbeeldingen/og/<name>.jpg`)
  } else {
    const filePath = join(output, ogImage.slice(SITE.length))
    if (!existsSync(filePath)) fout(`og:image does not exist in the build: ${ogImage}`)
    else if (statSync(filePath).size > 150_000) fout(`${ogImage} is groter dan 150 KB`)
  }
  // The image is in the manifest, and the alt contains the text that is on the image
  const naam = ogImage?.match(/\/afbeeldingen\/og\/([^/]+)\.jpg$/)?.[1]
  if (naam) {
    const line = manifest[naam]
    if (!line) fout(`${naam}.jpg is not in the manifest (pnpm og)`)
    else if (!meta(tags, 'og:image:alt')?.toLowerCase().includes(line.title.toLowerCase()))
      fout(`og:image:alt does not contain the text on the image: "${line.title}"`)
  }
  if (meta(tags, 'twitter:image') !== ogImage) fout('twitter:image is not equal to og:image')
  if (!meta(tags, 'og:image:alt')?.trim()) fout('og:image:alt is missing')
  if (!meta(tags, 'twitter:image:alt')?.trim()) fout('twitter:image:alt is missing')
  if (meta(tags, 'og:image:width') !== '1200' || meta(tags, 'og:image:height') !== '630')
    fout('og:image:width/height must be 1200 and 630')
  if (meta(tags, 'twitter:card') !== 'summary_large_image')
    fout(`twitter:card is ${meta(tags, 'twitter:card')}, expected summary_large_image`)
  if (meta(tags, 'og:locale') !== 'nl_NL')
    fout(`og:locale is ${meta(tags, 'og:locale')}, expected nl_NL`)

  // Headings and links, and keep the page for the check of previous and next track
  checkHeadingsAndLinks(route, html, fout)
  pageHtml[route] = html

  // The home page has its own image (home.jpg: logo and the line of the home)
  if (route === '/') {
    if (!ogImage?.endsWith('/afbeeldingen/og/home.jpg'))
      fout(`the share image of the home page must be home.jpg, not ${ogImage}`)
    checkHero(html, fout)
    checkFeaturedPlayer(html, fout)
  }
  checkFont(html, fout)
  checkJsonLd(route, html, fout)
  // On the thank-you page after signing up the strip is not there on purpose (the visitor has just signed up)
  if (route === '/nieuwsbrief-aangemeld/') checkNoNewsletterStrip(html, fout)
  else checkNewsletterStrip(html, fout)
  checkFooterOrder(html, fout)
  for (const problem of externalLinkProblems(html, new URL(SITE).host)) fout(problem)
  checkPictures(html, fout)
  checkRootTags(html, fout)
  if (/^\/over-de-muziek\/[^/]+\/$/.test(route)) checkLyricsText(html, route, fout)
  if (route === '/contact/') {
    checkContactBox(html, fout)
    for (const problem of telLinkProblems(html)) fout(problem)
  }
  checkGoLivePage(route, html, tags, fout)
}

// The checks that belong to the go-live on the real domain, on every page: Cloudflare must not rewrite an e-mail address
// or add scripts (that can be 'Email Address Obfuscation' or Web Analytics), the page is indexable (no noindex,
// that only belongs on the thank-you pages), and the home page carries the verification of Search Console.
function checkGoLivePage(route, html, tags, fout) {
  for (const brand of CLOUDFLARE_INTERVENTION)
    if (html.includes(brand))
      fout(`the HTML contains '${brand}' (Cloudflare must not rewrite or add anything)`)
  const robots = meta(tags, 'robots') ?? ''
  // The thank-you pages after a form are noindex on purpose (NOINDEX_PAGES): there the meta tag is required. Every other page with noindex stays an error.
  if (NOINDEX_PAGES.includes(route)) {
    if (!/noindex/i.test(robots)) fout(`the thank-you page must have noindex in the meta tag robots (robots: ${robots})`)
  } else if (/noindex/i.test(robots))
    fout(`the page has noindex (robots: ${robots}); that belongs only on the thank-you pages`)
  if (route === '/' && !/^[\w-]{30,60}$/.test(meta(tags, 'google-site-verification') ?? ''))
    fout('the home page lacks the Google Search Console verification (google-site-verification)')
}

// The file public/_headers: 'noindex' belongs only to the thank-you pages, never to a rule that also matches the real domain
// (like '/*').
function checkHeaders(fout) {
  for (const problem of headerProblems(readFileSync(join(output, '_headers'), 'utf-8'))) fout(problem)
}

// The file public/_redirects: only paths (no host name, no query string), 301 or 308, every target exists in the build,
// no duplicate source and no target that is itself a source again (no loop).
function checkRedirects(fout) {
  const lines = readFileSync(join(output, '_redirects'), 'utf-8')
    .split('\n')
    .map((l, i) => [l.trim(), i + 1])
    .filter(([l]) => l && !l.startsWith('#'))
  const sources = new Map()
  if (lines.length > 2000) fout(`_redirects: ${lines.length} lines, the maximum is 2000`)
  for (const [l, nr] of lines) {
    const d = l.split(/\s+/)
    const w = `_redirects regel ${nr} (${l})`
    if (d.length !== 3) {
      fout(`${w}: expected 'source target code'`)
      continue
    }
    const [source, target, code] = d
    if (!['301', '308'].includes(code)) fout(`${w}: the code is ${code}, expected 301`)
    if (!source.startsWith('/') || /[?:*]/.test(source) || source.includes('//'))
      fout(`${w}: the source must be a path (no host name, query string or wildcard)`)
    if (!target.startsWith('/') || /[?:*]/.test(target))
      fout(`${w}: the target must be a path on this site`)
    if (sources.has(source)) fout(`${w}: the same source is already on line ${sources.get(source)}`)
    sources.set(source, nr)
    // A source must not be a page in the build: Cloudflare runs _redirects before the static file, so that page would be unreachable
    const asFile = join(output, source)
    const isPage = source.endsWith('/')
      ? existsSync(join(asFile, 'index.html'))
      : existsSync(asFile) && statSync(asFile).isFile()
    if (isPage) fout(`${w}: the source is a page in the build, which this line would make unreachable`)
  }
  for (const [l, nr] of lines) {
    const [, target] = l.split(/\s+/)
    if (!target) continue
    const path = join(output, target)
    const exists = target.endsWith('/')
      ? existsSync(join(path, 'index.html'))
      : existsSync(path) && statSync(path).isFile()
    if (!exists) fout(`_redirects line ${nr} (${l}): the target does not exist in the build`)
    if (sources.has(target))
      fout(`_redirects line ${nr} (${l}): the target is itself a source (a loop)`)
  }
}

// The footer of the thank-you page after signing up has no strip 'Nieuwsbrief' (no heading, no form), but the rest of the footer is there
function checkNoNewsletterStrip(html, fout) {
  const footer = html.match(/<footer[\s\S]*<\/footer>/)?.[0] ?? ''
  if (!footer) return fout('the footer is missing')
  if (footer.includes('id="footer-newsletter"') || footer.includes('action="/api/newsletter"'))
    fout('the sign-up strip for the newsletter must not be in the footer of this page')
  if (!footer.includes('id="footer-quick"')) fout('the columns of the footer are missing')
}

// The track links in the footer ('De muziek die ik maak') are in the order of release, the newest first, on every page
function checkFooterOrder(html, fout) {
  const nav = html.match(/<nav[^>]*aria-labelledby="footer-music"[^>]*>[\s\S]*?<\/nav>/)?.[0] ?? ''
  const slugs = [...nav.matchAll(/href="\/over-de-muziek\/([^/"]+)\/"/g)].map((m) => m[1])
  const expected = listByRelease(home.footerList ?? [], trackFiles()).map((t) => t.path.split('/').pop())
  if (!slugs.length) return fout('the footer has no track links')
  if (JSON.stringify(slugs) !== JSON.stringify(expected))
    fout(
      `the track links in the footer are not in the order of release (expected ${expected.join(', ')}, got ${slugs.join(', ')})`,
    )
}

// A blocker for cookie notices hides elements with 'cookie' in the id, the class or the style; on <html> or <body> that hides the whole
// page. So neither of them may have the word in the static HTML (the card sets the class consent-open and the property --consent-space).
function checkRootTags(html, fout) {
  for (const tag of ['html', 'body']) {
    const open = html.match(new RegExp(`<${tag}\\b[^>]*>`))?.[0] ?? ''
    if (/cookie/i.test(open)) fout(`<${tag}> has 'cookie' in an id, a class or a style: ${open.slice(0, 120)}`)
  }
}

// A <picture> with an AVIF source (the stills of the cards and the player): every file in the srcset exists in the build, the WebP <img>
// inside it has width and height (no layout shift) and loads lazily (the hero poster is not in a <picture>)
function checkPictures(html, fout) {
  for (const m of html.matchAll(/<picture\b[^>]*>([\s\S]*?)<\/picture>/g)) {
    const source = m[1].match(/<source[^>]*type="image\/avif"[^>]*>/)?.[0]
    // The hero poster is a <picture> with WebP sources by screen width (checkHero), not a still
    if (!source && /class="hero__/.test(m[1])) continue
    if (!source) {
      fout('a <picture> has no AVIF source')
      continue
    }
    const srcset = source.match(/srcset="([^"]*)"/)?.[1] ?? ''
    const files = srcset.split(',').map((s) => s.trim().split(/\s+/)[0]).filter(Boolean)
    if (!files.length) fout('the AVIF source has no srcset')
    for (const f of files)
      if (!existsSync(join(output, f))) fout(`the AVIF file ${f} is not in the build`)
    const img = m[1].match(/<img[^>]*>/)?.[0] ?? ''
    if (!img) fout('a <picture> has no <img>')
    else {
      if (!/\swidth="\d+"/.test(img) || !/\sheight="\d+"/.test(img))
        fout('the <img> in a <picture> has no width and height')
      if (!/\sloading="lazy"/.test(img)) fout('the <img> in a <picture> is not lazy')
      if (!/\ssrc="[^"]*\.webp"/.test(img)) fout('the <img> in a <picture> is not the WebP fallback')
    }
  }
}

// On a track page the lyrics show their refrain in <em>; a literal asterisk in the visible text (a mark that was not turned into italics) is an error,
// and the number of <em> is the number of `*line*` lines in the track file
function checkLyricsText(html, route, fout) {
  const verses = [...html.matchAll(/<p class="verses"[^>]*>([\s\S]*?)<\/p>/g)].map((m) => m[1])
  if (!verses.length) return fout('the track page has no lyrics (<p class="verses">)')
  const text = verses.join(' ').replace(/<[^>]*>/g, '')
  if (text.includes('*')) fout(`the lyrics show a literal asterisk: ${text.match(/.{0,30}\*.{0,30}/)?.[0]}`)
  // Every `*line*` in the track file is one <em> on the page (a track without italic lines has none)
  const file = kopblok(`content/tracks/${route.split('/')[2]}.md`)
  const expected = String(file.lyrics ?? '').split('\n').filter((l) => /^\*[^*]+\*$/.test(l.trim())).length
  const shown = verses.join(' ').match(/<em[ >]/g)?.length ?? 0
  if (shown !== expected) fout(`the lyrics have ${shown} italic lines (<em>), the track file has ${expected}`)
}

// The large player of the home page has no line under the title (decision of the owner, 2026-12-12): no featured__line, and the old line
// that stood there is gone from the page. The cards below keep their own line (card__line).
function checkFeaturedPlayer(html, fout) {
  if (!html.includes('class="featured__title"')) fout('the featured player is missing on the home page')
  if (html.includes('featured__line')) fout('the featured player must have no line under the title (featured__line)')
  if (html.includes('Een single, met de liedtekst en de luisterlinks.')) fout('the old line of the featured player is still on the home page')
  if (!html.includes('card__line')) fout('the cards lost their line (card__line)')
}

// The strip 'Nieuwsbrief' at the top of the footer is on every page: an h2 as the name of the form, first name and last name
// (both optional, with 'optioneel' in the label) and the e-mail address (required), the hidden trap, the line without
// JavaScript with the e-mail address, and 'optioneel' belongs to the name of the field (no placeholder).
function checkNewsletterStrip(html, fout) {
  const voet = html.match(/<footer[\s\S]*<\/footer>/)?.[0] ?? ''
  if (!/<h2 id="footer-newsletter"[^>]*>Nieuwsbrief<\/h2>/.test(voet))
    return fout('the footer lacks the heading Nieuwsbrief')
  const form = voet.match(/<form[^>]*action="\/api\/newsletter"[^>]*>[\s\S]*?<\/form>/)?.[0]
  if (!form) return fout('the footer lacks the sign-up form for the newsletter')
  if (!/aria-labelledby="footer-newsletter"/.test(form))
    fout('the sign-up form does not have the heading as its name')
  for (const [naam, auto] of [
    ['firstName', 'given-name'],
    ['lastName', 'family-name'],
    ['email', 'email'],
  ]) {
    const veld = form.match(new RegExp(`<input[^>]*name="${naam}"[^>]*>`))?.[0] ?? ''
    if (!veld) fout(`the sign-up form lacks the field ${naam}`)
    else if (!veld.includes(`autocomplete="${auto}"`))
      fout(`the field ${naam} lacks autocomplete="${auto}"`)
    else if (veld.includes('placeholder='))
      fout(`the field ${naam} has a placeholder (the label already says it)`)
    else if ((naam === 'email') !== /\srequired[\s>]/.test(veld))
      fout(`only the e-mail address is required (field ${naam})`)
  }
  if ((form.match(/\(optioneel\)/g) ?? []).length !== 2)
    fout("'(optioneel)' belongs to exactly two labels (first name and last name)")
  if (!/<noscript[^>]*>[^<]*hallo@mariellemadern\.nl/.test(form))
    fout('the line without JavaScript with the e-mail address is missing at the sign-up form')
  if (!/name="website"/.test(form)) fout('the sign-up form lacks the hidden trap')
}

function checkJsonLd(route, html, fout) {
  const blocks = [
    ...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g),
  ].map((m) => m[1])
  if (!blocks.length) return fout('no JSON-LD')
  const nodes = []
  for (const text of blocks) {
    try {
      const d = JSON.parse(text)
      nodes.push(...(d['@graph'] ?? [d]))
    } catch (e) {
      return fout(`JSON-LD is not valid JSON (${e.message})`)
    }
  }
  const typen = (n) => [].concat(n['@type'])
  const from = (t) => nodes.filter((n) => typen(n).includes(t))
  const ids = nodes.map((n) => n['@id']).filter(Boolean)
  if (new Set(ids).size !== ids.length) fout("JSON-LD has duplicate @ids")
  if (from('WebSite').length !== 1) fout('JSON-LD must have exactly one WebSite')
  if (from('WebPage').length !== 1) fout('JSON-LD must have exactly one WebPage')
  // [video-json-ld] A VideoObject only where the VideoPlayer is: on a track page and, for the featured track, on the home page.
  // Also inside other nodes (MusicRecording.video), so search the whole tree
  const videos = []
  const walk = (o) => {
    if (Array.isArray(o)) return o.forEach(walk)
    if (!o || typeof o !== 'object') return
    if ([].concat(o['@type']).includes('VideoObject')) videos.push(o)
    Object.values(o).forEach(walk)
  }
  walk(nodes)
  const withVideo = route === '/' || /^\/over-de-muziek\/[^/]+\/$/.test(route)
  if (!withVideo && videos.length)
    fout(
      'VideoObject only belongs on a track page and on the home page (where the video player is)',
    )
  if (withVideo && videos.length !== 1)
    fout(`JSON-LD must have exactly one VideoObject, it has ${videos.length}`)
  const people = from('Person')
  if (people.length !== 1 || people[0].name !== 'Mariëlle Madern')
    fout('JSON-LD must have one Person "Mariëlle Madern"')
  else if ((people[0].sameAs ?? []).length !== countChannels)
    fout(
      `Person.sameAs has ${(people[0].sameAs ?? []).length} channels, expected ${countChannels}`,
    )
  const keys = (o) =>
    o && typeof o === 'object' ? Object.entries(o).flatMap(([k, v]) => [k, ...keys(v)]) : []
  for (const k of keys(nodes))
    if (FORBIDDEN.includes(k)) fout(`JSON-LD contains ${k}, which does not belong in it`)
  // The address, the VAT number and the KvK number: on /contact/ only, and the same as the content and the visible block
  if (!contactDetails) fout('content/pages/contact.md has no details')
  else {
    for (const problem of jsonLdProblems(route, nodes, contactDetails)) fout(problem)
    if (route === '/contact/')
      for (const problem of visibleProblems(html, contactDetails, nodes)) fout(problem)
    if (route === '/privacy/')
      for (const problem of privacyProblems(html, contactDetails)) fout(problem)
  }

  const nummer = route.match(/^\/over-de-muziek\/([^/]+)\/$/)?.[1]
  if (nummer) {
    const [n] = from('MusicRecording')
    if (!n) return fout('track page has no MusicRecording')
    if (n.url !== `${SITE}${route}`) fout(`MusicRecording.url is ${n.url}`)
    if (!/^PT\d+M\d{1,2}S$/.test(n.duration ?? '')) fout(`MusicRecording.duration is ${n.duration}`)
    // byArtist: the Person of the site, and for a collaboration (coArtist in the track file) a second Person with the name only
    const artists = [].concat(n.byArtist ?? [])
    const coArtist = kopblok(`content/tracks/${nummer}.md`).coArtist
    // The name of the second artist is on the page itself (the line under the title in the listen bar), not only in the data
    if (coArtist) {
      const credit = html.match(/<span class="pill__credit"[^>]*>([^<]*)<\/span>/)?.[1]
      if (credit !== `Samen met ${coArtist}.`) fout(`the listen bar must have the line "Samen met ${coArtist}." (the name of the coArtist must be visible on the page), it has ${JSON.stringify(credit)}`)
    } else if (/<span class="pill__credit"/.test(html)) fout('the listen bar has an artist line, but the track has no coArtist')
    if (artists[0]?.['@id'] !== `${SITE}/#identity`) fout('MusicRecording.byArtist does not point to the Person')
    if (coArtist) {
      if (artists.length !== 2 || artists[1]['@type'] !== 'Person' || artists[1].name !== coArtist || Object.keys(artists[1]).length !== 2)
        fout(`MusicRecording.byArtist must have the Person and a second Person with only the name ${coArtist}`)
    } else if (artists.length !== 1) fout('MusicRecording.byArtist must be the Person only')
    if (!!n.inAlbum !== ep.tracks.includes(nummer))
      fout('MusicRecording.inAlbum does not match the EP in content/releases')
    // The links of the track: in the data for search engines (sameAs) and in the listen bar on the page
    const file = kopblok(`content/tracks/${nummer}.md`)
    for (const url of [
      `https://open.spotify.com/track/${file.spotify}`,
      `https://www.youtube.com/watch?v=${file.youtube}`,
      file.appleMusic,
    ])
      if (!(n.sameAs ?? []).includes(url)) fout(`MusicRecording.sameAs does not have ${url}`)
    if (!html.includes(`href="${file.appleMusic}"`))
      fout('the listen bar of the track page has no link to Apple Music')
    const [b] = from('BreadcrumbList')
    if (b?.itemListElement?.length !== 3) fout('track page has no breadcrumb of 3 steps')
    // [video-json-ld] The video of the track: the data Google asks for, the same as the content and the player on the page
    const v = n.video
    if (v?.['@type'] !== 'VideoObject')
      fout('MusicRecording.video is not the VideoObject of the track')
    else videoProblems(v, file, `${SITE}${route}#video`, n.duration, html, fout)
    if ('lyrics' in n || 'datePublished' in n || 'recordingOf' in n)
      fout('lyrics, datePublished and recordingOf do not belong in it (not confirmed yet)')
  }
  if (route === '/bestel-de-ep/') {
    const [a] = from('MusicAlbum')
    if (!a) fout('no MusicAlbum')
    else if (a.numTracks !== ep.tracks.length || a.track?.length !== ep.tracks.length)
      fout(
        `MusicAlbum: numTracks ${a.numTracks}, ${a.track?.length} tracks, but the EP in content/releases has ${ep.tracks.length}`,
      )
    if (from('Product').length || from('Offer').length)
      fout('Product and Offer do not belong in it (not a web shop)')
  }
  if (route === '/over-de-muziek/') {
    const [l] = from('ItemList')
    if (l?.itemListElement?.length !== expectedCountTracks)
      fout(
        `ItemList has ${l?.itemListElement?.length} tracks, EP and singles together have ${expectedCountTracks}`,
      )
  }
  if (route === '/contact/' && !from('ContactPage').length) fout('no ContactPage')
  if (route === '/over-mij/' && !from('AboutPage').length) fout('no AboutPage')
  // [profile-page] Over mij is the profile of Mariëlle: a ProfilePage with the Person of the site as mainEntity, on that page only
  const profiles = from('ProfilePage')
  if (route === '/over-mij/') {
    if (profiles.length !== 1) fout('Over mij must be a ProfilePage')
    else if (profiles[0].mainEntity?.['@id'] !== `${SITE}/#identity`)
      fout('ProfilePage.mainEntity does not point to the Person of the site')
  } else if (profiles.length) fout('ProfilePage only belongs on /over-mij/')
  // [home-json-ld] The home page shows the featured track and the list of tracks; the JSON-LD follows that
  if (route === '/') {
    const list = from('ItemList')[0]
    const expected = (home.videoList ?? []).length
    if (list?.itemListElement?.length !== expected)
      fout(
        `ItemList has ${list?.itemListElement?.length} tracks, the videoList in content/home.yml has ${expected}`,
      )
    // The order of the list is the order of the cards: by the day of release, the newest first (the same function as the page)
    const expectedUrls = listByRelease(home.videoList ?? [], trackFiles()).map(
      (t) => `${SITE}${t.path}/`,
    )
    const urls = (list?.itemListElement ?? []).map((i) => i.url)
    if (JSON.stringify(urls) !== JSON.stringify(expectedUrls))
      fout(
        `the order of the ItemList is not the order of release (expected ${expectedUrls.map((u) => u.split('/').at(-2)).join(', ')}, got ${urls.map((u) => String(u).split('/').at(-2)).join(', ')})`,
      )
    const featured = from('MusicRecording').find(
      (n) => n.url === `${SITE}/over-de-muziek/${home.featured}/`,
    )
    if (home.featured && !featured)
      fout(`the featured track ${home.featured} is missing as a MusicRecording`)
    // [video-json-ld] The video in the player on the home page is the video of the featured track
    else if (featured?.video?.['@type'] !== 'VideoObject')
      fout('the featured track has no VideoObject (MusicRecording.video)')
    else
      videoProblems(
        featured.video,
        kopblok(`content/tracks/${home.featured}.md`),
        `${SITE}/over-de-muziek/${home.featured}/#video`,
        featured.duration,
        html,
        fout,
      )
  }
}

// [video-json-ld] A VideoObject for Google (name, thumbnailUrl, uploadDate, embedUrl; description and duration are recommended),
// built from the track file. The video must really be on the page: the player with the still of this video
function videoProblems(v, file, id, duration, html, fout) {
  const thumbnail = videoThumbnail(file.videoStill ?? '')
  const expected = {
    '@id': id,
    name: file.title,
    description: file.cardLine,
    thumbnailUrl: `${SITE}${thumbnail}`,
    uploadDate: file.videoPublished,
    duration,
    embedUrl: `https://www.youtube-nocookie.com/embed/${file.youtube}`,
  }
  for (const [key, value] of Object.entries(expected))
    if (!value || v[key] !== value)
      fout(`VideoObject.${key} is ${JSON.stringify(v[key])}, expected ${JSON.stringify(value)}`)
  if (!existsSync(join(output, thumbnail)))
    fout(`VideoObject.thumbnailUrl ${thumbnail} is not in the build`)
  if (!html.includes(thumbnail.replace(/\.webp$/, '.avif')) || !/class="player__button"/.test(html))
    fout('the page has a VideoObject, but not the video player with the still of that video')
}

// Speed: the stylesheet of Adobe Fonts does not block the first view
function checkFont(html, fout) {
  // First remove the <noscript> blocks: the normal (blocking) link is there on purpose, for those without JavaScript
  const withoutNoscript = html.replace(/<noscript>[\s\S]*?<\/noscript>/g, '')
  const kit = [...withoutNoscript.matchAll(/<link[^>]*bxn6xtn\.css[^>]*>/g)].map((m) => m[0])
  if (!kit.length) return fout('the stylesheet of Adobe Fonts is missing')
  if (kit.some((t) => !/\smedia="print"/.test(t)))
    fout('the stylesheet of Adobe Fonts still blocks (media="print" is missing)')
  if (
    !html.includes(
      '<noscript><link rel="stylesheet" href="https://use.typekit.net/bxn6xtn.css"></noscript>',
    )
  )
    fout('the <noscript> fallback for the font is missing')
}

// [hero-poster] The hero has a poster that is directly in the page (still image from the video)
function checkHero(html, fout) {
  const poster = html.match(/<img[^>]*hero__poster[^>]*>/)?.[0]
  if (!poster) return fout('the hero has no poster (<img class="hero__poster">)')
  if (!/fetchpriority="high"/.test(poster) || /loading="lazy"/.test(poster))
    fout('the poster must have fetchpriority=high and must not be lazy')
  if (!/width="\d+"/.test(poster) || !/height="\d+"/.test(poster))
    fout('the poster needs width and height (no layout shift)')
  const src = poster.match(/\ssrc="([^"]+)"/)?.[1]
  if (!src || !existsSync(join(output, src)))
    fout(`the poster file does not exist in the build: ${src}`)
  // Every file in the srcset exists, and the smallest is at least 576 px wide. The poster fills at least
  // 533 css pixels in the hero; a smaller file (384 px) made the browser choose the video as LCP on a 1x screen (6 s).
  const candidates = [
    ...(poster.match(/\ssrcset="([^"]+)"/)?.[1] ?? '').matchAll(/(\S+)\s+(\d+)w/g),
  ]
  if (candidates.length === 0) fout('the poster has no srcset with widths (w)')
  for (const [, path] of candidates)
    if (!existsSync(join(output, path)))
      fout(`a poster in the srcset does not exist in the build: ${path}`)
  const smallest = Math.min(...candidates.map((k) => Number(k[2])))
  if (smallest < 576)
    fout(
      `the smallest poster file in the srcset is ${smallest} px wide, it must be at least 576 px`,
    )
  // Up to 767 px wide there is a <source> with at most poster-768 (on every screen density), and at least 576 px
  const source = html.match(/<source[^>]*media="\(max-width: 767px\)"[^>]*srcset="([^"]+)"/)?.[1]
  if (!source)
    fout('the poster lacks the <source> for screens up to 767 px (at most poster-768, also on 3x)')
  else {
    if (!existsSync(join(output, source)))
      fout(`the poster for screens up to 767 px does not exist in the build: ${source}`)
    const width = Number(source.match(/-(\d+)\.webp$/)?.[1])
    if (!(width >= 576 && width <= 768))
      fout(
        `the poster for screens up to 767 px is ${width} px wide, it must be between 576 and 768 px`,
      )
  }
}

// Headings and links: one h1, no skipped heading level, and the track pages have links in the content
function checkHeadingsAndLinks(route, html, fout) {
  const hoofd = html.match(/<main[\s\S]*<\/main>/)?.[0] ?? ''
  const headings = [...html.matchAll(/<h([1-6])[\s>]/g)].map((m) => Number(m[1]))
  const countH1 = headings.filter((k) => k === 1).length
  if (countH1 !== 1) fout(`${countH1} h1's, expected exactly 1`)
  headings.forEach((k, i) => {
    if (i > 0 && k > headings[i - 1] + 1) fout(`heading level jumps from h${headings[i - 1]} to h${k}`)
  })
  if (/^\/over-de-muziek\/[^/]+\/$/.test(route)) {
    if (!/<h2[^>]*>Liedtekst<\/h2>/.test(hoofd))
      fout('the heading above the lyrics must be "Liedtekst"')
    if (!hoofd.includes('href="/over-de-muziek/"'))
      fout('no link to Over de muziek in the content')
    if (!/rel="(prev|next)"/.test(hoofd))
      fout('no link to a previous or next track in the content')
  }
  if (route === '/contact/') {
    // The contact form: the fields are there, the e-mail address is visible as an alternative (in the introduction and in
    // the line without JavaScript), and the group with booking fields is only there when 'Boeking' is chosen
    if (!/<form[^>]*action="\/api\/contact"/.test(hoofd)) fout('the contact form is missing')
    for (const naam of ['name', 'email', 'message', 'website'])
      if (!new RegExp(`name="${naam}"`).test(hoofd))
        fout(`the contact form lacks the field ${naam}`)
    const vraag = hoofd.match(/<input[^>]*name="subject"[^>]*value="question"[^>]*>/)?.[0] ?? ''
    if (!/\schecked[\s>]/.test(vraag)) fout('"Algemene vraag" must be chosen by default')
    if (!hoofd.includes('href="mailto:hallo@mariellemadern.nl"'))
      fout('the e-mail address is not a link on the contact page')
    if (!/<noscript[^>]*>[^<]*hallo@mariellemadern\.nl/.test(hoofd))
      fout('the line without JavaScript with the e-mail address is missing')
    if (/name="dateTime"/.test(hoofd))
      fout('the booking fields must only be there once Boeking is chosen')
  }
  if (route === '/over-de-muziek/') {
    // Every link to a track has a name: link text, alt text of the image or aria-label
    for (const [, tag, inside] of hoofd.matchAll(
      /<a ([^>]*href="\/over-de-muziek\/[^"/]+\/"[^>]*)>([\s\S]*?)<\/a>/g,
    )) {
      const text = inside.replace(/<[^>]+>/g, '').trim()
      const alt = inside.match(/\salt="([^"]+)"/)?.[1]
      const label = tag.match(/aria-label="([^"]+)"/)?.[1]
      if (!text && !alt && !label)
        fout(`a link to a track has no name (${tag.slice(0, 60)})`)
    }
  }
}

// The previous and next links on every track page follow the order of the covers on Over de muziek
function checkTrackOrder(pagina, fout) {
  const overview = pagina['/over-de-muziek/']?.match(/<main[\s\S]*<\/main>/)?.[0] ?? ''
  const order = [...overview.matchAll(/<a [^>]*href="(\/over-de-muziek\/[^"/]+\/)"/g)].map(
    (m) => m[1],
  )
  if (!order.length) return fout('/over-de-muziek/: no covers found')
  order.forEach((path, i) => {
    const hoofd = pagina[path]?.match(/<main[\s\S]*<\/main>/)?.[0] ?? ''
    const rel = (soort) =>
      [...hoofd.matchAll(/<a ([^>]*)>/g)]
        .map((m) => m[1])
        .find((a) => new RegExp(`rel="${soort}"`).test(a))
        ?.match(/href="([^"]+)"/)?.[1]
    if (rel('prev') !== order[i - 1])
      fout(`${path}: previous is ${rel('prev')}, expected ${order[i - 1]}`)
    if (rel('next') !== order[i + 1])
      fout(`${path}: next is ${rel('next')}, expected ${order[i + 1]}`)
  })
}

// Privacy: a cover may only be a share image if the track is on the allowed list
for (const [naam, m] of Object.entries(manifest)) {
  const isAllowed = naam === 'bestel-de-ep' ? allowed.ep === true : allowed.tracks.includes(naam)
  if (m.cover && !isAllowed)
    errors.push(
      `${naam}.jpg uses a cover that is not on the allowed list (scripts/share-images-allowed.json)`,
    )
}

// The box for the newsletter at the contact form: in the prebuilt HTML (so the form does not grow when it wakes up), a real checkbox, not
// ticked in advance (no `checked`), switched off until the page has loaded (`disabled`), and after the message field
function checkContactBox(html, fout) {
  const box = html.match(/<input[^>]*id="contact-newsletter"[^>]*>/)?.[0] ?? ''
  if (!box) return fout('the contact form lacks the box for the newsletter (#contact-newsletter)')
  if (!/type="checkbox"/.test(box) || !/name="newsletter"/.test(box))
    fout('the box for the newsletter must be a checkbox named newsletter')
  if (/\schecked[\s>=]/.test(box)) fout('the box for the newsletter must not be ticked in advance')
  if (!/\sdisabled[\s>=]/.test(box))
    fout('the box for the newsletter must be disabled in the prebuilt HTML (like the other fields)')
  if (html.indexOf('id="contact-newsletter"') < html.indexOf('id="contact-message"'))
    fout('the box for the newsletter must come after the message field')
}

// The thank-you pages after a form (NOINDEX_PAGES): built, not in the sitemap, not linked from any page, and neutral (no title of a track
// in the HTML: the page is the same for everybody, a request only shows after loading, from history.state)
function checkThanksPages(fout) {
  const sitemap = existsSync(join(output, 'sitemap.xml'))
    ? readFileSync(join(output, 'sitemap.xml'), 'utf-8')
    : null
  const titles = readdirSync(join(root, 'content', 'tracks'))
    .filter((f) => f.endsWith('.md'))
    .map((f) => kopblok(`content/tracks/${f}`).title)
    .filter(Boolean)
  for (const path of NOINDEX_PAGES) {
    const html = pageHtml[path]
    if (!html) {
      fout(`${path}: the thank-you page is not built`)
      continue
    }
    // Only the main content: the footer lists the tracks on every page
    const main = html.match(/<main[\s\S]*<\/main>/)?.[0] ?? ''
    for (const title of titles)
      if (main.includes(title)) fout(`${path}: the content contains the track title '${title}' (the page must be neutral)`)
    // The line about the newsletter only shows for a visitor whose sign-up was accepted, after loading: never in the HTML
    if (main.includes('aangemeld voor de nieuwsbrief'))
      fout(`${path}: the HTML claims a sign-up for the newsletter (it only shows after loading, for whoever signed up)`)
    if (sitemap?.includes(`${SITE}${path}`)) fout(`${path}: the thank-you page is in sitemap.xml`)
    for (const [other, otherHtml] of Object.entries(pageHtml))
      if (new RegExp(`<a [^>]*href="${path}"`).test(otherHtml))
        fout(`${other}: links to the thank-you page ${path} (it must not be linked)`)
  }
}

checkHeaders((t) => errors.push(t))
checkThanksPages((t) => errors.push(t))
checkRedirects((t) => errors.push(t))
checkTrackOrder(pageHtml, (t) => errors.push(t))
for (const [path, html] of Object.entries(pageHtml))
  for (const problem of euroProblems(visibleText(html))) errors.push(`${path}: ${problem}`)

// The images themselves: 1200 x 630, JPEG
for (const f of readdirSync(join(output, 'afbeeldingen', 'og')).filter((f) =>
  f.endsWith('.jpg'),
)) {
  const m = await sharp(join(output, 'afbeeldingen', 'og', f)).metadata()
  if (m.width !== 1200 || m.height !== 630 || m.format !== 'jpeg')
    errors.push(`afbeeldingen/og/${f} is ${m.width}x${m.height} ${m.format}`)
}

// 404.html (the page that Cloudflare shows for an unknown address): a title and a heading in the HTML itself
const notFound = readFileSync(join(output, '404.html'), 'utf-8')
if (!/<title>[^<]+<\/title>/.test(notFound)) errors.push('404.html has no <title>')
if (!/<h1[^>]*>[^<]+<\/h1>/.test(notFound)) errors.push('404.html has no <h1>')

// [meten] Google Analytics 4 only loads after 'Accepteren' (app/plugins/analytics.client.ts, app/analytics/ga.ts). So nothing of
// Google may be in the built HTML (no script, no preconnect or preload, no measurement id), the name of the Google host is in
// exactly one chunk that is not loaded beforehand, and the main file (entry) does not contain it.
function checkAnalytics(fout) {
  const ANALYTICS_ID = 'G-BGT61CLPN3'
  const htmlFiles = [...pages(output), join(output, '404.html')]
  const htmlPerFile = htmlFiles.map((f) => [relative(output, f), readFileSync(f, 'utf-8')])
  // The host names where measuring is allowed are exactly the real domain and www: never another address such as workers.dev
  // or a preview (the banner works there, but nothing is measured)
  const HOSTS = 'mariellemadern.nl,www.mariellemadern.nl'
  for (const [naam, html] of htmlPerFile) {
    const hosts = html.match(/analyticsHosts:"([^"]*)"/)?.[1]
    if (hosts !== undefined && hosts !== HOSTS)
      fout(`${naam}: analyticsHosts is '${hosts}', expected exactly '${HOSTS}'`)
  }
  if (!htmlPerFile.some(([, html]) => html.includes(`analyticsHosts:"${HOSTS}"`)))
    fout('analyticsHosts is nowhere in the HTML (the plugin would not know where it may measure)')
  for (const [naam, html] of htmlPerFile) {
    const found = html.match(
      /googletagmanager|google-analytics|analytics\.google|gtag\(|G-[A-Z0-9]{10}/,
    )
    if (found)
      fout(
        `${naam}: the HTML contains '${found[0]}' (Google Analytics only loads after consent, in the browser)`,
      )
  }
  const js = readdirSync(join(output, '_nuxt'))
    .filter((f) => f.endsWith('.js'))
    .map((f) => [f, readFileSync(join(output, '_nuxt', f), 'utf-8')])
  const withHost = js.filter(([, text]) => text.includes('googletagmanager.com')).map(([f]) => f)
  if (withHost.length !== 1)
    return fout(
      `'googletagmanager.com' is in ${withHost.length} files in _nuxt, expected exactly 1 (app/analytics/ga.ts)`,
    )
  const chunk = withHost[0]
  if (!js.some(([, text]) => text.includes(ANALYTICS_ID)))
    fout(`the measurement id ${ANALYTICS_ID} is not in the build (or has changed)`)
  if (!js.find(([f]) => f === chunk)[1].includes('gtag/js?id='))
    fout(`${chunk} no longer loads gtag.js in the expected way`)
  for (const [naam, html] of htmlPerFile) {
    if (html.includes(chunk))
      fout(`${naam}: the GA4 chunk ${chunk} is loaded or preloaded from the HTML`)
    for (const [, scriptSrc] of html.matchAll(/<script[^>]*\ssrc="\/_nuxt\/([^"]+)"/g)) {
      const entry = js.find(([f]) => f === scriptSrc)
      if (entry?.[1].includes('googletagmanager.com'))
        fout(
          `${naam}: the main file ${scriptSrc} contains 'googletagmanager.com' (it belongs only in the chunk of app/analytics/ga.ts)`,
        )
    }
  }
}

checkAnalytics((t) => errors.push(t))

// [cookiekaart] The cookie banner and 'Cookie-instellingen' (CookieCard.vue) only exist in the browser: not in the HTML and their
// chunk is not loaded beforehand. The button 'Cookie-instellingen' is on every page in the footer, hidden without
// JavaScript. And the privacy text matches the measuring (the old sentences about 'no cookies' and 'no visitor numbers' are gone).
function checkCookieCard(fout) {
  const htmlPerFile = [...pages(output), join(output, '404.html')].map((f) => [
    relative(output, f),
    readFileSync(f, 'utf-8'),
  ])
  const cardChunks = readdirSync(join(output, '_nuxt'))
    .filter((f) => f.endsWith('.js'))
    .filter((f) =>
      readFileSync(join(output, '_nuxt', f), 'utf-8').includes(
        'Mag ik meten hoe de site wordt bekeken',
      ),
    )
  if (cardChunks.length !== 1)
    fout(
      `the text of the cookie banner is in ${cardChunks.length} files in _nuxt, expected exactly 1`,
    )
  for (const [naam, html] of htmlPerFile) {
    if (/class="cookie[ "]|cookie__kop|Mag ik meten hoe de site wordt bekeken/.test(html))
      fout(`${naam}: the cookie card is in the HTML (it must only exist in the browser)`)
    if (cardChunks[0] && html.includes(cardChunks[0]))
      fout(`${naam}: the chunk of the cookie card is loaded or prefetched from the HTML`)
    // (404.html is an empty shell without a footer; the error page with the footer comes in the browser)
    if (naam === '404.html') continue
    const button = html.match(/<button[^>]*id="privacy-choices-button"[^>]*>/)?.[0]
    if (!button) fout(`${naam}: the button 'Cookie-instellingen' is missing in the footer`)
    else if (!/\shidden(=|\s|>)/.test(button))
      fout(`${naam}: the button 'Cookie-instellingen' must be hidden without JavaScript (hidden)`)
  }
  const privacy = htmlPerFile.find(([naam]) => naam === 'privacy/index.html')?.[1] ?? ''
  for (const old of ['verzamel ik geen bezoekcijfers', 'plaatst geen cookies voor statistieken'])
    if (privacy.includes(old))
      fout(`privacy/index.html: still contains the sentence '${old}', which is no longer true`)
  if (!privacy.includes('Google Analytics'))
    fout('privacy/index.html: does not mention Google Analytics (measuring is on)')
}
checkCookieCard((t) => errors.push(t))

if (errors.length) {
  console.error(`Output: ${errors.length} error(s)\n` + errors.map((f) => `  - ${f}`).join('\n'))
  process.exit(1)
}
console.log(`Output: all in order (${list.length} pages).`)
