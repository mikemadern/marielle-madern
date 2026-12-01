import { defineCollection, defineContentConfig, z } from '@nuxt/content'

// Zie documenten/inhoud/contentmodel.md. De velden title en description zijn standaard aanwezig in
// een pagina-collectie. Nuxt Content controleert deze velden zelf niet streng: gebruik daarom
// `pnpm check`, dat bij elke bouw draait.
const image = z.object({
  src: z.string(),
  alt: z.string(),
})

const button = z.object({ text: z.string(), link: z.string() })

export default defineContentConfig({
  collections: {
    // Vaste pagina's: /over-mij/, /over-de-muziek/ (inleiding), /contact/, /bestel-de-ep/, /privacy/
    pages: defineCollection({
      type: 'page',
      source: { include: 'pages/*.md', prefix: '/' },
      schema: z.object({
        seoTitle: z.string().max(60).optional(),
        // Kleur van de kopbalk bovenaan de pagina
        color: z.enum(['sage', 'light-gold', 'blush']),
        // Titel in de kopbalk als die afwijkt van title. **tekst** wordt vet
        bannerTitle: z.string().optional(),
        // Handschriftregel boven de kop, en de kop zelf
        accent: z.string(),
        heading: z.string().optional(),
        accentColor: z.enum(['gold', 'terracotta']).optional(),
        // Over de muziek: het EP-deel (kop en nummers komen uit uitgaven/*.yml) en het singles-deel
        // (de nummers met uitgave: single, op volgorde, de nieuwste eerst)
        epAccent: z.string().optional(),
        epLine: z.string().optional(),
        epButton: button.optional(),
        singlesAccent: z.string().optional(),
        singlesHeading: z.string().optional(),
        singlesLine: z.string().optional(),
        // Tekst midden op de pagina in plaats van links
        center: z.boolean().optional(),
        button: button.optional(),
        updated: z.date().optional(),
      }),
    }),

    // Eén bestand per nummer: /over-de-muziek/{bestandsnaam}/
    tracks: defineCollection({
      type: 'page',
      source: { include: 'tracks/*.md', prefix: '/over-de-muziek' },
      schema: z.object({
        release: z.enum(['ep', 'single']),
        order: z.number().int().positive(),
        duration: z.string().regex(/^\d{1,2}:\d{2}$/, 'Gebruik m:ss, bijvoorbeeld 3:47'),
        // Eén korte regel voor de kaart op de homepage
        cardLine: z.string(),
        // Staat er `bladmuziek: true`, dan krijgt het nummer een formulier voor bladmuziek per e-mail. Het bestand
        // staat privé in R2 (bladmuziek/<bestandsnaam van het nummer>.pdf), nooit in deze repo.
        sheetMusic: z.literal(true).optional(),
        released: z.date().optional(),
        cover: image,
        videoStill: z.string(),
        youtube: z.string().regex(/^[\w-]{11}$/, 'Alleen de video-ID van 11 tekens'),
        spotify: z.string().regex(/^[A-Za-z0-9]{22}$/, 'Alleen de track-ID van 22 tekens'),
        // De volledige Apple Music-link naar dit nummer (https://music.apple.com/...). Leeg: de knop gaat naar de artiestpagina
        appleMusic: z.string().url().optional(),
        original: z.object({ title: z.string(), artist: z.string() }).optional(),
        story: z.string(),
        special: z.string(),
        specialTitle: z.string().optional(),
        lyrics: z.string(),
      }),
    }),

    // De EP, met de volgorde van de nummers en de prijs van de CD
    releases: defineCollection({
      type: 'data',
      source: 'releases/*.yml',
      schema: z.object({
        title: z.string(),
        type: z.enum(['ep']),
        cover: z.string(),
        tracks: z.array(z.string()),
        extra: z.array(z.string()),
        extraText: z.string(),
        cdPrice: z.number(),
        shippingCosts: z.number(),
      }),
    }),

    // Teksten en volgorde van de homepage
    home: defineCollection({
      type: 'data',
      source: 'home.yml',
      schema: z.object({
        seoTitle: z.string().max(60),
        description: z.string(),
        heroLines: z.array(z.object({ text: z.string(), bold: z.boolean() })),
        kicker: z.string(),
        slogan: z.string(),
        // De regel op de deelafbeelding van de homepage (scripts/og)
        shareImageLine: z.string(),
        intro: z.array(z.string()),
        introButton: button,
        videoKicker: z.string(),
        videoHeading: z.string(),
        videoList: z.array(z.string()),
        // Het nummer dat bij het laden in de grote speler staat (bestandsnaam, moet in videolijst staan)
        featured: z.string(),
        featuredLine: z.string(),
        playerNote: z.string(),
        // Knoppen en woorden bij het uitgelichte nummer en de kaarten
        listenSpotify: z.string(),
        listenAppleMusic: z.string(),
        listenYoutube: z.string(),
        storyButton: z.string(),
        playButton: z.string(),
        durationWord: z.string(),
        // EP-blok: de prijs staat in uitgaven/*.yml, {prijs} in epPrijs wordt daarmee vervangen
        epAccent: z.string(),
        epLine: z.string(),
        epPrice: z.string(),
        epCoverAlt: z.string(),
        epButton: button,
        // Contactblok
        contactHeading: z.string(),
        contactLine: z.string(),
        contactButton: button,
        // Volgorde van de nummers in de voet
        footerList: z.array(z.string()),
        musicButton: button,
      }),
    }),
  },
})
