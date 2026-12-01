import { channels } from './app/data/channels'

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },

  modules: ['@nuxt/content', '@nuxtjs/seo', '@nuxt/image', '@nuxt/eslint'],

  css: ['~/assets/css/tokens.css', '~/assets/css/base.css', '~/assets/css/form.css'],

  app: {
    head: {
      htmlAttrs: { lang: 'nl' },
      // Adobe Fonts-kit (besluit 2026-11-05). Preconnect scheelt tijd bij het laden van het lettertype.
      // Het stylesheet van Adobe zelf staat in app/app.vue: het laadt niet-blokkerend en moet door Nuxt bijgehouden
      // worden (zie daar). Zonder JavaScript laadt het gewoon via <noscript>.
      // De verificatie van Google Search Console voor mariellemadern.nl: dezelfde tag als op de oude WordPress-site, zodat
      // de eigenschap na de livegang geverifieerd blijft (geen geheim: de tag staat openbaar in de pagina; seo/livegang-seo.md, 2.4)
      meta: [
        {
          name: 'google-site-verification',
          content: 'DZYIZ4KS-oyH5WydMV3mYD9e5GJ41W562KUXe2NCWag',
        },
      ],
      link: [
        { rel: 'preconnect', href: 'https://use.typekit.net', crossorigin: 'anonymous' },
        { rel: 'preconnect', href: 'https://p.typekit.net', crossorigin: 'anonymous' },
        { rel: 'icon', type: 'image/webp', href: '/favicon.webp' },
      ],
      noscript: [
        { innerHTML: '<link rel="stylesheet" href="https://use.typekit.net/bxn6xtn.css">' },
      ],
    },
  },

  // Gegevens voor @nuxtjs/seo: canonieke URL's, sitemap, schema.org
  site: {
    url: 'https://mariellemadern.nl',
    name: 'Mariëlle Madern',
    description:
      'Nederlandstalige christelijke aanbiddingsmuziek van Mariëlle Madern, door oprechte en authentieke aanbidding.',
    // Met regio, zodat ook og:locale (nl_NL) wordt gezet
    defaultLocale: 'nl-NL',
    // De huidige URL's eindigen op een slash en dat blijft zo (besluit 2026-11-05)
    trailingSlash: true,
  },

  // Schema.org: wie er achter de site zit. Alleen naam, adres van de site en de kanalen; geen persoonlijke
  // gegevens (leeftijd, gezin) en geen foto zolang de eigenaar die niet heeft gekozen.
  schemaOrg: {
    identity: {
      type: 'Person',
      name: 'Mariëlle Madern',
      sameAs: channels.map((k) => k.link),
    },
  },

  content: {
    // Tijdens het bouwen gebruikt Content SQLite. De ingebouwde node:sqlite (Node 22.5 of nieuwer)
    // scheelt een extra pakket met een native onderdeel.
    experimental: { sqliteConnector: 'native' },
  },

  // Deelafbeeldingen maken we later (fase 6), eerst zonder
  ogImage: { enabled: false },

  image: {
    // Eigen provider: verwijst naar vooraf gemaakte bestanden (scripts/images.mjs).
    provider: 'static',
    providers: {
      static: { provider: '~/providers/static' },
    },
  },

  hooks: {
    // Het bladmuziekformulier en het contactformulier zijn aparte stukjes code (Lazy-componenten) die alleen op een
    // pagina mét formulier worden geladen. Zonder dit zet Nuxt er op elke nummerpagina (of vaste pagina) een prefetch
    // voor, en dan downloadt de browser ze toch op pagina's zonder formulier. Ook het gedeelde stukje dat alleen de
    // twee formulieren gebruiken (melding en Turnstile-loader) hoort erbij: het heeft een eigen sleutel in het manifest.
    'build:manifest': (manifest) => {
      // De formulieren en alles wat alleen zij gebruiken (de gedeelde stukjes, zoals de melding en het laden van
      // Turnstile) krijgen geen prefetch of preload. Hetzelfde geldt voor het laden van Google Analytics
      // (app/analytics/ga.ts): dat komt pas na 'Accepteren' en hoort niet vooraf in de HTML van elke pagina. Idem de cookiekaart zelf
      // (CookieKaart.vue): CookieBeheer haalt hem alleen op als hij nodig is (geen keuze, of 'Cookie-instellingen' geopend).
      const form = (k: string) =>
        k.includes('SheetMusicForm') ||
        k.includes('ContactForm') ||
        k.includes('NewsletterForm') ||
        k.includes('analytics/ga') ||
        k.includes('CookieCard')
      const importedBy: Record<string, Set<string>> = {}
      for (const [k, v] of Object.entries(manifest))
        for (const i of [...(v.imports ?? []), ...(v.dynamicImports ?? [])])
          (importedBy[i] ??= new Set()).add(k)
      const allAnd = new Set(Object.keys(manifest).filter(form))
      let next = true
      while (next) {
        next = false
        for (const k of Object.keys(manifest)) {
          if (allAnd.has(k) || !importedBy[k]) continue
          if ([...importedBy[k]].every((d) => allAnd.has(d))) {
            allAnd.add(k)
            next = true
          }
        }
      }
      // Hun opmaak (css) idem, tenzij een ander stukje diezelfde css ook gebruikt. Het manifest heeft elk css-bestand
      // onder twee sleutels: de naam zelf en dezelfde naam met een liggend streepje ervoor.
      const elsewhere = new Set(
        Object.entries(manifest).flatMap(([k, v]) => (allAnd.has(k) ? [] : (v.css ?? []))),
      )
      const style = [...allAnd]
        .flatMap((k) => manifest[k]!.css ?? [])
        .filter((c) => !elsewhere.has(c))
      for (const k of [...allAnd, ...style, ...style.map((c) => `_${c}`)]) {
        if (!manifest[k]) continue
        manifest[k].prefetch = false
        manifest[k].preload = false
      }
    },
  },

  runtimeConfig: {
    public: {
      // Sitesleutel van de Turnstile-widget van de eigenaar (publiek, geen geheim; de geheime sleutel staat alleen
      // als secret TURNSTILE_SECRET in Cloudflare). Voor een proefbouw: NUXT_PUBLIC_TURNSTILE_SITEKEY.
      turnstileSitekey: '0x4AAAAAAGJIAhDl4maVZzwv',
      // Meten met Google Analytics 4, alleen na toestemming (app/plugins/analytics.client.ts). De schakelaar staat aan samen met de
      // banner (CookieKaart), de knop 'Cookie-instellingen' in de voet en de privacytekst (één merge-eenheid). Uit: de plugin
      // doet niets en de knop in de voet is er niet.
      // Voor een proefbouw: NUXT_PUBLIC_ANALYTICS_ENABLED=true en NUXT_PUBLIC_ANALYTICS_HOSTS=localhost.
      analyticsEnabled: true,
      // GA4 laadt alleen op deze hostnamen (exact, komma-gescheiden): het echte domein, nooit een preview of workers.dev
      analyticsHosts: 'mariellemadern.nl,www.mariellemadern.nl',
    },
  },

  // Niet gevraagd: llms.txt en Markdown-kopieën van elke pagina. Staat uit, kan later aan.
  aiReady: false,

  // Bewaart oude bestanden van eerdere versies voor bezoekers met een oude pagina. Bij statische
  // bestanden op Cloudflare is dat niet nodig, en het nam bestanden van testbouwen mee.
  skewProtection: false,

  // Alles wordt bij het bouwen vooraf gemaakt (`pnpm generate`) en als statische bestanden
  // uitgerold op Cloudflare. Er draait geen server en geen database (besluit fase 4).
  nitro: {
    // Altijd statisch, ook in de bouwomgeving van Cloudflare (Workers Builds). Zonder dit kiest Nitro
    // daar zelf het preset `cloudflare-module`, met een servermap, een D1-database, een doorverwijzing
    // naar een andere wrangler-config (`.wrangler/deploy/config.json`) en een aangepast `_headers`.
    preset: 'static',
    // 404.html is de pagina die Cloudflare toont bij een onbekend adres. Nuxt maakt die als leeg schil (de foutpagina
    // verschijnt pas na het laden van de scripts), zonder titel en zonder kop in de HTML. Hier komen een titel en een
    // korte tekst met kop in het schil; Nuxt vervangt ze bij het laden door de echte foutpagina (app/error.vue). De kale
    // versie krijgt wat ruimte (2rem boven, 1,25rem opzij, hoogstens 37,5rem breed) voor wie de scripts niet laadt.
    hooks: {
      'prerender:generate'(route) {
        if (route.route !== '/404.html' || typeof route.contents !== 'string') return
        route.contents = route.contents
          .replace('<head>', '<head><title>Pagina niet gevonden - Mariëlle Madern</title>')
          .replace(
            '<div id="__nuxt"></div>',
            '<div id="__nuxt"><main id="main-content" style="max-inline-size:37.5rem;margin-inline:auto;padding:2rem 1.25rem 0"><h1>Pagina niet gevonden</h1><p>Deze pagina bestaat niet (meer). Misschien is het adres veranderd of is er een typfout gemaakt.</p><p><a href="/">Naar de homepage</a></p></main></div>',
          )
      },
    },
    prerender: {
      crawlLinks: true,
      // /bestel-de-ep/ staat nergens in het menu en wordt dus niet vanzelf gevonden
      routes: ['/', '/bestel-de-ep/'],
    },
  },
})
