<script setup lang="ts">
const route = useRoute()
const slug = String(route.params.slug)

const { data: nummer } = await useAsyncData(`nummer-${slug}`, () =>
  queryCollection('nummers').path(`/over-de-muziek/${slug}`).first(),
)

if (!nummer.value) {
  throw createError({ statusCode: 404, statusMessage: 'Nummer niet gevonden', fatal: true })
}

useSeoMeta({
  title: `${nummer.value.title}: liedtekst - Mariëlle Madern`,
  description: nummer.value.description,
})
useTrackShareImage(slug, nummer.value.title)

// Schema.org: het nummer, met de EP als het daarop staat, en het kruimelpad. Alleen gegevens uit de content:
// geen uitgavedatum en geen origineel nummer, want die zijn nog niet bevestigd.
const { data: uitgave } = await useAsyncData('uitgave-ep-schema', () =>
  queryCollection('uitgaven').select('title', 'nummers').first(),
)
const site = useSiteConfig().url
useSchemaOrg([
  defineMusicRecording(trackSchema(site, nummer.value, uitgave.value)),
  defineBreadcrumb({
    itemListElement: [
      { name: 'Home', item: `${site}/` },
      { name: 'Over de muziek', item: `${site}/over-de-muziek/` },
      { name: nummer.value.title, item: `${site}${nummer.value.path}/` },
    ],
  }),
])

// Alinea's zijn gescheiden door een lege regel. Een alinea die met “ begint is een citaat.
const paragraphs = (tekst: string | undefined) => (tekst ?? '').trim().split(/\n\s*\n/)
const verhaal = computed(() => paragraphs(nummer.value?.verhaal))
const bijzonder = computed(() => paragraphs(nummer.value?.bijzonder))
const strofen = computed(() => paragraphs(nummer.value?.liedtekst))

// Vorig en volgend nummer, in dezelfde volgorde als op Over de muziek (zie app/utils/track-order.ts); de EP-volgorde
// komt uit dezelfde `uitgave` als het schema hierboven
const { data: allTracks } = await useAsyncData('nummer-volgorde', () =>
  queryCollection('nummers').select('path', 'title', 'uitgave', 'volgorde').all(),
)
const volgorde = computed(() => trackOrder(allTracks.value ?? [], uitgave.value?.nummers ?? []))
const spot = computed(() => volgorde.value.findIndex((n) => n.path.endsWith(`/${slug}`)))
const previous = computed(() => (spot.value > 0 ? volgorde.value[spot.value - 1] : undefined))
const next = computed(() => (spot.value >= 0 ? volgorde.value[spot.value + 1] : undefined))

// Het formulier voor de bladmuziek: alleen bij een nummer met `bladmuziek: true` (en met een Turnstile-sitesleutel)
const sitekey = useRuntimeConfig().public.turnstileSitekey
const withSheetMusic = computed(() => Boolean(nummer.value?.bladmuziek && sitekey))
const formulier = ref<{ load: () => void } | null>(null)
</script>

