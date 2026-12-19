import { defineCollection, defineContentConfig, z } from '@nuxt/content'
import { VIDEO_PUBLISHED } from './app/utils/track-video'

// See documenten/inhoud/contentmodel.md. The fields title and description are present by default in
// a page collection. Nuxt Content does not check these fields strictly itself: so use
// `pnpm check`, which runs on every build.
const image = z.object({
  src: z.string(),
  alt: z.string(),
})

const button = z.object({ text: z.string(), link: z.string() })

export default defineContentConfig({
  collections: {
    // Fixed pages: /over-mij/, /over-de-muziek/ (introduction), /contact/, /bestel-de-ep/, /privacy/
    pages: defineCollection({
      type: 'page',
      source: { include: 'pages/*.md', prefix: '/' },
      schema: z.object({
        seoTitle: z.string().max(60).optional(),
        // Color of the header bar at the top of the page
        color: z.enum(['sage', 'light-gold', 'blush']),
        // Title in the header bar if it differs from title. **text** becomes bold
        bannerTitle: z.string().optional(),
        // Handwriting line above the heading, and the heading itself
        accent: z.string(),
        heading: z.string().optional(),
        accentColor: z.enum(['gold', 'terracotta']).optional(),
        // Over de muziek: the EP part (heading and tracks come from releases/*.yml) and the singles part
        // (the tracks with release: single, in order, the newest first)
        epAccent: z.string().optional(),
        epLine: z.string().optional(),
        epButton: button.optional(),
        singlesAccent: z.string().optional(),
        singlesHeading: z.string().optional(),
        singlesLine: z.string().optional(),
        // Text in the middle of the page instead of on the left
        center: z.boolean().optional(),
        button: button.optional(),
        updated: z.date().optional(),
        // The details block on /contact/ (name, address, e-mail, chamber of commerce and VAT number) and the source of the JSON-LD there
        details: z
          .object({
            heading: z.string(),
            name: z.string(),
            street: z.string(),
            postalCode: z.string(),
            city: z.string(),
            country: z.string().length(2),
            email: z.string(),
            kvkLabel: z.string(),
            kvk: z.string(),
            vatLabel: z.string(),
            vat: z.string(),
          })
          .optional(),
      }),
    }),

    // One file per track: /over-de-muziek/{file name}/
    tracks: defineCollection({
      type: 'page',
      source: { include: 'tracks/*.md', prefix: '/over-de-muziek' },
      schema: z.object({
        release: z.enum(['ep', 'single']),
        order: z.number().int().positive(),
        // The day the track came out on Spotify. The home page and the footer list the tracks by this day, the newest first
        released: z.date(),
        duration: z.string().regex(/^\d{1,2}:\d{2}$/, 'Gebruik m:ss, bijvoorbeeld 3:47'),
        // One short line for the card on the home page
        cardLine: z.string(),
        // If `sheetMusic: true` is set, the track gets a form for sheet music by e-mail. The file
        // is private in R2 (sheet-music/<file name of the track>.pdf), never in this repo.
        sheetMusic: z.literal(true).optional(),
        cover: image,
        videoStill: z.string(),
        youtube: z.string().regex(/^[\w-]{11}$/, 'Alleen de video-ID van 11 tekens'),
        // The moment the video came out on YouTube, with the time zone (Dutch time), between quotes. The data for search engines
        // (VideoObject.uploadDate) uses it; it can differ from `released` (Spiegel: the video came weeks after the track)
        videoPublished: z
          .string()
          .regex(
            VIDEO_PUBLISHED,
            'Gebruik jjjj-mm-ddTuu:mm:ss+01:00, bijvoorbeeld "2025-06-18T00:00:50+02:00"',
          ),
        spotify: z.string().regex(/^[A-Za-z0-9]{22}$/, 'Alleen de track-ID van 22 tekens'),
        // The full Apple Music link to this track, with ?i= (it opens the track, not only the album). The form is checked by scripts/check.mjs
        appleMusic: z.string().url(),
        // A collaboration: the name of the second artist (the name only), for the data for search engines (byArtist)
        coArtist: z.string().optional(),
        original: z.object({ title: z.string(), artist: z.string() }).optional(),
        story: z.string(),
        special: z.string(),
        specialTitle: z.string().optional(),
        lyrics: z.string(),
      }),
    }),

    // The EP, with the order of the tracks and the price of the CD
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

    // Texts and order of the home page
    home: defineCollection({
      type: 'data',
      source: 'home.yml',
      schema: z.object({
        seoTitle: z.string().max(60),
        description: z.string(),
        heroLines: z.array(z.object({ text: z.string(), bold: z.boolean() })),
        kicker: z.string(),
        slogan: z.string(),
        // The line on the share image of the home page (scripts/og)
        shareImageLine: z.string(),
        intro: z.array(z.string()),
        introButton: button,
        videoKicker: z.string(),
        videoHeading: z.string(),
        videoList: z.array(z.string()),
        // The track that is in the large player on loading (file name, must be in videoList)
        featured: z.string(),
        // The text for the image of the featured track (the title is in the image itself), shown to a screen reader
        featuredImageAlt: z.string(),
        // Buttons and words at the featured track and the cards
        listenSpotify: z.string(),
        listenAppleMusic: z.string(),
        listenYoutube: z.string(),
        storyButton: z.string(),
        playButton: z.string(),
        durationWord: z.string(),
        // EP block: the price is in releases/*.yml, {prijs} in epPrice is replaced with it
        epAccent: z.string(),
        epLine: z.string(),
        epPrice: z.string(),
        epCoverAlt: z.string(),
        epButton: button,
        // Contact block
        contactHeading: z.string(),
        contactLine: z.string(),
        contactButton: button,
        // Order of the tracks in the footer
        footerList: z.array(z.string()),
        musicButton: button,
      }),
    }),
  },
})
