<script setup lang="ts">
const { data: pagina } = await useAsyncData('pagina-over-de-muziek', () =>
  queryCollection('pages').path('/over-de-muziek').first(),
)
const { data: tracks } = await useAsyncData('nummers-overzicht', () =>
  queryCollection('tracks').select('path', 'title', 'cover', 'release', 'order').all(),
)
// De EP: titel en de zes nummers in de volgorde van de cd staan in content/uitgaven
const { data: release } = await useAsyncData('uitgave-overzicht', () =>
  queryCollection('releases').first(),
)

if (!pagina.value) {
  throw createError({ statusCode: 404, statusMessage: 'Pagina niet gevonden', fatal: true })
}

// De covers van de EP, in de volgorde van de cd
const epTracks = computed(() =>
  (release.value?.tracks ?? []).flatMap((slug) => {
    const n = (tracks.value ?? []).find((x) => x.path.endsWith(`/${slug}`))
    return n ? [n] : []
  }),
)

// De singles: alle nummers met uitgave: single, de nieuwste (hoogste volgorde) eerst
const singles = computed(() =>
  (tracks.value ?? []).filter((n) => n.release === 'single').sort((a, b) => b.order - a.order),
)

useSeoMeta({
  title: pagina.value.seoTitle ?? pagina.value.title,
  description: pagina.value.description,
})
useShareImage('over-de-muziek', 'Over de muziek van Mariëlle Madern')

// Schema.org: de pagina is een overzicht en de lijst met nummers staat erin, in dezelfde volgorde als de covers
// (eerst de EP in de volgorde van de cd, daarna de singles, de nieuwste eerst)
const site = useSiteConfig().url
useSchemaOrg([
  defineWebPage({
    '@type': 'CollectionPage',
    mainEntity: { '@id': `${site}/over-de-muziek/#nummers` },
  }),
  defineItemList({
    '@id': `${site}/over-de-muziek/#nummers`,
    name: 'Nummers van Mariëlle Madern',
    itemListElement: [...epTracks.value, ...singles.value].map((n, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: n.title,
      url: `${site}${n.path}/`,
    })),
  }),
])
</script>

<template>
  <article v-if="pagina">
    <PageBanner :title="pagina.bannerTitle ?? pagina.title" :color="pagina.color" />

    <div class="section">
      <div class="column">
        <HeadingBlock :accent="pagina.accent" :heading="pagina.heading" />
        <div class="text">
          <ContentRenderer :value="pagina" />
        </div>
      </div>
    </div>

    <section class="section" aria-labelledby="ep-heading">
      <div class="column">
        <HeadingBlock
          :accent="pagina.epAccent ?? ''"
          :heading="release?.title"
          heading-id="ep-heading"
          normal
        />
        <p v-if="pagina.epLine">{{ pagina.epLine }}</p>
        <ul class="covers">
          <li v-for="nummer in epTracks" :key="nummer.path">
            <NuxtLink :to="`${nummer.path}/`" :aria-label="nummer.title">
              <NuxtImg
                :src="nummer.cover.src"
                alt=""
                width="300"
                height="300"
                densities="x1 x2"
                loading="lazy"
              />
            </NuxtLink>
          </li>
        </ul>
        <p v-if="pagina.epButton" class="ep__button">
          <NuxtLink class="button" :to="pagina.epButton.link">{{ pagina.epButton.text }}</NuxtLink>
        </p>
      </div>
    </section>

    <section class="section section--end" aria-labelledby="singles-heading">
      <div class="column">
        <HeadingBlock
          :accent="pagina.singlesAccent ?? ''"
          :heading="pagina.singlesHeading"
          heading-id="singles-heading"
        />
        <p v-if="pagina.singlesLine">{{ pagina.singlesLine }}</p>
        <ul class="covers">
          <li v-for="nummer in singles" :key="nummer.path">
            <NuxtLink :to="`${nummer.path}/`" :aria-label="nummer.title">
              <NuxtImg
                :src="nummer.cover.src"
                alt=""
                width="300"
                height="300"
                densities="x1 x2"
                loading="lazy"
              />
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>
  </article>
</template>

<style scoped>
.covers {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 1.25rem;
  margin: 1.25rem 0 0;
  padding: 0;
  list-style: none;
}

.ep__button {
  margin: 2rem 0 0;
}

.covers a {
  display: block;
}

.covers img {
  display: block;
  inline-size: 100%;
  block-size: auto;
  aspect-ratio: 1;
  object-fit: cover;
}
</style>
