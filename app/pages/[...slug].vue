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
// Schema.org: Over mij is an AboutPage about Mariëlle, Contact a ContactPage
if (path === '/over-mij')
  useSchemaOrg([
    defineWebPage({ '@type': 'AboutPage', about: { '@id': `${useSiteConfig().url}/#identity` } }),
  ])
if (path === '/contact') useSchemaOrg([defineWebPage({ '@type': 'ContactPage' })])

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
        <!-- The contact form is under the introduction (design/contactformulier.md) -->
        <LazyContactForm v-if="path === '/contact'" class="form" />
      </div>
      <EpTracks v-if="pagina.path === '/bestel-de-ep'" />
    </div>
  </article>
</template>

<style scoped>
/* 32 px under the introduction */
.form {
  display: block;
  margin-block-start: 2rem;
}
</style>
