<script setup lang="ts">
import type { TrackItem } from '~/components/TrackCards.vue'

const { data: home } = await useAsyncData('home', () => queryCollection('home').first())
const { data: tracks } = await useAsyncData('home-nummers', () =>
  queryCollection('tracks')
    .select(
      'path',
      'title',
      'duration',
      'cover',
      'videoStill',
      'youtube',
      'spotify',
      'appleMusic',
      'cardLine',
    )
    .all(),
)

if (!home.value) {
  throw createError({ statusCode: 500, statusMessage: 'Homepage-inhoud ontbreekt', fatal: true })
}

// Volgorde van de kaarten staat in content/home.yml
const items = computed<TrackItem[]>(() => {
  const list = tracks.value ?? []
  return (home.value?.videoList ?? []).flatMap((slug) => {
    const n = list.find((x) => x.path.endsWith(`/${slug}`))
    return n
      ? [
          {
            slug,
            title: n.title,
            duration: n.duration,
            image: n.videoStill,
            youtube: n.youtube,
            spotify: n.spotify,
            appleMusic: n.appleMusic || undefined,
            line: n.cardLine,
            path: `${n.path}/`,
          },
        ]
      : []
  })
})

// Het EP-blok: titel, cover en prijs komen uit de gegevens van de EP (content/uitgaven)
const { data: release } = await useAsyncData('home-uitgave', () =>
  queryCollection('releases').first(),
)
const epPrice = computed(() => {
  if (!home.value || !release.value) return ''
  const amount = (release.value.cdPrice + release.value.shippingCosts).toFixed(2).replace('.', ',')
  return home.value.epPrice.replace('{prijs}', `€ ${amount}`)
})

// Het nummer in de grote speler: bij het laden het uitgelichte nummer, daarna wat de bezoeker kiest
const chosen = ref(home.value.featured)
const current = computed(() => items.value.find((n) => n.slug === chosen.value) ?? items.value[0])
// Bij het uitgelichte nummer staat zijn eigen regel, bij een ander nummer de regel van zijn kaart
const line = computed(() =>
  chosen.value === home.value?.featured ? home.value.featuredLine : current.value?.line,
)

// Elke klik op een kaart verhoogt de teller: de speler begint dan meteen met dat nummer
const start = ref(0)
const playerBlock = useTemplateRef<{ $el: HTMLElement }>('playerBlock')

async function choose(slug: string) {
  chosen.value = slug
  start.value++
  await nextTick()
  const lessMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  playerBlock.value?.$el.scrollIntoView({
    block: 'center',
    behavior: lessMotion ? 'auto' : 'smooth',
  })
}

useHead({ title: home.value.seoTitle })
useSeoMeta({ description: home.value.description })

// De deelafbeelding van de homepage: het logo en de regel uit content/home.yml (scripts/og)
useShareImage('home', `Mariëlle Madern: ${home.value.shareImageLine}`)

// Schema.org: het uitgelichte nummer en de lijst met de negen nummers, zoals ze op de pagina staan
const site = useSiteConfig().url
const featuredSlug = home.value.featured
const featuredTrack = (tracks.value ?? []).find((n) => n.path.endsWith(`/${featuredSlug}`))
if (!featuredTrack) {
  throw createError({
    statusCode: 500,
    statusMessage: `Het uitgelichte nummer ${featuredSlug} bestaat niet`,
    fatal: true,
  })
}
useSchemaOrg([
  defineMusicRecording(trackSchema(site, featuredTrack, release.value)),
  defineItemList({
    '@id': `${site}/#nummers`,
    name: 'Nummers van Mariëlle Madern',
    itemListElement: items.value.map((n, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: n.title,
      url: `${site}${n.path}`,
    })),
  }),
])
</script>

