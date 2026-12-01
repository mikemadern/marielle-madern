// Checks the built HTML in .output/public (runs at the end of pnpm generate).
// First the data in content/ (scripts/check.mjs), now what is really in the pages.
// An error stops the build, so also the build of Cloudflare Workers Builds.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { headerProblems, NOINDEX_PAGES } from './headers-check.mjs'
import { parse } from 'yaml'
import { listByRelease } from '../app/utils/release-order.ts'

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
  'address',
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
  errors.push(`Er zijn maar ${list.length} pagina's gebouwd, verwacht minstens 15`)

for (const path of list) {
  const route = '/' + relative(output, path).replace(/index\.html$/, '')
  const fout = (text) => errors.push(`${route}: ${text}`)
  const html = readFileSync(path, 'utf-8')
  const tags = metaTags(html)

  // Canonical: absolute, on the real domain, with a slash at the end
  const canonical = html.match(/<link rel="canonical" href="([^"]*)"/)?.[1]
  if (canonical !== `${SITE}${route}`) fout(`canonical is ${canonical}, verwacht ${SITE}${route}`)
  if (meta(tags, 'og:url') !== `${SITE}${route}`) fout(`og:url is ${meta(tags, 'og:url')}`)

  // Share image: JPEG of 1200 x 630 on the real domain, with alt, and the same for Twitter
  const ogImage = meta(tags, 'og:image')
  if (!ogImage?.startsWith(`${SITE}/afbeeldingen/og/`) || !ogImage.endsWith('.jpg')) {
    fout(`og:image is ${ogImage}, verwacht ${SITE}/afbeeldingen/og/<naam>.jpg`)
  } else {
    const filePath = join(output, ogImage.slice(SITE.length))
    if (!existsSync(filePath)) fout(`og:image bestaat niet in de bouw: ${ogImage}`)
    else if (statSync(filePath).size > 150_000) fout(`${ogImage} is groter dan 150 KB`)
  }
  // The image is in the manifest, and the alt contains the text that is on the image
  const naam = ogImage?.match(/\/afbeeldingen\/og\/([^/]+)\.jpg$/)?.[1]
  if (naam) {
    const line = manifest[naam]
    if (!line) fout(`${naam}.jpg staat niet in het manifest (pnpm og)`)
    else if (!meta(tags, 'og:image:alt')?.toLowerCase().includes(line.title.toLowerCase()))
      fout(`og:image:alt bevat de tekst op de afbeelding niet: "${line.title}"`)
  }
  if (meta(tags, 'twitter:image') !== ogImage) fout('twitter:image is niet gelijk aan og:image')
  if (!meta(tags, 'og:image:alt')?.trim()) fout('og:image:alt ontbreekt')
  if (!meta(tags, 'twitter:image:alt')?.trim()) fout('twitter:image:alt ontbreekt')
  if (meta(tags, 'og:image:width') !== '1200' || meta(tags, 'og:image:height') !== '630')
    fout('og:image:width/height moeten 1200 en 630 zijn')
  if (meta(tags, 'twitter:card') !== 'summary_large_image')
    fout(`twitter:card is ${meta(tags, 'twitter:card')}, verwacht summary_large_image`)
  if (meta(tags, 'og:locale') !== 'nl_NL')
    fout(`og:locale is ${meta(tags, 'og:locale')}, verwacht nl_NL`)

  // Headings and links, and keep the page for the check of previous and next track
  checkHeadingsAndLinks(route, html, fout)
  pageHtml[route] = html

  // The home page has its own image (home.jpg: logo and the line of the home)
  if (route === '/') {
    if (!ogImage?.endsWith('/afbeeldingen/og/home.jpg'))
      fout(`de deelafbeelding van de homepage moet home.jpg zijn, niet ${ogImage}`)
    checkHero(html, fout)
  }
  checkFont(html, fout)
  checkJsonLd(route, html, fout)
  // On the thank-you page after signing up the strip is not there on purpose (the visitor has just signed up)
  if (route === '/nieuwsbrief-aangemeld/') checkNoNewsletterStrip(html, fout)
  else checkNewsletterStrip(html, fout)
  checkFooterOrder(html, fout)
  checkGoLivePage(route, html, tags, fout)
}

