import { channels } from './app/data/channels'
import { NEW_TAB_REL, NEW_TAB_TARGET, NEW_TAB_TEXT } from './app/utils/external-link'
import { seo as seoTexts } from './app/texts-generated/seo'
import { site as siteTexts } from './app/texts-generated/site'

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },

  modules: ['@nuxt/content', '@nuxtjs/seo', '@nuxt/image', '@nuxt/eslint'],

  css: ['~/assets/css/tokens.css', '~/assets/css/base.css', '~/assets/css/form.css'],

  app: {
    head: {
      htmlAttrs: { lang: 'nl' },
      // Adobe Fonts kit (decision 2026-11-05). Preconnect saves time when loading the font.
      // The stylesheet of Adobe itself is in app/app.vue: it loads non-blocking and must be kept track of by Nuxt
      // (see there). Without JavaScript it simply loads via <noscript>.
      // The verification of Google Search Console for mariellemadern.nl: the same tag as on the old WordPress site, so that
      // the property stays verified after the go-live (not a secret: the tag is public in the page; seo/livegang-seo.md, 2.4)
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

  // Data for @nuxtjs/seo: canonical URLs, sitemap, schema.org
  site: {
    url: 'https://mariellemadern.nl',
    name: 'Mariëlle Madern',
    description: seoTexts.siteDescription,
    // With a region, so that og:locale (nl_NL) is set as well
    defaultLocale: 'nl-NL',
    // The current URLs end in a slash and that stays so (decision 2026-11-05)
    trailingSlash: true,
  },

  // Schema.org: who is behind the site. Only name, address of the site and the channels; no personal
  // data (age, family) and no photo as long as the owner has not chosen one.
  schemaOrg: {
    identity: {
      type: 'Person',
      name: 'Mariëlle Madern',
      sameAs: channels.map((k) => k.link),
    },
  },

  content: {
    // During the build Content uses SQLite. The built-in node:sqlite (Node 22.5 or newer)
    // saves an extra package with a native part.
    experimental: { sqliteConnector: 'native' },
    build: {
      markdown: {
        // The links in the running text of a page (the privacy statement): new tab, noopener noreferrer, the two links keep nofollow
        // (the default of the renderer), and a note for screen readers (visually hidden). The same words as the component
        // ExternalLink (app/utils/external-link.ts).
        rehypePlugins: {
          'rehype-external-links': {
            options: {
              target: NEW_TAB_TARGET,
              rel: ['nofollow', ...NEW_TAB_REL],
              content: {
                type: 'element',
                tagName: 'span',
                properties: { className: ['visually-hidden'] },
                children: [{ type: 'text', value: ` (${NEW_TAB_TEXT})` }],
              },
            },
          },
        },
      },
    },
  },

  // We make share images later (phase 6), first without
  ogImage: { enabled: false },

  image: {
    // Own provider: points to prebuilt files (scripts/images.mjs).
    provider: 'static',
    providers: {
      static: { provider: '~/providers/static' },
    },
  },

  hooks: {
    // The sheet music form and the contact form are separate pieces of code (Lazy components) that are only loaded on a
    // page with a form. Without this Nuxt puts a prefetch for them on every track page (or fixed page),
    // and then the browser downloads them anyway on pages without a form. The shared piece that only the
    // two forms use (message and Turnstile loader) belongs to it as well: it has its own key in the manifest.
    'build:manifest': (manifest) => {
      // The forms and everything that only they use (the shared pieces, such as the message and the loading of
      // Turnstile) get no prefetch or preload. The same goes for loading Google Analytics
      // (app/analytics/ga.ts): that only comes after 'Accepteren' and does not belong in the HTML of every page beforehand. Idem the cookie card itself
      // (CookieCard.vue): CookieManager only fetches it when it is needed (no choice, or 'Cookie-instellingen' opened).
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
      // Their style (css) likewise, unless another piece also uses the same css. The manifest has every css file
      // under two keys: the name itself and the same name with an underscore in front of it.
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
      // Site key of the Turnstile widget of the owner (public, not a secret; the secret key is only
      // the secret TURNSTILE_SECRET in Cloudflare). For a trial build: NUXT_PUBLIC_TURNSTILE_SITEKEY.
      turnstileSitekey: '0x4AAAAAAGJIAhDl4maVZzwv',
      // Measuring with Google Analytics 4, only after consent (app/plugins/analytics.client.ts). The switch is on together with the
      // banner (CookieCard), the button 'Cookie-instellingen' in the footer and the privacy text (one merge unit). Off: the plugin
      // does nothing and the button in the footer is not there.
      // For a trial build: NUXT_PUBLIC_ANALYTICS_ENABLED=true and NUXT_PUBLIC_ANALYTICS_HOSTS=localhost.
      analyticsEnabled: true,
      // GA4 only loads on these host names (exact, comma-separated): the real domain, never a preview or the test address
      analyticsHosts: 'mariellemadern.nl,www.mariellemadern.nl',
    },
  },

  // Not asked for: llms.txt and Markdown copies of every page. Off, can be turned on later.
  aiReady: false,

  // Keeps old files of earlier versions for visitors with an old page. With static
  // files on Cloudflare that is not needed, and it took files of test builds along.
  skewProtection: false,

  // Everything is made in advance at build time (`pnpm generate`) and rolled out as static files
  // on Cloudflare. No server and no database runs (decision phase 4).
  nitro: {
    // Always static, also in the build environment of Cloudflare (Workers Builds). Without this Nitro chooses
    // the preset `cloudflare-module` there by itself, with a server folder, a D1 database, a redirect
    // to another wrangler config (`.wrangler/deploy/config.json`) and an adapted `_headers`.
    preset: 'static',
    // 404.html is the page that Cloudflare shows for an unknown address. Nuxt makes it as an empty shell (the error page
    // only appears after the scripts have loaded), without a title and without a heading in the HTML. Here a title and a
    // short text with a heading come into the shell; Nuxt replaces them on loading with the real error page (app/error.vue). The bare
    // version gets some space (2rem above, 1.25rem at the sides, at most 37.5rem wide) for those whose scripts do not load.
    hooks: {
      'prerender:generate'(route) {
        if (route.route !== '/404.html' || typeof route.contents !== 'string') return
        route.contents = route.contents
          .replace('<head>', `<head><title>${siteTexts.errorPageTitle({ title: siteTexts.errorNotFoundTitle })}</title>`)
          .replace(
            '<div id="__nuxt"></div>',
            `<div id="__nuxt"><main id="main-content" style="max-inline-size:37.5rem;margin-inline:auto;padding:2rem 1.25rem 0"><h1>${siteTexts.errorNotFoundTitle}</h1><p>${siteTexts.errorNotFoundText}</p><p><a href="/">${siteTexts.errorHome}</a></p></main></div>`,
          )
      },
    },
    prerender: {
      crawlLinks: true,
      // /bestel-de-ep/ is nowhere in the menu and is therefore not found by itself
      routes: ['/', '/bestel-de-ep/'],
    },
  },
})
