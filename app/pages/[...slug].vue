<script setup lang="ts">
// Fixed pages from content/pages: over-mij, contact (with the contact form), bestel-de-ep, privacy
const route = useRoute()
const path = route.path.replace(/\/$/, '') || '/'

const { data: pagina } = await useAsyncData(`page-${path}`, () =>
  queryCollection('pages').path(path).first(),
)

if (!pagina.value) {
  throw createError({ statusCode: 404, statusMessage: 'Pagina niet gevonden', fatal: true })
}

useSeoMeta({
  title: pagina.value.seoTitle ?? pagina.value.title,
  description: pagina.value.description,
})
// Every page has its own share image (scripts/og), with the title of the page
// Schema.org: Over mij is an AboutPage and a ProfilePage about Mariëlle (the page of the artist herself: mainEntity is the
// Person of the site, with nothing added to it), Contact a ContactPage
if (path === '/over-mij')
  useSchemaOrg([
    defineWebPage({
      '@type': ['ProfilePage', 'AboutPage'],
      about: { '@id': `${useSiteConfig().url}/#identity` },
      mainEntity: { '@id': `${useSiteConfig().url}/#identity` },
    }),
  ])
if (path === '/contact') {
  useSchemaOrg([
    defineWebPage({ '@type': 'ContactPage', mainEntity: { '@id': `${useSiteConfig().url}/#identity` } }),
  ])
  // The address and the numbers of the details block also go into the data for search engines (on this page only), from the same source
  const d = pagina.value.details
  if (d)
    useSchemaOrg([
      definePerson({
        '@id': `${useSiteConfig().url}/#identity`,
        name: d.name,
        address: {
          '@type': 'PostalAddress',
          streetAddress: d.street,
          postalCode: d.postalCode,
          addressLocality: d.city,
          addressCountry: d.country,
        },
        vatID: d.vat,
        identifier: { '@type': 'PropertyValue', propertyID: 'KvK', value: d.kvk },
      }),
    ])
}

usePageShareImage(path, pagina.value.title)
</script>

<template>
  <article v-if="pagina">
    <PageBanner :title="pagina.bannerTitle ?? pagina.title" :color="pagina.color" />
    <div class="section section--end">
      <div :class="['column', pagina.center && 'center']">
        <HeadingBlock
          :accent="pagina.accent"
          :heading="pagina.heading"
          :accent-color="pagina.accentColor"
        />
        <div class="text">
          <ContentRenderer :value="pagina" />
        </div>
        <p v-if="pagina.button">
          <a class="button" :href="pagina.button.link">{{ pagina.button.text }}</a>
        </p>
      </div>
      <template v-if="path === '/contact'">
        <!-- The contact form is under the introduction (design/contactformulier.md), a bit wider than the text column -->
        <div class="form-width">
          <LazyContactForm class="form" />
        </div>
        <!-- The details under the form card, back in the text column (design/contactgegevens.md) -->
        <div v-if="pagina.details" class="column">
          <ContactDetails :details="pagina.details" />
        </div>
      </template>
      <EpTracks v-if="pagina.path === '/bestel-de-ep'" />
    </div>
  </article>
</template>

<style scoped>
/* The form: 832 px, a bit wider than the text column of 600 px (the same width as the EP block on the home page); on a
   phone as wide as the column */
.form-width {
  inline-size: min(100% - 2.5rem, 52rem);
  margin-inline: auto;
}

/* 32 px under the introduction */
.form {
  display: block;
  margin-block-start: 2rem;
}
</style>