// The checks that belong to the go-live on the real domain, on every page: Cloudflare must not rewrite an e-mail address
// or add scripts (that can be 'Email Address Obfuscation' or Web Analytics), the page is indexable (no noindex,
// that only belongs on the test address new. and the thank-you pages), and the home page carries the verification of Search Console.
function checkGoLivePage(route, html, tags, fout) {
  for (const brand of CLOUDFLARE_INTERVENTION)
    if (html.includes(brand))
      fout(`de HTML bevat '${brand}' (Cloudflare mag niets herschrijven of toevoegen)`)
  const robots = meta(tags, 'robots') ?? ''
  // The thank-you pages after a form are noindex on purpose (NOINDEX_PAGES): there the meta tag is required. Every other page with noindex stays an error.
  if (NOINDEX_PAGES.includes(route)) {
    if (!/noindex/i.test(robots)) fout(`the thank-you page must have noindex in the meta tag robots (robots: ${robots})`)
  } else if (/noindex/i.test(robots))
    fout(`de pagina heeft noindex (robots: ${robots}); dat hoort alleen op het testadres en de bedankpagina's`)
  if (route === '/' && !/^[\w-]{30,60}$/.test(meta(tags, 'google-site-verification') ?? ''))
    fout('de homepage mist de verificatie van Google Search Console (google-site-verification)')
}