<template>
  <article v-if="nummer">
    <PageBanner :titel="nummer.title" kleur="lichtgoud" />

    <div class="sectie">
      <div class="kolom">
        <HeadingBlock
          :accent="`Waar gaat ${nummer.title} over`"
          kop="Het verhaal achter het lied"
        />
        <div class="tekst">
          <template v-for="(paragraph, i) in verhaal" :key="i">
            <blockquote v-if="paragraph.startsWith('“')" class="citaat">{{ paragraph }}</blockquote>
            <p v-else>{{ paragraph }}</p>
          </template>
        </div>
      </div>
    </div>

    <div class="sectie sectie--pil">
      <div class="kolom">
        <div class="pil">
          <Icon naam="apple" class="pil__noot" />
          <p class="pil__titel">{{ nummer.title }}</p>
          <a
            class="pil__link"
            :href="`https://open.spotify.com/track/${nummer.spotify}`"
            :aria-label="`Luister op Spotify: ${nummer.title}`"
          >
            <Icon naam="spotify" />
          </a>
          <a
            class="pil__link"
            :href="`https://youtu.be/${nummer.youtube}`"
            :aria-label="`Bekijk op YouTube: ${nummer.title}`"
          >
            <Icon naam="youtube" />
          </a>
        </div>
        <a v-if="withSheetMusic" class="bladlink" href="#bladmuziek" @click="formulier?.load()">
          <span class="bladlink__tekst">Bladmuziek van dit nummer</span
          ><span class="bladlink__pijl" aria-hidden="true">↓</span>
        </a>
      </div>
    </div>

    <div class="sectie">
      <div class="kolom">
        <HeadingBlock
          :accent="nummer.title"
          :kop="nummer.bijzonderKop ?? 'Wat dit nummer zo bijzonder maakt'"
        />
        <div class="bijzonder">
          <NuxtImg
            class="bijzonder__cover"
            :src="nummer.cover.src"
            :alt="`Hoes van ${nummer.title}`"
            width="120"
            height="120"
            densities="x1 x2"
          />
          <div class="tekst">
            <template v-for="(paragraph, i) in bijzonder" :key="i">
              <blockquote v-if="paragraph.startsWith('“')" class="citaat">
                {{ paragraph }}
              </blockquote>
              <p v-else>{{ paragraph }}</p>
            </template>
          </div>
        </div>
      </div>
    </div>

    <div :class="['sectie', !withSheetMusic && 'sectie--eind']">
      <div class="kolom">
        <HeadingBlock :accent="nummer.title" kop="Liedtekst" />
        <div class="tekst">
          <p v-for="(verse, i) in strofen" :key="i" class="strofen">{{ verse }}</p>
        </div>
        <TrackNav v-if="!withSheetMusic" :previous="previous" :next="next" />
      </div>
    </div>

    <!-- Na de liedtekst, boven de voet (design/bladmuziek-formulier.md) -->
    <div v-if="withSheetMusic" class="sectie sectie--eind">
      <div class="kolom">
        <LazySheetMusicForm ref="formulier" :nummer="slug" :titel="nummer.title" />
        <!-- De nummerlinks blijven als laatste vóór de voet: bij een nummer met formulier staan ze eronder -->
        <TrackNav :previous="previous" :next="next" />
      </div>
    </div>
  </article>
</template>

<style scoped>
/* De crème balk met het nummer en de links naar Spotify en YouTube, 50 px onder het verhaal */
.sectie--pil {
  padding-block-start: 4.375rem;
}

.pil {
  display: flex;
  align-items: center;
  gap: 1rem;
  min-block-size: 3.8125rem;
  padding-inline: 1.5rem;
  border-radius: 3.125rem;
  background: var(--kleur-creme);
}

.pil__noot {
  flex: none;
  inline-size: 1.5rem;
  block-size: 1.5rem;
  color: var(--kleur-terracotta-diep);
}

.pil__titel {
  flex: 1;
  margin: 0;
  font-size: 1.425rem;
  font-weight: 700;
  line-height: 1.2;
}

.pil__link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  inline-size: var(--doel-min);
  block-size: var(--doel-min);
  color: var(--kleur-terracotta-diep);
}

/* De koppeling naar het formulier onder de luisterbalk: een tikdoel van minstens 44 px */
.bladlink {
  display: inline-flex;
  align-items: center;
  min-block-size: var(--doel-min);
  margin-block-start: 0.5rem;
  color: var(--link);
  text-decoration: none;
}

.bladlink__tekst {
  text-decoration: underline;
  text-underline-offset: 0.15em;
}

/* De pijl omlaag staat buiten de onderstreping, in de tekstkleur */
.bladlink__pijl {
  margin-inline-start: 0.4rem;
  color: var(--tekst);
}

.bijzonder {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 1.25rem;
  margin-block-start: 1.25rem;
}

.bijzonder .tekst {
  flex: 1 1 18rem;
}

.bijzonder__cover {
  flex: none;
  inline-size: 7.5rem;
  block-size: 7.5rem;
}
</style>
