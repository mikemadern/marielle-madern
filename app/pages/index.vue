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

    <section class="sectie sectie--eind">
      <div class="midden">
        <div class="kolom--breed">
          <HeadingBlock :accent="home.kicker" :kop="home.slogan" :level="1" />
        </div>
        <div class="kolom tekst">
          <p v-for="paragraph in home.intro" :key="paragraph">{{ paragraph }}</p>
        </div>
        <p>
          <NuxtLink class="knop" :to="home.introKnop.link">{{ home.introKnop.tekst }}</NuxtLink>
        </p>
      </div>
    </section>

    <section aria-labelledby="luister-kop">
      <div v-if="current" class="luister__speler sectie--vlak">
        <div class="container midden">
          <HeadingBlock
            :accent="home.videoKicker"
            :kop="home.videoKop"
            accent-kleur="goudtekst"
            heading-id="luister-kop"
            normal
          />
          <div class="luister__blok">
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
      <div class="sectie--vlak-krap">
        <div class="container midden">
          <TrackCards
            :nummers="items"
            :chosen="chosen"
            :afspeel-knop="home.afspeelKnop"
            :verhaal-knop="home.verhaalKnop"
            :duur-woord="home.duurWoord"
            @choose="choose"
          />
          <p class="luister__meer">
            <NuxtLink class="knop" :to="home.muziekKnop.link">{{ home.muziekKnop.tekst }}</NuxtLink>
          </p>
        </div>
      </div>
    </section>

    <section v-if="uitgave" class="ep sectie--vlak-krap" aria-labelledby="ep-kop">
      <div class="ep__binnen">
        <NuxtImg
          class="ep__cover"
          :src="uitgave.cover"
          :alt="home.epCoverAlt"
          width="256"
          height="256"
          densities="x1 x2"
          loading="lazy"
        />
        <div class="ep__tekst">
          <HeadingBlock
            :accent="home.epAccent"
            :kop="uitgave.title"
            accent-kleur="diep"
            heading-id="ep-kop"
            normal
          />
          <p>{{ home.epRegel }}</p>
          <p>{{ epPrijs }}</p>
          <p class="ep__knop">
            <NuxtLink class="knop" :to="home.epKnop.link">{{ home.epKnop.tekst }}</NuxtLink>
          </p>
        </div>
      </div>
    </section>

    <section class="sectie--vlak-krap" aria-labelledby="contact-kop">
      <div class="midden">
        <HeadingBlock :kop="home.contactKop" heading-id="contact-kop" normal />
        <div class="kolom">
          <p class="contact__regel">{{ home.contactRegel }}</p>
        </div>
        <p class="contact__knop">
          <NuxtLink class="knop" :to="home.contactKnop.link">{{ home.contactKnop.tekst }}</NuxtLink>
        </p>
      </div>
    </section>
  </div>
</template>

<style scoped>
.luister__speler {
  background: var(--achtergrond-zacht);
}

.luister__blok {
  margin-block-start: 3.5rem;
}

.luister__meer {
  margin: 3rem 0 0;
}

.ep {
  background: var(--kleur-blush);
}

.ep__binnen {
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

.ep__tekst {
  text-align: start;
}

.ep__tekst :deep(.kopblok),
.contact__regel {
  margin-block-end: 1rem;
}

.ep__tekst p {
  margin: 0;
}

.ep__tekst p + p {
  margin-block-start: 0.5rem;
}

.ep__knop,
.contact__knop {
  margin-block-start: 1.5rem;
}

.contact__regel {
  margin-block-start: 0;
}

@media (max-width: 47.9375rem) {
  .ep__binnen {
    flex-direction: column;
    gap: 1.75rem;
  }

  .ep__cover {
    inline-size: 14rem;
    block-size: 14rem;
  }

  .ep__tekst {
    text-align: center;
  }
}
</style>