// The file public/_headers: 'noindex' belongs only to the rule for new.mariellemadern.nl (test address of the new site) and to the
// thank-you pages, never to a rule that also matches the real domain (like '/*').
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
  if (lines.length > 2000) fout(`_redirects: ${lines.length} regels, het maximum is 2000`)
  for (const [l, nr] of lines) {
    const d = l.split(/\s+/)
    const w = `_redirects regel ${nr} (${l})`
    if (d.length !== 3) {
      fout(`${w}: verwacht 'bron doel code'`)
      continue
    }
    const [source, target, code] = d
    if (!['301', '308'].includes(code)) fout(`${w}: de code is ${code}, verwacht 301`)
    if (!source.startsWith('/') || /[?:*]/.test(source) || source.includes('//'))
      fout(`${w}: de bron moet een pad zijn (geen hostnaam, querystring of joker)`)
    if (!target.startsWith('/') || /[?:*]/.test(target))
      fout(`${w}: het doel moet een pad zijn op deze site`)
    if (sources.has(source)) fout(`${w}: dezelfde bron staat al op regel ${sources.get(source)}`)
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
    if (!exists) fout(`_redirects regel ${nr} (${l}): het doel bestaat niet in de bouw`)
    if (sources.has(target))
      fout(`_redirects regel ${nr} (${l}): het doel is zelf een bron (een lus)`)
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

// The strip 'Nieuwsbrief' at the top of the footer is on every page: an h2 as the name of the form, first name and last name
// (both optional, with 'optioneel' in the label) and the e-mail address (required), the hidden trap, the line without
// JavaScript with the e-mail address, and 'optioneel' belongs to the name of the field (no placeholder).
function checkNewsletterStrip(html, fout) {
  const voet = html.match(/<footer[\s\S]*<\/footer>/)?.[0] ?? ''
  if (!/<h2 id="footer-newsletter"[^>]*>Nieuwsbrief<\/h2>/.test(voet))
    return fout('de voet mist de kop Nieuwsbrief')
  const form = voet.match(/<form[^>]*action="\/api\/newsletter"[^>]*>[\s\S]*?<\/form>/)?.[0]
  if (!form) return fout('de voet mist het aanmeldformulier voor de nieuwsbrief')
  if (!/aria-labelledby="footer-newsletter"/.test(form))
    fout('het aanmeldformulier heeft de kop niet als naam')
  for (const [naam, auto] of [
    ['firstName', 'given-name'],
    ['lastName', 'family-name'],
    ['email', 'email'],
  ]) {
    const veld = form.match(new RegExp(`<input[^>]*name="${naam}"[^>]*>`))?.[0] ?? ''
    if (!veld) fout(`het aanmeldformulier mist het veld ${naam}`)
    else if (!veld.includes(`autocomplete="${auto}"`))
      fout(`het veld ${naam} mist autocomplete="${auto}"`)
    else if (veld.includes('placeholder='))
      fout(`het veld ${naam} heeft een placeholder (het label zegt het al)`)
    else if ((naam === 'email') !== /\srequired[\s>]/.test(veld))
      fout(`alleen het e-mailadres is verplicht (veld ${naam})`)
  }
  if ((form.match(/\(optioneel\)/g) ?? []).length !== 2)
    fout("'(optioneel)' hoort bij precies twee labels (voornaam en achternaam)")
  if (!/<noscript[^>]*>[^<]*hallo@mariellemadern\.nl/.test(form))
    fout('de regel zonder JavaScript met het e-mailadres ontbreekt bij het aanmeldformulier')
  if (!/name="website"/.test(form)) fout('het aanmeldformulier mist de verborgen val')
}

function checkJsonLd(route, html, fout) {
  const blocks = [
    ...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g),
  ].map((m) => m[1])
  if (!blocks.length) return fout('geen JSON-LD')
  const nodes = []
  for (const text of blocks) {
    try {
      const d = JSON.parse(text)
      nodes.push(...(d['@graph'] ?? [d]))
    } catch (e) {
      return fout(`JSON-LD is geen geldige JSON (${e.message})`)
    }
  }
  const typen = (n) => [].concat(n['@type'])
  const from = (t) => nodes.filter((n) => typen(n).includes(t))
  const ids = nodes.map((n) => n['@id']).filter(Boolean)
  if (new Set(ids).size !== ids.length) fout("JSON-LD heeft dubbele @id's")
  if (from('WebSite').length !== 1) fout('JSON-LD moet precies één WebSite hebben')
  if (from('WebPage').length !== 1) fout('JSON-LD moet precies één WebPage hebben')
  if (from('VideoObject').length)
    fout('VideoObject hoort er niet in (uploadDate is nog niet bevestigd)')
  const people = from('Person')
  if (people.length !== 1 || people[0].name !== 'Mariëlle Madern')
    fout('JSON-LD moet één Person "Mariëlle Madern" hebben')
  else if ((people[0].sameAs ?? []).length !== countChannels)
    fout(
      `Person.sameAs heeft ${(people[0].sameAs ?? []).length} kanalen, verwacht ${countChannels}`,
    )
  const keys = (o) =>
    o && typeof o === 'object' ? Object.entries(o).flatMap(([k, v]) => [k, ...keys(v)]) : []
  for (const k of keys(nodes))
    if (FORBIDDEN.includes(k)) fout(`JSON-LD bevat ${k}, dat hoort er niet in`)

  const nummer = route.match(/^\/over-de-muziek\/([^/]+)\/$/)?.[1]
  if (nummer) {
    const [n] = from('MusicRecording')
    if (!n) return fout('nummerpagina heeft geen MusicRecording')
    if (n.url !== `${SITE}${route}`) fout(`MusicRecording.url is ${n.url}`)
    if (!/^PT\d+M\d{1,2}S$/.test(n.duration ?? '')) fout(`MusicRecording.duration is ${n.duration}`)
    if (n.byArtist?.['@id'] !== `${SITE}/#identity`)
      fout('MusicRecording.byArtist verwijst niet naar de Person')
    if (!!n.inAlbum !== ep.tracks.includes(nummer))
      fout('MusicRecording.inAlbum klopt niet met de EP in content/releases')
    const [b] = from('BreadcrumbList')
    if (b?.itemListElement?.length !== 3) fout('nummerpagina heeft geen kruimelpad van 3 stappen')
    if ('lyrics' in n || 'datePublished' in n || 'recordingOf' in n)
      fout('lyrics, datePublished en recordingOf horen er niet in (nog niet bevestigd)')
  }
  if (route === '/bestel-de-ep/') {
    const [a] = from('MusicAlbum')
    if (!a) fout('geen MusicAlbum')
    else if (a.numTracks !== ep.tracks.length || a.track?.length !== ep.tracks.length)
      fout(
        `MusicAlbum: numTracks ${a.numTracks}, ${a.track?.length} tracks, maar de EP in content/releases heeft er ${ep.tracks.length}`,
      )
    if (from('Product').length || from('Offer').length)
      fout('Product en Offer horen er niet in (geen webshop)')
  }
  if (route === '/over-de-muziek/') {
    const [l] = from('ItemList')
    if (l?.itemListElement?.length !== expectedCountTracks)
      fout(
        `ItemList heeft ${l?.itemListElement?.length} nummers, EP en singles samen hebben er ${expectedCountTracks}`,
      )
  }
  if (route === '/contact/' && !from('ContactPage').length) fout('geen ContactPage')
  if (route === '/over-mij/' && !from('AboutPage').length) fout('geen AboutPage')
  // [home-json-ld] The home page shows the featured track and the list of tracks; the JSON-LD follows that
  if (route === '/') {
    const list = from('ItemList')[0]
    const expected = (home.videoList ?? []).length
    if (list?.itemListElement?.length !== expected)
      fout(
        `ItemList heeft ${list?.itemListElement?.length} nummers, de videolijst in content/home.yml heeft er ${expected}`,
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
    if (
      home.featured &&
      !from('MusicRecording').some((n) => n.url === `${SITE}/over-de-muziek/${home.featured}/`)
    )
      fout(`het uitgelichte nummer ${home.featured} ontbreekt als MusicRecording`)
  }
}

// Speed: the stylesheet of Adobe Fonts does not block the first view
function checkFont(html, fout) {
  // First remove the <noscript> blocks: the normal (blocking) link is there on purpose, for those without JavaScript
  const withoutNoscript = html.replace(/<noscript>[\s\S]*?<\/noscript>/g, '')
  const kit = [...withoutNoscript.matchAll(/<link[^>]*bxn6xtn\.css[^>]*>/g)].map((m) => m[0])
  if (!kit.length) return fout('het stylesheet van Adobe Fonts ontbreekt')
  if (kit.some((t) => !/\smedia="print"/.test(t)))
    fout('het stylesheet van Adobe Fonts blokkeert nog (media="print" ontbreekt)')
  if (
    !html.includes(
      '<noscript><link rel="stylesheet" href="https://use.typekit.net/bxn6xtn.css"></noscript>',
    )
  )
    fout('de <noscript>-terugval voor het lettertype ontbreekt')
}

// [hero-poster] The hero has a poster that is directly in the page (still image from the video)
function checkHero(html, fout) {
  const poster = html.match(/<img[^>]*hero__poster[^>]*>/)?.[0]
  if (!poster) return fout('de hero heeft geen poster (<img class="hero__poster">)')
  if (!/fetchpriority="high"/.test(poster) || /loading="lazy"/.test(poster))
    fout('de poster moet fetchpriority=high hebben en niet lazy zijn')
  if (!/width="\d+"/.test(poster) || !/height="\d+"/.test(poster))
    fout('de poster heeft width en height nodig (geen verspringing)')
  const src = poster.match(/\ssrc="([^"]+)"/)?.[1]
  if (!src || !existsSync(join(output, src)))
    fout(`het poster-bestand bestaat niet in de bouw: ${src}`)
  // Every file in the srcset exists, and the smallest is at least 576 px wide. The poster fills at least
  // 533 css pixels in the hero; a smaller file (384 px) made the browser choose the video as LCP on a 1x screen (6 s).
  const candidates = [
    ...(poster.match(/\ssrcset="([^"]+)"/)?.[1] ?? '').matchAll(/(\S+)\s+(\d+)w/g),
  ]
  if (candidates.length === 0) fout('de poster heeft geen srcset met breedtes (w)')
  for (const [, path] of candidates)
    if (!existsSync(join(output, path)))
      fout(`een poster in de srcset bestaat niet in de bouw: ${path}`)
  const smallest = Math.min(...candidates.map((k) => Number(k[2])))
  if (smallest < 576)
    fout(
      `het kleinste poster-bestand in de srcset is ${smallest} px breed, het moet minstens 576 px zijn`,
    )
  // Up to 767 px wide there is a <source> with at most poster-768 (on every screen density), and at least 576 px
  const source = html.match(/<source[^>]*media="\(max-width: 767px\)"[^>]*srcset="([^"]+)"/)?.[1]
  if (!source)
    fout('de poster mist de <source> voor schermen tot 767 px (hoogstens poster-768, ook op 3x)')
  else {
    if (!existsSync(join(output, source)))
      fout(`de poster voor schermen tot 767 px bestaat niet in de bouw: ${source}`)
    const width = Number(source.match(/-(\d+)\.webp$/)?.[1])
    if (!(width >= 576 && width <= 768))
      fout(
        `de poster voor schermen tot 767 px is ${width} px breed, het moet tussen 576 en 768 px zijn`,
      )
  }
}

