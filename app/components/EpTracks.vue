<script setup lang="ts">
import { ep as T } from '~/texts.generated'

// "Nummers op de EP" under the order information, as on the current site: every track in a cream bar.
const { data: release } = await useAsyncData('release-ep', () =>
  queryCollection('releases').first(),
)
const { data: tracks } = await useAsyncData('ep-tracks', () =>
  queryCollection('tracks').select('path', 'title').all(),
)

const listedTracks = computed(() =>
  (release.value?.tracks ?? []).flatMap((slug) => {
    const n = (tracks.value ?? []).find((x) => x.path.endsWith(`/${slug}`))
    return n ? [n] : []
  }),
)

// Schema.org: the EP with the tracks that are on this page. No Product or Offer: it is not a web shop.
const site = useSiteConfig().url
if (release.value) {
  useSchemaOrg([
    defineMusicAlbum({
      '@id': `${site}/bestel-de-ep/#ep`,
      name: release.value.title,
      url: `${site}/bestel-de-ep/`,
      inLanguage: 'nl',
      albumProductionType: 'https://schema.org/EPRelease',
      image: `${site}/afbeeldingen/${release.value.cover.replace(/^\//, '').replace(/\.[^./]+$/, '')}-600.webp`,
      byArtist: { '@id': `${site}/#identity` },
      numTracks: listedTracks.value.length,
      track: listedTracks.value.map((t, i) => ({
        '@type': 'MusicRecording',
        position: i + 1,
        name: t.title,
        url: `${site}${t.path}/`,
      })),
    }),
  ])
}
</script>

<template>
  <section v-if="release" class="section">
    <div class="column">
      <div class="center">
        <HeadingBlock :accent="T.accent" :heading="T.heading" />
        <p>{{ release.extraText }}</p>
      </div>
      <ul class="ep">
        <li v-for="nummer in listedTracks" :key="nummer.path" class="ep__row">
          <Icon naam="apple" class="ep__note" />
          <NuxtLink :to="`${nummer.path}/`" class="ep__title">{{ nummer.title }}</NuxtLink>
        </li>
        <li v-for="extra in release.extra" :key="extra" class="ep__row">
          <Icon naam="apple" class="ep__note" />
          <span class="ep__title">{{ extra }}</span>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.ep {
  display: grid;
  gap: 1.1875rem;
  margin: 2rem 0 0;
  padding: 0;
  list-style: none;
}

.ep__row {
  display: flex;
  align-items: center;
  gap: 1.25rem;
  min-block-size: 3.8125rem;
  padding-inline: 1.5rem;
  border-radius: 3.125rem;
  background: var(--color-cream);
}

/* The note is decoration. Gold is allowed here, because it is not text. */
.ep__note {
  flex: none;
  inline-size: 1.5rem;
  block-size: 1.5rem;
  color: var(--color-gold);
}

.ep__title {
  font-size: 1.425rem;
  font-weight: 700;
  color: var(--text);
  text-decoration: none;
  transition:
    color var(--duration-hover) var(--ease-hover),
    text-decoration-color var(--duration-hover) var(--ease-hover);
}

a.ep__title {
  /* The link is 44 px high to touch (the row around it is higher, so the layout stays the same) */
  display: inline-flex;
  align-items: center;
  min-block-size: var(--target-min);
}

/* The line is always there but transparent: under the mouse it fades in, and nothing moves (a title without a link, a span, has none) */
a.ep__title {
  text-decoration: underline;
  text-decoration-color: transparent;
}

@media (hover: hover) {
  a.ep__title:hover {
    text-decoration-color: currentcolor;
  }
}

/* Pressed: deep terracotta (4.89:1 on white) and underlined, at once (100 ms) */
a.ep__title:active {
  color: var(--color-terracotta-deep);
  text-decoration: underline;
  transition-duration: 100ms;
}
</style>
