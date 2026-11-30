// Controleert de gebouwde HTML in .output/public (draait aan het eind van pnpm generate).
// Eerst de gegevens in content/ (scripts/controle.mjs), nu wat er echt in de pagina's staat.
// Een fout stopt de bouw, dus ook de bouw van Cloudflare Workers Builds.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { parse } from 'yaml'

const SITE = 'https://mariellemadern.nl'
const wortel = fileURLToPath(new URL('..', import.meta.url))
const uitvoer = join(wortel, '.output', 'public')
const fouten = []

// Wat de bouw moet kloppen met: de kanalen, de EP en de volgorde op Over de muziek komen uit de bron
const aantalKanalen = [
  ...readFileSync(join(wortel, 'app', 'data', 'kanalen.ts'), 'utf-8').matchAll(/link:/g),
].length
const kopblok = (pad) =>
  parse(readFileSync(join(wortel, pad), 'utf-8').match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '') ?? {}
const home = parse(readFileSync(join(wortel, 'content', 'home.yml'), 'utf-8')) ?? {}
const ep = parse(readFileSync(join(wortel, 'content', 'uitgaven', 'u-ziet-mij.yml'), 'utf-8'))
// Over de muziek toont de nummers van de EP en alle singles
const aantalSingles = readdirSync(join(wortel, 'content', 'nummers'))
  .filter((f) => f.endsWith('.md'))
  .filter((f) => kopblok(`content/nummers/${f}`).uitgave === 'single').length