// Headings and links: one h1, no skipped heading level, and the track pages have links in the content
function checkHeadingsAndLinks(route, html, fout) {
  const hoofd = html.match(/<main[\s\S]*<\/main>/)?.[0] ?? ''
  const headings = [...html.matchAll(/<h([1-6])[\s>]/g)].map((m) => Number(m[1]))
  const countH1 = headings.filter((k) => k === 1).length
  if (countH1 !== 1) fout(`${countH1} h1's, verwacht precies 1`)
  headings.forEach((k, i) => {
    if (i > 0 && k > headings[i - 1] + 1) fout(`kopniveau springt van h${headings[i - 1]} naar h${k}`)
  })
  if (/^\/over-de-muziek\/[^/]+\/$/.test(route)) {
    if (!/<h2[^>]*>Liedtekst<\/h2>/.test(hoofd))
      fout('de kop boven de liedtekst moet "Liedtekst" zijn')
    if (!hoofd.includes('href="/over-de-muziek/"'))
      fout('geen link naar Over de muziek in de inhoud')
    if (!/rel="(prev|next)"/.test(hoofd))
      fout('geen link naar een vorig of volgend nummer in de inhoud')
  }
  if (route === '/contact/') {
    // The contact form: the fields are there, the e-mail address is visible as an alternative (in the introduction and in
    // the line without JavaScript), and the group with booking fields is only there when 'Boeking' is chosen
    if (!/<form[^>]*action="\/api\/contact"/.test(hoofd)) fout('het contactformulier ontbreekt')
    for (const naam of ['name', 'email', 'message', 'website'])
      if (!new RegExp(`name="${naam}"`).test(hoofd))
        fout(`het contactformulier mist het veld ${naam}`)
    const vraag = hoofd.match(/<input[^>]*name="subject"[^>]*value="question"[^>]*>/)?.[0] ?? ''
    if (!/\schecked[\s>]/.test(vraag)) fout('"Algemene vraag" moet standaard gekozen zijn')
    if (!hoofd.includes('href="mailto:hallo@mariellemadern.nl"'))
      fout('het e-mailadres staat niet als link op de contactpagina')
    if (!/<noscript[^>]*>[^<]*hallo@mariellemadern\.nl/.test(hoofd))
      fout('de regel zonder JavaScript met het e-mailadres ontbreekt')
    if (/name="dateTime"/.test(hoofd))
      fout('de boekingsvelden horen er pas te staan als Boeking is gekozen')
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
        fout(`een link naar een nummer heeft geen naam (${tag.slice(0, 60)})`)
    }
  }
}

