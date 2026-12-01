<script setup lang="ts">
import type { TrackItem } from '~/components/TrackCards.vue'

const { data: home } = await useAsyncData('home', () => queryCollection('home').first())
const { data: nummers } = await useAsyncData('home-nummers', () =>
  queryCollection('nummers')
    .select(
      'path',
      'title',
      'duur',
      'cover',
      'videoBeeld',
      'youtube',
      'spotify',
      'appleMusic',
      'kaartregel',
    )
    .all(),
)

if (!home.value) {
  throw createError({ statusCode: 500, statusMessage: 'Homepage-inhoud ontbreekt', fatal: true })
}

// Volgorde van de kaarten staat in content/home.yml
const items = computed<TrackItem[]>(() => {
  const list = nummers.value ?? []
  return (home.value?.videolijst ?? []).flatMap((slug) => {
    const n = list.find((x) => x.path.endsWith(`/${slug}`))
    return n
      ? [
          {
            slug,
            titel: n.title,
            duur: n.duur,
            image: n.videoBeeld,
            youtube: n.youtube,
            spotify: n.spotify,
            appleMusic: n.appleMusic || undefined,
            line: n.kaartregel,
            path: `${n.path}/`,
          },
        ]
      : []
  })
})

// Het EP-blok: titel, cover en prijs komen uit de gegevens van de EP (content/uitgaven)
const { data: uitgave } = await useAsyncData('home-uitgave', () =>
  queryCollection('uitgaven').first(),
)
const epPrijs = computed(() => {
  if (!home.value || !uitgave.value) return ''
  const amount = (uitgave.value.cdPrijs + uitgave.value.verzendkosten).toFixed(2).replace('.', ',')
  return home.value.epPrijs.replace('{prijs}', `€ ${amount}`)
})

// Het nummer in de grote speler: bij het laden het uitgelichte nummer, daarna wat de bezoeker kiest
const chosen = ref(home.value.uitgelicht)
const current = computed(() => items.value.find((n) => n.slug === chosen.value) ?? items.value[0])
// Bij het uitgelichte nummer staat zijn eigen regel, bij een ander nummer de regel van zijn kaart
const line = computed(() =>
  chosen.value === home.value?.uitgelicht ? home.value.uitgelichtRegel : current.value?.line,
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

useHead({ title: home.value.seoTitel })
useSeoMeta({ description: home.value.description })

// De deelafbeelding van de homepage: het logo en de regel uit content/home.yml (scripts/og)
useShareImage('home', `Mariëlle Madern: ${home.value.deelafbeeldingRegel}`)

// Schema.org: het uitgelichte nummer en de lijst met de negen nummers, zoals ze op de pagina staan
const site = useSiteConfig().url
const featuredSlug = home.value.uitgelicht
const featuredTrack = (nummers.value ?? []).find((n) => n.path.endsWith(`/${featuredSlug}`))
if (!featuredTrack) {
  throw createError({
    statusCode: 500,
    statusMessage: `Het uitgelichte nummer ${featuredSlug} bestaat niet`,
    fatal: true,
  })
}
useSchemaOrg([
  defineMusicRecording(trackSchema(site, featuredTrack, uitgave.value)),
  defineItemList({
    '@id': `${site}/#nummers`,
    name: 'Nummers van Mariëlle Madern',
    itemListElement: items.value.map((n, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: n.titel,
      url: `${site}${n.path}`,
    })),
  }),
])
</script>

<template>
  <div v-if="home">
    <HeroVideo :lines="home.heroRegels" />

    <section class="section section--end">
      <div class="center">
        <div class="column--wide">
          <HeadingBlock :accent="home.kicker" :kop="home.slogan" :level="1" />
        </div>
        <div class="column text">
          <p v-for="paragraph in home.intro" :key="paragraph">{{ paragraph }}</p>
        </div>
        <p>
          <NuxtLink class="button" :to="home.introKnop.link">{{ home.introKnop.tekst }}</NuxtLink>
        </p>
      </div>
    </section>

    <section aria-labelledby="listen-heading">
      <div v-if="current" class="listen__player section--panel">
        <div class="container center">
          <HeadingBlock
            :accent="home.videoKicker"
            :kop="home.videoKop"
            accent-kleur="gold-text"
            heading-id="listen-heading"
            normal
          />
          <div class="listen__block">
            <FeaturedTrack
              ref="playerBlock"
              :nummer="current"
              :line="line ?? ''"
              :start="start"
              :speler-noot="home.spelerNoot"
              :verhaal-knop="home.verhaalKnop"
              :luister-spotify="home.luisterSpotify"
              :luister-apple-music="home.luisterAppleMusic"
              :luister-youtube="home.luisterYoutube"
            />
          </div>
        </div>
      </div>
      <div class="section--panel-tight">
        <div class="container center">
          <TrackCards
            :nummers="items"
            :chosen="chosen"
            :afspeel-knop="home.afspeelKnop"
            :verhaal-knop="home.verhaalKnop"
            :duur-woord="home.duurWoord"
            @choose="choose"
          />
          <p class="listen__more">
            <NuxtLink class="button" :to="home.muziekKnop.link">{{
              home.muziekKnop.tekst
            }}</NuxtLink>
          </p>
        </div>
      </div>
    </section>

    <section v-if="uitgave" class="ep section--panel-tight" aria-labelledby="ep-heading">
      <div class="ep__inside">
        <NuxtImg
          class="ep__cover"
          :src="uitgave.cover"
          :alt="home.epCoverAlt"
          width="256"
          height="256"
          densities="x1 x2"
          loading="lazy"
        />
        <div class="ep__text">
          <HeadingBlock
            :accent="home.epAccent"
            :kop="uitgave.title"
            accent-kleur="deep"
            heading-id="ep-heading"
            normal
          />
          <p>{{ home.epRegel }}</p>
          <p>{{ epPrijs }}</p>
          <p class="ep__button">
            <NuxtLink class="button" :to="home.epKnop.link">{{ home.epKnop.tekst }}</NuxtLink>
          </p>
        </div>
      </div>
    </section>

    <section class="section--panel-tight" aria-labelledby="contact-heading">
      <div class="center">
        <HeadingBlock :kop="home.contactKop" heading-id="contact-heading" normal />
        <div class="column">
          <p class="contact__line">{{ home.contactRegel }}</p>
        </div>
        <p class="contact__button">
          <NuxtLink class="button" :to="home.contactKnop.link">{{
            home.contactKnop.tekst
          }}</NuxtLink>
        </p>
      </div>
    </section>
  </div>
</template>

<style scoped>
.listen__player {
  background: var(--background-soft);
}

.listen__block {
  margin-block-start: 3.5rem;
}

.listen__more {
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