const verwachtAantalNummers = ep.nummers.length + aantalSingles
// Persoonsgegevens horen niet in de schema.org-gegevens (besluit van de eigenaar, 2026-11-16)
const VERBODEN = [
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

function* paginas(map) {
  for (const item of readdirSync(map, { withFileTypes: true })) {
    const pad = join(map, item.name)
    if (item.isDirectory()) {
      if (!item.name.startsWith('_') && !item.name.startsWith('__')) yield* paginas(pad)
    } else if (item.name === 'index.html') yield pad
  }
}

// Alle <meta>-tags van een pagina als lijst van { property of name, content }
function metaTags(html) {
  return [...html.matchAll(/<meta\s+([^>]*?)\/?>/g)].map(([, attrs]) => {
    const o = {}
    for (const [, k, v] of attrs.matchAll(/([\w:-]+)="([^"]*)"/g)) o[k] = v
    return o
  })
}

const meta = (tags, sleutel) =>
  tags.find((t) => t.property === sleutel || t.name === sleutel)?.content

// De toegestane lijst en het manifest van de deelafbeeldingen (scripts/og, public/afbeeldingen/og)
const toegestaan = JSON.parse(
  readFileSync(join(wortel, 'scripts', 'deelafbeeldingen-toegestaan.json'), 'utf-8'),
)
const manifest = JSON.parse(
  readFileSync(join(uitvoer, 'afbeeldingen', 'og', 'manifest.json'), 'utf-8'),
)
// Wat Cloudflare in de HTML zou kunnen zetten als zijn instellingen voor het domein aan staan (controleerLivegangPagina)
const CLOUDFLARE_INGREEP = [
  'cdn-cgi/l/email-protection',
  '[email protected]',
  'email-decode',
  'beacon.min.js',
  'cloudflareinsights',
]
const paginaHtml = {}
const lijst = [...paginas(uitvoer)]
if (lijst.length < 15)
  fouten.push(`Er zijn maar ${lijst.length} pagina's gebouwd, verwacht minstens 15`)

for (const pad of lijst) {
  const route = '/' + relative(uitvoer, pad).replace(/index\.html$/, '')
  const fout = (tekst) => fouten.push(`${route}: ${tekst}`)
  const html = readFileSync(pad, 'utf-8')
  const tags = metaTags(html)

  // Canonical: absoluut, op het echte domein, met slash aan het eind
  const canonical = html.match(/<link rel="canonical" href="([^"]*)"/)?.[1]
  if (canonical !== `${SITE}${route}`) fout(`canonical is ${canonical}, verwacht ${SITE}${route}`)
  if (meta(tags, 'og:url') !== `${SITE}${route}`) fout(`og:url is ${meta(tags, 'og:url')}`)

  // Deelafbeelding: JPEG van 1200 x 630 op het echte domein, met alt, en dezelfde voor Twitter
  const ogImage = meta(tags, 'og:image')
  if (!ogImage?.startsWith(`${SITE}/afbeeldingen/og/`) || !ogImage.endsWith('.jpg')) {
    fout(`og:image is ${ogImage}, verwacht ${SITE}/afbeeldingen/og/<naam>.jpg`)
  } else {
    const bestandPad = join(uitvoer, ogImage.slice(SITE.length))
    if (!existsSync(bestandPad)) fout(`og:image bestaat niet in de bouw: ${ogImage}`)
    else if (statSync(bestandPad).size > 150_000) fout(`${ogImage} is groter dan 150 KB`)
  }
  // De afbeelding staat in het manifest, en de alt bevat de tekst die op de afbeelding staat
  const naam = ogImage?.match(/\/afbeeldingen\/og\/([^/]+)\.jpg$/)?.[1]
  if (naam) {
    const regel = manifest[naam]
    if (!regel) fout(`${naam}.jpg staat niet in het manifest (pnpm og)`)
    else if (!meta(tags, 'og:image:alt')?.toLowerCase().includes(regel.titel.toLowerCase()))
      fout(`og:image:alt bevat de tekst op de afbeelding niet: "${regel.titel}"`)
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

  // Koppen en links, en de pagina bewaren voor de controle van vorig en volgend nummer
  controleerKoppenEnLinks(route, html, fout)
  paginaHtml[route] = html

  // De homepage heeft zijn eigen afbeelding (home.jpg: logo en de regel van de home)
  if (route === '/') {
    if (!ogImage?.endsWith('/afbeeldingen/og/home.jpg'))
      fout(`de deelafbeelding van de homepage moet home.jpg zijn, niet ${ogImage}`)
    controleerHero(html, fout)
  }
  controleerLettertype(html, fout)
  controleerJsonLd(route, html, fout)
  controleerNieuwsbriefStrook(html, fout)
  controleerLivegangPagina(route, html, tags, fout)
}

// De controles die bij de livegang op het echte domein horen, op elke pagina: Cloudflare mag geen e-mailadres herschrijven
// of scripts toevoegen (dat kan zijn 'Email Address Obfuscation' of Web Analytics), de pagina is indexeerbaar (geen noindex,
// dat hoort alleen op workers.dev en previews via _headers), en de homepage draagt de verificatie van Search Console.
function controleerLivegangPagina(route, html, tags, fout) {
  for (const merk of CLOUDFLARE_INGREEP)
    if (html.includes(merk))
      fout(`de HTML bevat '${merk}' (Cloudflare mag niets herschrijven of toevoegen)`)
  const robots = meta(tags, 'robots') ?? ''
  if (/noindex/i.test(robots))
    fout(`de pagina heeft noindex (robots: ${robots}); dat hoort alleen op workers.dev`)
  if (route === '/' && !/^[\w-]{30,60}$/.test(meta(tags, 'google-site-verification') ?? ''))
    fout('de homepage mist de verificatie van Google Search Console (google-site-verification)')
}

// Het bestand public/_headers: 'noindex' hoort alleen bij de regel voor workers.dev (testadres en previews), nooit bij een
// regel die ook het echte domein raakt (zoals '/*').
function controleerHeaders(fout) {
  const tekst = readFileSync(join(uitvoer, '_headers'), 'utf-8').split('\n')
  let regel = null
  for (const l of tekst) {
    if (!l.trim() || l.trim().startsWith('#')) continue
    if (!/^\s/.test(l)) regel = l.trim()
    else if (/x-robots-tag\s*:/i.test(l)) {
      if (!regel?.match(/^https:\/\/[^/]*workers\.dev\//))
        fout(`_headers: X-Robots-Tag bij de regel '${regel}': dit hoort alleen bij workers.dev`)
      else if (!/noindex/i.test(l))
        fout(`_headers: de regel voor workers.dev moet noindex zijn: '${l.trim()}'`)
    }
  }
  if (!tekst.some((l) => /^https:\/\/:version\.:subdomain\.workers\.dev\/\*$/.test(l.trim())))
    fout('_headers: de regel met noindex voor workers.dev ontbreekt')
}

// Het bestand public/_redirects: alleen paden (geen hostnaam, geen querystring), 301 of 308, elk doel bestaat in de bouw,
// geen dubbele bron en geen doel dat zelf weer een bron is (geen lus).
function controleerOmleidingen(fout) {
  const regels = readFileSync(join(uitvoer, '_redirects'), 'utf-8')
    .split('\n')
    .map((l, i) => [l.trim(), i + 1])
    .filter(([l]) => l && !l.startsWith('#'))
  const bronnen = new Map()
  if (regels.length > 2000) fout(`_redirects: ${regels.length} regels, het maximum is 2000`)
  for (const [l, nr] of regels) {
    const d = l.split(/\s+/)
    const w = `_redirects regel ${nr} (${l})`
    if (d.length !== 3) {
      fout(`${w}: verwacht 'bron doel code'`)
      continue
    }
    const [bron, doel, code] = d
    if (!['301', '308'].includes(code)) fout(`${w}: de code is ${code}, verwacht 301`)
    if (!bron.startsWith('/') || /[?:*]/.test(bron) || bron.includes('//'))
      fout(`${w}: de bron moet een pad zijn (geen hostnaam, querystring of joker)`)
    if (!doel.startsWith('/') || /[?:*]/.test(doel))
      fout(`${w}: het doel moet een pad zijn op deze site`)
    if (bronnen.has(bron)) fout(`${w}: dezelfde bron staat al op regel ${bronnen.get(bron)}`)
    bronnen.set(bron, nr)
  }
  for (const [l, nr] of regels) {
    const [, doel] = l.split(/\s+/)
    if (!doel) continue
    const pad = join(uitvoer, doel)
    const bestaat = doel.endsWith('/')
      ? existsSync(join(pad, 'index.html'))
      : existsSync(pad) && statSync(pad).isFile()
    if (!bestaat) fout(`_redirects regel ${nr} (${l}): het doel bestaat niet in de bouw`)
    if (bronnen.has(doel))
      fout(`_redirects regel ${nr} (${l}): het doel is zelf een bron (een lus)`)
  }
}

// De strook 'Nieuwsbrief' bovenin de voet staat op elke pagina: een h2 als naam van het formulier, voornaam en achternaam
// (beide optioneel, met 'optioneel' in het label) en het e-mailadres (verplicht), de verborgen val, de regel zonder
// JavaScript met het e-mailadres, en 'optioneel' hoort bij de naam van het veld (geen placeholder).
function controleerNieuwsbriefStrook(html, fout) {
  const voet = html.match(/<footer[\s\S]*<\/footer>/)?.[0] ?? ''
  if (!/<h2 id="voet-nieuwsbrief"[^>]*>Nieuwsbrief<\/h2>/.test(voet))
    return fout('de voet mist de kop Nieuwsbrief')
  const form = voet.match(/<form[^>]*action="\/api\/nieuwsbrief"[^>]*>[\s\S]*?<\/form>/)?.[0]
  if (!form) return fout('de voet mist het aanmeldformulier voor de nieuwsbrief')
  if (!/aria-labelledby="voet-nieuwsbrief"/.test(form))
    fout('het aanmeldformulier heeft de kop niet als naam')
  for (const [naam, auto] of [
    ['voornaam', 'given-name'],
    ['achternaam', 'family-name'],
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

function controleerJsonLd(route, html, fout) {
  const blokken = [
    ...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g),
  ].map((m) => m[1])
  if (!blokken.length) return fout('geen JSON-LD')
  const nodes = []
  for (const tekst of blokken) {
    try {
      const d = JSON.parse(tekst)
      nodes.push(...(d['@graph'] ?? [d]))
    } catch (e) {
      return fout(`JSON-LD is geen geldige JSON (${e.message})`)
    }
  }
  const typen = (n) => [].concat(n['@type'])
  const van = (t) => nodes.filter((n) => typen(n).includes(t))
  const ids = nodes.map((n) => n['@id']).filter(Boolean)
  if (new Set(ids).size !== ids.length) fout("JSON-LD heeft dubbele @id's")
  if (van('WebSite').length !== 1) fout('JSON-LD moet precies één WebSite hebben')
  if (van('WebPage').length !== 1) fout('JSON-LD moet precies één WebPage hebben')
  if (van('VideoObject').length)
    fout('VideoObject hoort er niet in (uploadDate is nog niet bevestigd)')
  const personen = van('Person')
  if (personen.length !== 1 || personen[0].name !== 'Mariëlle Madern')
    fout('JSON-LD moet één Person "Mariëlle Madern" hebben')
  else if ((personen[0].sameAs ?? []).length !== aantalKanalen)
    fout(
      `Person.sameAs heeft ${(personen[0].sameAs ?? []).length} kanalen, verwacht ${aantalKanalen}`,
    )
  const sleutels = (o) =>
    o && typeof o === 'object' ? Object.entries(o).flatMap(([k, v]) => [k, ...sleutels(v)]) : []
  for (const k of sleutels(nodes))
    if (VERBODEN.includes(k)) fout(`JSON-LD bevat ${k}, dat hoort er niet in`)

  const nummer = route.match(/^\/over-de-muziek\/([^/]+)\/$/)?.[1]
  if (nummer) {
    const [n] = van('MusicRecording')
    if (!n) return fout('nummerpagina heeft geen MusicRecording')
    if (n.url !== `${SITE}${route}`) fout(`MusicRecording.url is ${n.url}`)
    if (!/^PT\d+M\d{1,2}S$/.test(n.duration ?? '')) fout(`MusicRecording.duration is ${n.duration}`)
    if (n.byArtist?.['@id'] !== `${SITE}/#identity`)
      fout('MusicRecording.byArtist verwijst niet naar de Person')
    if (!!n.inAlbum !== ep.nummers.includes(nummer))
      fout('MusicRecording.inAlbum klopt niet met de EP in content/uitgaven')
    const [b] = van('BreadcrumbList')
    if (b?.itemListElement?.length !== 3) fout('nummerpagina heeft geen kruimelpad van 3 stappen')
    if ('lyrics' in n || 'datePublished' in n || 'recordingOf' in n)
      fout('lyrics, datePublished en recordingOf horen er niet in (nog niet bevestigd)')
  }
  if (route === '/bestel-de-ep/') {
    const [a] = van('MusicAlbum')
    if (!a) fout('geen MusicAlbum')
    else if (a.numTracks !== ep.nummers.length || a.track?.length !== ep.nummers.length)
      fout(
        `MusicAlbum: numTracks ${a.numTracks}, ${a.track?.length} tracks, maar de EP in content/uitgaven heeft er ${ep.nummers.length}`,
      )
    if (van('Product').length || van('Offer').length)
      fout('Product en Offer horen er niet in (geen webshop)')
  }
  if (route === '/over-de-muziek/') {
    const [l] = van('ItemList')
    if (l?.itemListElement?.length !== verwachtAantalNummers)
      fout(
        `ItemList heeft ${l?.itemListElement?.length} nummers, EP en singles samen hebben er ${verwachtAantalNummers}`,
      )
  }
  if (route === '/contact/' && !van('ContactPage').length) fout('geen ContactPage')
  if (route === '/over-mij/' && !van('AboutPage').length) fout('geen AboutPage')
  // [home-json-ld] De homepage toont het uitgelichte nummer en de lijst met nummers; de JSON-LD volgt dat
  if (route === '/') {
    const lijst = van('ItemList')[0]
    const verwacht = (home.videolijst ?? []).length
    if (lijst?.itemListElement?.length !== verwacht)
      fout(
        `ItemList heeft ${lijst?.itemListElement?.length} nummers, de videolijst in content/home.yml heeft er ${verwacht}`,
      )
    if (
      home.uitgelicht &&
      !van('MusicRecording').some((n) => n.url === `${SITE}/over-de-muziek/${home.uitgelicht}/`)
    )
      fout(`het uitgelichte nummer ${home.uitgelicht} ontbreekt als MusicRecording`)
  }
}

// Snelheid: het stylesheet van Adobe Fonts blokkeert de eerste weergave niet
function controleerLettertype(html, fout) {
  // Eerst de <noscript>-blokken weghalen: daar staat de gewone (blokkerende) link bewust, voor wie geen JavaScript heeft
  const zonderNoscript = html.replace(/<noscript>[\s\S]*?<\/noscript>/g, '')
  const kit = [...zonderNoscript.matchAll(/<link[^>]*bxn6xtn\.css[^>]*>/g)].map((m) => m[0])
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

// [hero-poster] De hero heeft een poster die direct in de pagina staat (stilstaand beeld uit de video)
function controleerHero(html, fout) {
  const poster = html.match(/<img[^>]*hero__poster[^>]*>/)?.[0]
  if (!poster) return fout('de hero heeft geen poster (<img class="hero__poster">)')
  if (!/fetchpriority="high"/.test(poster) || /loading="lazy"/.test(poster))
    fout('de poster moet fetchpriority=high hebben en niet lazy zijn')
  if (!/width="\d+"/.test(poster) || !/height="\d+"/.test(poster))
    fout('de poster heeft width en height nodig (geen verspringing)')
  const src = poster.match(/\ssrc="([^"]+)"/)?.[1]
  if (!src || !existsSync(join(uitvoer, src)))
    fout(`het poster-bestand bestaat niet in de bouw: ${src}`)
  // Elk bestand in de srcset bestaat, en het kleinste is minstens 576 px breed. De poster vult in de hero minstens
  // 533 css-pixels; een kleiner bestand (384 px) liet de browser op een scherm van 1x de video als LCP kiezen (6 s).
  const kandidaten = [
    ...(poster.match(/\ssrcset="([^"]+)"/)?.[1] ?? '').matchAll(/(\S+)\s+(\d+)w/g),
  ]
  if (kandidaten.length === 0) fout('de poster heeft geen srcset met breedtes (w)')
  for (const [, pad] of kandidaten)
    if (!existsSync(join(uitvoer, pad)))
      fout(`een poster in de srcset bestaat niet in de bouw: ${pad}`)
  const kleinste = Math.min(...kandidaten.map((k) => Number(k[2])))
  if (kleinste < 576)
    fout(
      `het kleinste poster-bestand in de srcset is ${kleinste} px breed, het moet minstens 576 px zijn`,
    )
  // Tot 767 px breed is er een <source> met hoogstens poster-768 (op elke schermdichtheid), en minstens 576 px
  const bron = html.match(/<source[^>]*media="\(max-width: 767px\)"[^>]*srcset="([^"]+)"/)?.[1]
  if (!bron)
    fout('de poster mist de <source> voor schermen tot 767 px (hoogstens poster-768, ook op 3x)')
  else {
    if (!existsSync(join(uitvoer, bron)))
      fout(`de poster voor schermen tot 767 px bestaat niet in de bouw: ${bron}`)
    const breedte = Number(bron.match(/-(\d+)\.webp$/)?.[1])
    if (!(breedte >= 576 && breedte <= 768))
      fout(
        `de poster voor schermen tot 767 px is ${breedte} px breed, het moet tussen 576 en 768 px zijn`,
      )
  }
}

// Koppen en links: één h1, geen kopniveau overslaan, en de nummerpagina's hebben links in de inhoud
function controleerKoppenEnLinks(route, html, fout) {
  const hoofd = html.match(/<main[\s\S]*<\/main>/)?.[0] ?? ''
  const koppen = [...html.matchAll(/<h([1-6])[\s>]/g)].map((m) => Number(m[1]))
  const aantalH1 = koppen.filter((k) => k === 1).length
  if (aantalH1 !== 1) fout(`${aantalH1} h1's, verwacht precies 1`)
  koppen.forEach((k, i) => {
    if (i > 0 && k > koppen[i - 1] + 1) fout(`kopniveau springt van h${koppen[i - 1]} naar h${k}`)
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
    // Het contactformulier: de velden zijn er, het e-mailadres staat zichtbaar als alternatief (in de inleiding en in
    // de regel zonder JavaScript), en de groep met boekingsvelden staat er pas als 'Boeking' is gekozen
    if (!/<form[^>]*action="\/api\/contact"/.test(hoofd)) fout('het contactformulier ontbreekt')
    for (const naam of ['naam', 'email', 'bericht', 'website'])
      if (!new RegExp(`name="${naam}"`).test(hoofd))
        fout(`het contactformulier mist het veld ${naam}`)
    const vraag = hoofd.match(/<input[^>]*name="onderwerp"[^>]*value="vraag"[^>]*>/)?.[0] ?? ''
    if (!/\schecked[\s>]/.test(vraag)) fout('"Algemene vraag" moet standaard gekozen zijn')
    if (!hoofd.includes('href="mailto:hallo@mariellemadern.nl"'))
      fout('het e-mailadres staat niet als link op de contactpagina')
    if (!/<noscript[^>]*>[^<]*hallo@mariellemadern\.nl/.test(hoofd))
      fout('de regel zonder JavaScript met het e-mailadres ontbreekt')
    if (/name="datumtijd"/.test(hoofd))
      fout('de boekingsvelden horen er pas te staan als Boeking is gekozen')
  }
  if (route === '/over-de-muziek/') {
    // Elke link naar een nummer heeft een naam: linktekst, alt-tekst van de afbeelding of aria-label
    for (const [, tag, binnen] of hoofd.matchAll(
      /<a ([^>]*href="\/over-de-muziek\/[^"/]+\/"[^>]*)>([\s\S]*?)<\/a>/g,
    )) {
      const tekst = binnen.replace(/<[^>]+>/g, '').trim()
      const alt = binnen.match(/\salt="([^"]+)"/)?.[1]
      const label = tag.match(/aria-label="([^"]+)"/)?.[1]
      if (!tekst && !alt && !label)
        fout(`een link naar een nummer heeft geen naam (${tag.slice(0, 60)})`)
    }
  }
}

// De vorige- en volgende-links op elke nummerpagina volgen de volgorde van de covers op Over de muziek
function controleerNummerVolgorde(pagina, fout) {
  const overzicht = pagina['/over-de-muziek/']?.match(/<main[\s\S]*<\/main>/)?.[0] ?? ''
  const volgorde = [...overzicht.matchAll(/<a [^>]*href="(\/over-de-muziek\/[^"/]+\/)"/g)].map(
    (m) => m[1],
  )
  if (!volgorde.length) return fout('/over-de-muziek/: geen covers gevonden')
  volgorde.forEach((pad, i) => {
    const hoofd = pagina[pad]?.match(/<main[\s\S]*<\/main>/)?.[0] ?? ''
    const rel = (soort) =>
      [...hoofd.matchAll(/<a ([^>]*)>/g)]
        .map((m) => m[1])
        .find((a) => new RegExp(`rel="${soort}"`).test(a))
        ?.match(/href="([^"]+)"/)?.[1]
    if (rel('prev') !== volgorde[i - 1])
      fout(`${pad}: vorige is ${rel('prev')}, verwacht ${volgorde[i - 1]}`)
    if (rel('next') !== volgorde[i + 1])
      fout(`${pad}: volgende is ${rel('next')}, verwacht ${volgorde[i + 1]}`)
  })
}

// Privacy: een hoes mag alleen als deelafbeelding als het nummer op de toegestane lijst staat
for (const [naam, m] of Object.entries(manifest)) {
  const mag = naam === 'bestel-de-ep' ? toegestaan.ep === true : toegestaan.nummers.includes(naam)
  if (m.hoes && !mag)
    fouten.push(
      `${naam}.jpg gebruikt een hoes die niet op de toegestane lijst staat (scripts/deelafbeeldingen-toegestaan.json)`,
    )
}

controleerHeaders((t) => fouten.push(t))
controleerOmleidingen((t) => fouten.push(t))
controleerNummerVolgorde(paginaHtml, (t) => fouten.push(t))

// De afbeeldingen zelf: 1200 x 630, JPEG
for (const f of readdirSync(join(uitvoer, 'afbeeldingen', 'og')).filter((f) =>
  f.endsWith('.jpg'),
)) {
  const m = await sharp(join(uitvoer, 'afbeeldingen', 'og', f)).metadata()
  if (m.width !== 1200 || m.height !== 630 || m.format !== 'jpeg')
    fouten.push(`afbeeldingen/og/${f} is ${m.width}x${m.height} ${m.format}`)
}

// 404.html (de pagina die Cloudflare toont bij een onbekend adres): een titel en een kop in de HTML zelf
const nietGevonden = readFileSync(join(uitvoer, '404.html'), 'utf-8')
if (!/<title>[^<]+<\/title>/.test(nietGevonden)) fouten.push('404.html heeft geen <title>')
if (!/<h1[^>]*>[^<]+<\/h1>/.test(nietGevonden)) fouten.push('404.html heeft geen <h1>')

// [meten] Google Analytics 4 laadt alleen na 'Accepteren' (app/plugins/meten.client.ts, app/meten/ga.ts). Er mag dus niets van
// Google in de gebouwde HTML staan (geen script, geen preconnect of preload, geen meetid), de naam van de Google-host staat in
// precies één chunk die niet vooraf wordt geladen, en het hoofdbestand (entry) bevat hem niet.
function controleerMeten(fout) {
  const METEN_ID = 'G-BGT61CLPN3'
  const htmlBestanden = [...paginas(uitvoer), join(uitvoer, '404.html')]
  const htmlPerBestand = htmlBestanden.map((f) => [relative(uitvoer, f), readFileSync(f, 'utf-8')])
  for (const [naam, html] of htmlPerBestand) {
    const gevonden = html.match(
      /googletagmanager|google-analytics|analytics\.google|gtag\(|G-[A-Z0-9]{10}/,
    )
    if (gevonden)
      fout(
        `${naam}: de HTML bevat '${gevonden[0]}' (Google Analytics laadt alleen na toestemming, in de browser)`,
      )
  }
  const js = readdirSync(join(uitvoer, '_nuxt'))
    .filter((f) => f.endsWith('.js'))
    .map((f) => [f, readFileSync(join(uitvoer, '_nuxt', f), 'utf-8')])
  const metHost = js.filter(([, tekst]) => tekst.includes('googletagmanager.com')).map(([f]) => f)
  if (metHost.length !== 1)
    return fout(
      `'googletagmanager.com' staat in ${metHost.length} bestanden in _nuxt, verwacht precies 1 (app/meten/ga.ts)`,
    )
  const chunk = metHost[0]
  if (!js.some(([, tekst]) => tekst.includes(METEN_ID)))
    fout(`het meetid ${METEN_ID} staat niet in de bouw (of is veranderd)`)
  if (!js.find(([f]) => f === chunk)[1].includes('gtag/js?id='))
    fout(`${chunk} laadt gtag.js niet meer op de verwachte manier`)
  for (const [naam, html] of htmlPerBestand) {
    if (html.includes(chunk))
      fout(`${naam}: de GA4-chunk ${chunk} wordt vanuit de HTML geladen of voorgeladen`)
    for (const [, scriptSrc] of html.matchAll(/<script[^>]*\ssrc="\/_nuxt\/([^"]+)"/g)) {
      const entry = js.find(([f]) => f === scriptSrc)
      if (entry?.[1].includes('googletagmanager.com'))
        fout(
          `${naam}: het hoofdbestand ${scriptSrc} bevat 'googletagmanager.com' (hoort alleen in de chunk van app/meten/ga.ts)`,
        )
    }
  }
}

controleerMeten((t) => fouten.push(t))

// [cookiekaart] De cookiebanner en 'Cookie-instellingen' (CookieKaart.vue) bestaan alleen in de browser: niet in de HTML en hun
// chunk wordt niet vooraf geladen. De knop 'Cookie-instellingen' staat wel op elke pagina in de voet, verborgen zonder
// JavaScript. En de privacytekst klopt met de meting (de oude zinnen over 'geen cookies' en 'geen bezoekcijfers' zijn weg).
function controleerCookiekaart(fout) {
  const htmlPerBestand = [...paginas(uitvoer), join(uitvoer, '404.html')].map((f) => [
    relative(uitvoer, f),
    readFileSync(f, 'utf-8'),
  ])
  const kaartChunks = readdirSync(join(uitvoer, '_nuxt'))
    .filter((f) => f.endsWith('.js'))
    .filter((f) =>
      readFileSync(join(uitvoer, '_nuxt', f), 'utf-8').includes(
        'Mag ik meten hoe de site wordt bekeken',
      ),
    )
  if (kaartChunks.length !== 1)
    fout(
      `de tekst van de cookiebanner staat in ${kaartChunks.length} bestanden in _nuxt, verwacht precies 1`,
    )
  for (const [naam, html] of htmlPerBestand) {
    if (/class="cookie[ "]|cookie__kop|Mag ik meten hoe de site wordt bekeken/.test(html))
      fout(`${naam}: de cookiekaart staat in de HTML (hij hoort alleen in de browser te bestaan)`)
    if (kaartChunks[0] && html.includes(kaartChunks[0]))
      fout(`${naam}: de chunk van de cookiekaart wordt vanuit de HTML geladen of vooraf opgehaald`)
    // (404.html is een leeg schil zonder voet; de foutpagina met de voet komt in de browser)
    if (naam === '404.html') continue
    const knop = html.match(/<button[^>]*id="cookie-instellingen-knop"[^>]*>/)?.[0]
    if (!knop) fout(`${naam}: de knop 'Cookie-instellingen' ontbreekt in de voet`)
    else if (!/\shidden(=|\s|>)/.test(knop))
      fout(`${naam}: de knop 'Cookie-instellingen' moet zonder JavaScript verborgen zijn (hidden)`)
  }
  const privacy = htmlPerBestand.find(([naam]) => naam === 'privacy/index.html')?.[1] ?? ''
  for (const oud of ['verzamel ik geen bezoekcijfers', 'plaatst geen cookies voor statistieken'])
    if (privacy.includes(oud))
      fout(`privacy/index.html: bevat nog de zin '${oud}', die niet meer klopt`)
  if (!privacy.includes('Google Analytics'))
    fout('privacy/index.html: noemt Google Analytics niet (de meting staat aan)')
}
controleerCookiekaart((t) => fouten.push(t))

if (fouten.length) {
  console.error(`Uitvoer: ${fouten.length} fout(en)\n` + fouten.map((f) => `  - ${f}`).join('\n'))
  process.exit(1)
}
console.log(`Uitvoer: alles in orde (${lijst.length} pagina's).`)