// The previous and next links on every track page follow the order of the covers on Over de muziek
function checkTrackOrder(pagina, fout) {
  const overview = pagina['/over-de-muziek/']?.match(/<main[\s\S]*<\/main>/)?.[0] ?? ''
  const order = [...overview.matchAll(/<a [^>]*href="(\/over-de-muziek\/[^"/]+\/)"/g)].map(
    (m) => m[1],
  )
  if (!order.length) return fout('/over-de-muziek/: geen covers gevonden')
  order.forEach((path, i) => {
    const hoofd = pagina[path]?.match(/<main[\s\S]*<\/main>/)?.[0] ?? ''
    const rel = (soort) =>
      [...hoofd.matchAll(/<a ([^>]*)>/g)]
        .map((m) => m[1])
        .find((a) => new RegExp(`rel="${soort}"`).test(a))
        ?.match(/href="([^"]+)"/)?.[1]
    if (rel('prev') !== order[i - 1])
      fout(`${path}: vorige is ${rel('prev')}, verwacht ${order[i - 1]}`)
    if (rel('next') !== order[i + 1])
      fout(`${path}: volgende is ${rel('next')}, verwacht ${order[i + 1]}`)
  })
}

// Privacy: a cover may only be a share image if the track is on the allowed list
for (const [naam, m] of Object.entries(manifest)) {
  const isAllowed = naam === 'bestel-de-ep' ? allowed.ep === true : allowed.tracks.includes(naam)
  if (m.cover && !isAllowed)
    errors.push(
      `${naam}.jpg gebruikt een hoes die niet op de toegestane lijst staat (scripts/share-images-allowed.json)`,
    )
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
if (!/<title>[^<]+<\/title>/.test(notFound)) errors.push('404.html heeft geen <title>')
if (!/<h1[^>]*>[^<]+<\/h1>/.test(notFound)) errors.push('404.html heeft geen <h1>')

// [meten] Google Analytics 4 only loads after 'Accepteren' (app/plugins/analytics.client.ts, app/analytics/ga.ts). So nothing of
// Google may be in the built HTML (no script, no preconnect or preload, no measurement id), the name of the Google host is in
// exactly one chunk that is not loaded beforehand, and the main file (entry) does not contain it.
function checkAnalytics(fout) {
  const ANALYTICS_ID = 'G-BGT61CLPN3'
  const htmlFiles = [...pages(output), join(output, '404.html')]
  const htmlPerFile = htmlFiles.map((f) => [relative(output, f), readFileSync(f, 'utf-8')])
  // The host names where measuring is allowed are exactly the real domain and www: never the test address new.mariellemadern.nl,
  // workers.dev or a preview (the banner works there, but nothing is measured)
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
        `${naam}: de HTML bevat '${found[0]}' (Google Analytics laadt alleen na toestemming, in de browser)`,
      )
  }
  const js = readdirSync(join(output, '_nuxt'))
    .filter((f) => f.endsWith('.js'))
    .map((f) => [f, readFileSync(join(output, '_nuxt', f), 'utf-8')])
  const withHost = js.filter(([, text]) => text.includes('googletagmanager.com')).map(([f]) => f)
  if (withHost.length !== 1)
    return fout(
      `'googletagmanager.com' staat in ${withHost.length} bestanden in _nuxt, verwacht precies 1 (app/analytics/ga.ts)`,
    )
  const chunk = withHost[0]
  if (!js.some(([, text]) => text.includes(ANALYTICS_ID)))
    fout(`het meetid ${ANALYTICS_ID} staat niet in de bouw (of is veranderd)`)
  if (!js.find(([f]) => f === chunk)[1].includes('gtag/js?id='))
    fout(`${chunk} laadt gtag.js niet meer op de verwachte manier`)
  for (const [naam, html] of htmlPerFile) {
    if (html.includes(chunk))
      fout(`${naam}: de GA4-chunk ${chunk} wordt vanuit de HTML geladen of voorgeladen`)
    for (const [, scriptSrc] of html.matchAll(/<script[^>]*\ssrc="\/_nuxt\/([^"]+)"/g)) {
      const entry = js.find(([f]) => f === scriptSrc)
      if (entry?.[1].includes('googletagmanager.com'))
        fout(
          `${naam}: het hoofdbestand ${scriptSrc} bevat 'googletagmanager.com' (hoort alleen in de chunk van app/analytics/ga.ts)`,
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
      `de tekst van de cookiebanner staat in ${cardChunks.length} bestanden in _nuxt, verwacht precies 1`,
    )
  for (const [naam, html] of htmlPerFile) {
    if (/class="cookie[ "]|cookie__kop|Mag ik meten hoe de site wordt bekeken/.test(html))
      fout(`${naam}: de cookiekaart staat in de HTML (hij hoort alleen in de browser te bestaan)`)
    if (cardChunks[0] && html.includes(cardChunks[0]))
      fout(`${naam}: de chunk van de cookiekaart wordt vanuit de HTML geladen of vooraf opgehaald`)
    // (404.html is an empty shell without a footer; the error page with the footer comes in the browser)
    if (naam === '404.html') continue
    const button = html.match(/<button[^>]*id="cookie-settings-button"[^>]*>/)?.[0]
    if (!button) fout(`${naam}: de knop 'Cookie-instellingen' ontbreekt in de voet`)
    else if (!/\shidden(=|\s|>)/.test(button))
      fout(`${naam}: de knop 'Cookie-instellingen' moet zonder JavaScript verborgen zijn (hidden)`)
  }
  const privacy = htmlPerFile.find(([naam]) => naam === 'privacy/index.html')?.[1] ?? ''
  for (const old of ['verzamel ik geen bezoekcijfers', 'plaatst geen cookies voor statistieken'])
    if (privacy.includes(old))
      fout(`privacy/index.html: bevat nog de zin '${old}', die niet meer klopt`)
  if (!privacy.includes('Google Analytics'))
    fout('privacy/index.html: noemt Google Analytics niet (de meting staat aan)')
}
checkCookieCard((t) => errors.push(t))

if (errors.length) {
  console.error(`Uitvoer: ${errors.length} fout(en)\n` + errors.map((f) => `  - ${f}`).join('\n'))
  process.exit(1)
}
console.log(`Uitvoer: alles in orde (${list.length} pagina's).`)