<template>
  <div v-if="home">
    <HeroVideo :lines="home.heroLines" />

    <section class="section section--end">
      <div class="center">
        <div class="column--wide">
          <HeadingBlock :accent="home.kicker" :heading="home.slogan" :level="1" />
        </div>
        <div class="column text">
          <p v-for="paragraph in home.intro" :key="paragraph">{{ paragraph }}</p>
        </div>
        <p>
          <NuxtLink class="button" :to="home.introButton.link">{{
            home.introButton.text
          }}</NuxtLink>
        </p>
      </div>
    </section>

    <section aria-labelledby="listen-heading">
      <div v-if="current" class="list-and__player section--panel">
        <div class="container center">
          <HeadingBlock
            :accent="home.videoKicker"
            :heading="home.videoHeading"
            accent-color="gold-text"
            heading-id="listen-heading"
            normal
          />
          <div class="list-and__block">
            <FeaturedTrack
              ref="playerBlock"
              :nummer="current"
              :line="line ?? ''"
              :start="start"
              :player-note="home.playerNote"
              :story-button="home.storyButton"
              :listen-spotify="home.listenSpotify"
              :listen-apple-music="home.listenAppleMusic"
              :listen-youtube="home.listenYoutube"
            />
          </div>
        </div>
      </div>
      <div class="section--panel-tight">
        <div class="container center">
          <TrackCards
            :tracks="items"
            :chosen="chosen"
            :play-button="home.playButton"
            :story-button="home.storyButton"
            :duration-word="home.durationWord"
            @choose="choose"
          />
          <p class="list-and__more">
            <NuxtLink class="button" :to="home.musicButton.link">{{
              home.musicButton.text
            }}</NuxtLink>
          </p>
        </div>
      </div>
    </section>

    <section v-if="release" class="ep section--panel-tight" aria-labelledby="ep-heading">
      <div class="ep__inside">
        <NuxtImg
          class="ep__cover"
          :src="release.cover"
          :alt="home.epCoverAlt"
          width="256"
          height="256"
          densities="x1 x2"
          loading="lazy"
        />
        <div class="ep__text">
          <HeadingBlock
            :accent="home.epAccent"
            :heading="release.title"
            accent-color="deep"
            heading-id="ep-heading"
            normal
          />
          <p>{{ home.epLine }}</p>
          <p>{{ epPrice }}</p>
          <p class="ep__button">
            <NuxtLink class="button" :to="home.epButton.link">{{ home.epButton.text }}</NuxtLink>
          </p>
        </div>
      </div>
    </section>

    <section class="section--panel-tight" aria-labelledby="contact-heading">
      <div class="center">
        <HeadingBlock :heading="home.contactHeading" heading-id="contact-heading" normal />
        <div class="column">
          <p class="contact__line">{{ home.contactLine }}</p>
        </div>
        <p class="contact__button">
          <NuxtLink class="button" :to="home.contactButton.link">{{
            home.contactButton.text
          }}</NuxtLink>
        </p>
      </div>
    </section>
  </div>
</template>

<style scoped>
.list-and__player {
  background: var(--background-soft);
}

.list-and__block {
  margin-block-start: 3.5rem;
}

.list-and__more {
  margin: 3rem 0 0;
}

.ep {
  background: var(--color-blush);
}

.ep__inside {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 3.5rem;
  inline-size: min(100% - 2 * var(--container-marge), 52rem);
  margin-inline: auto;
}

.ep__cover {
  flex: none;
  inline-size: 16rem;
  block-size: 16rem;
  border-radius: 1rem;
  object-fit: cover;
}

.ep__text {
  text-align: start;
}

.ep__text :deep(.heading-block),
.contact__line {
  margin-block-end: 1rem;
}

.ep__text p {
  margin: 0;
}

.ep__text p + p {
  margin-block-start: 0.5rem;
}

.ep__button,
.contact__button {
  margin-block-start: 1.5rem;
}

.contact__line {
  margin-block-start: 0;
}

@media (max-width: 47.9375rem) {
  .ep__inside {
    flex-direction: column;
    gap: 1.75rem;
  }

  .ep__cover {
    inline-size: 14rem;
    block-size: 14rem;
  }

  .ep__text {
    text-align: center;
  }
}
</style>
