<script setup lang="ts">
// Vaste pagina's uit content/paginas: over-mij, contact (met het contactformulier), bestel-de-ep, privacy
const route = useRoute()
const path = route.path.replace(/\/$/, '') || '/'

const { data: pagina } = await useAsyncData(`pagina-${path}`, () =>
  queryCollection('paginas').path(path).first(),
)

if (!pagina.value) {
  throw createError({ statusCode: 404, statusMessage: 'Pagina niet gevonden', fatal: true })
}

useSeoMeta({
  title: pagina.value.seoTitel ?? pagina.value.title,
  description: pagina.value.description,
})
// Elke pagina heeft zijn eigen deelafbeelding (scripts/og), met de titel van de pagina
// Schema.org: Over mij is een AboutPage over Mariëlle, Contact een ContactPage
if (path === '/over-mij')
  useSchemaOrg([
    defineWebPage({ '@type': 'AboutPage', about: { '@id': `${useSiteConfig().url}/#identity` } }),
  ])
if (path === '/contact') useSchemaOrg([defineWebPage({ '@type': 'ContactPage' })])

usePageShareImage(path, pagina.value.title)
</script>

<template>
  <article v-if="pagina">
    <PageBanner :titel="pagina.bannerTitel ?? pagina.title" :kleur="pagina.kleur" />
    <div class="sectie sectie--eind">
      <div :class="['kolom', pagina.midden && 'midden']">
        <HeadingBlock
          :accent="pagina.accent"
          :kop="pagina.kop"
          :accent-kleur="pagina.accentKleur"
        />
        <div class="tekst">
          <ContentRenderer :value="pagina" />
        </div>
        <p v-if="pagina.knop">
          <a class="knop" :href="pagina.knop.link">{{ pagina.knop.tekst }}</a>
        </p>
        <!-- Het contactformulier staat onder de inleiding (design/contactformulier.md) -->
        <LazyContactForm v-if="path === '/contact'" class="formulier" />
      </div>
      <EpTracks v-if="pagina.path === '/bestel-de-ep'" />
    </div>
  </article>
</template>

<style scoped>
/* 32 px onder de inleiding */
.formulier {
  display: block;
  margin-block-start: 2rem;
}
</style>
