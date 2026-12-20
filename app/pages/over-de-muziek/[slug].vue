<script setup lang="ts">
import { seo as S, track as T } from '~/texts.generated'

const route = useRoute()
const slug = String(route.params.slug)

const { data: track } = await useAsyncData(`track-${slug}`, () =>
  queryCollection('tracks').path(`/over-de-muziek/${slug}`).first(),
)

if (!track.value) {
  throw createError({ statusCode: 404, statusMessage: 'Nummer niet gevonden', fatal: true })
}

useSeoMeta({
  title: S.trackTitle({ title: track.value.title }),
  description: track.value.description,
})
useTrackShareImage(slug, track.value.title)

// Schema.org: the track, with the EP if it is on it, and the breadcrumb. Only data from the content:
// no release date and no original track, because those are not confirmed yet.
const { data: release } = await useAsyncData('release-ep-schema', () =>
  queryCollection('releases').select('title', 'tracks').first(),
)
const site = useSiteConfig().url
useSchemaOrg([
  defineMusicRecording(trackSchema(site, track.value, release.value)),
  defineBreadcrumb({
    itemListElement: [
      { name: S.breadcrumbHome, item: `${site}/` },
      { name: S.breadcrumbMusic, item: `${site}/over-de-muziek/` },
      { name: track.value.title, item: `${site}${track.value.path}/` },
    ],
  }),
])

// Paragraphs are separated by a blank line. A paragraph that starts with “ is a quote.
const paragraphs = (text: string | undefined) => (text ?? '').trim().split(/\n\s*\n/)
const story = computed(() => paragraphs(track.value?.story))
const special = computed(() => paragraphs(track.value?.special))
const strofen = computed(() => paragraphs(track.value?.lyrics))

// Previous and next track, in the same order as on Over de muziek (see app/utils/track-order.ts); the EP order
// comes from the same `release` as the schema above
const { data: allTracks } = await useAsyncData('track-order', () =>
  queryCollection('tracks').select('path', 'title', 'release', 'order').all(),
)
const order = computed(() => trackOrder(allTracks.value ?? [], release.value?.tracks ?? []))
const spot = computed(() => order.value.findIndex((n) => n.path.endsWith(`/${slug}`)))
const previous = computed(() => (spot.value > 0 ? order.value[spot.value - 1] : undefined))
const next = computed(() => (spot.value >= 0 ? order.value[spot.value + 1] : undefined))

// The form for the sheet music: only for a track with `sheetMusic: true` (and with a Turnstile site key)
const sitekey = useRuntimeConfig().public.turnstileSitekey
const withSheetMusic = computed(() => Boolean(track.value?.sheetMusic && sitekey))
const formulier = ref<{ load: () => void } | null>(null)

// The links in the listen bar (Spotify, Apple Music and YouTube, in this order), each opens in a new tab (ExternalLink)
const listenLinks = computed(() => {
  const t = track.value
  if (!t) return []
  return [
    {
      icon: 'spotify',
      href: `https://open.spotify.com/track/${t.spotify}`,
      label: T.listenSpotify({ title: t.title }),
    },
    {
      icon: 'apple',
      href: t.appleMusic,
      label: T.listenAppleMusic({ title: t.title }),
    },
    {
      icon: 'youtube',
      href: `https://youtu.be/${t.youtube}`,
      label: T.listenYoutube({ title: t.title }),
    },
  ] as const
})
</script>

<template>
  <article v-if="track">
    <PageBanner :title="track.title" color="light-gold" />

    <div class="section">
      <div class="column">
        <HeadingBlock
          :accent="T.storyAccent({ title: track.title })"
          :heading="T.storyHeading"
        />
        <div class="text">
          <template v-for="(paragraph, i) in story" :key="i">
            <blockquote v-if="paragraph.startsWith('“')" class="quote">{{ paragraph }}</blockquote>
            <p v-else>{{ paragraph }}</p>
          </template>
        </div>
      </div>
    </div>

    <div class="section section--pill">
      <!-- The video of the track above the listen bar, a bit wider than the text column. YouTube only loads after a click (VideoPlayer) -->
      <div class="track-video">
        <VideoPlayer :id="track.youtube" :title="track.title" :image="track.videoStill" />
      </div>
      <div class="column">
        <div class="pill">
          <p class="pill__title">
            {{ track.title }}
            <!-- A collaboration: the second artist under the title (design/drager-van-het-licht-pagina-regel/README.md), only with a coArtist -->
            <span v-if="track.coArtist" class="pill__credit">{{ T.coArtist({ coArtist: track.coArtist }) }}</span>
          </p>
          <ExternalLink
            v-for="link in listenLinks"
            :key="link.icon"
            class="pill__link"
            :href="link.href"
            :label="link.label"
          >
            <Icon :naam="link.icon" />
          </ExternalLink>
        </div>
        <a v-if="withSheetMusic" class="sheet-link" href="#sheet-music" @click="formulier?.load()">
          <span class="sheet-link__text">{{ T.sheetLink }}</span
          ><span class="sheet-link__arrow" aria-hidden="true">↓</span>
        </a>
      </div>
    </div>

    <div class="section">
      <div class="column">
        <HeadingBlock
          :accent="track.title"
          :heading="track.specialTitle ?? T.specialHeading"
        />
        <div class="special">
          <NuxtImg
            class="special__cover"
            :src="track.cover.src"
            :alt="T.coverAlt({ title: track.title })"
            width="120"
            height="120"
            densities="x1 x2"
          />
          <div class="text">
            <template v-for="(paragraph, i) in special" :key="i">
              <blockquote v-if="paragraph.startsWith('“')" class="quote">
                {{ paragraph }}
              </blockquote>
              <p v-else>{{ paragraph }}</p>
            </template>
          </div>
        </div>
      </div>
    </div>

    <div :class="['section', !withSheetMusic && 'section--end']">
      <div class="column">
        <HeadingBlock :accent="track.title" :heading="T.lyricsHeading" />
        <div class="text">
          <p v-for="(verse, i) in strofen" :key="i" class="verses">
            <template v-for="(line, j) in lyricLines(verse)" :key="j">
              <em v-if="line.italic">{{ line.text }}</em>
              <template v-else>{{ line.text }}</template>
              <br v-if="j < lyricLines(verse).length - 1" />
            </template>
          </p>
        </div>
        <TrackNav v-if="!withSheetMusic" :previous="previous" :next="next" />
      </div>
    </div>

    <!-- After the lyrics, above the footer (design/bladmuziek-formulier.md) -->
    <div v-if="withSheetMusic" class="section section--end">
      <!-- The form itself places its heading in the text column and the card a bit wider (SheetMusicForm) -->
      <LazySheetMusicForm ref="formulier" :track="slug" :title="track.title" />
      <!-- The track links stay as the last before the footer: for a track with a form they are below it -->
      <div class="column">
        <TrackNav :previous="previous" :next="next" />
      </div>
    </div>
  </article>
</template>

<style scoped>
/* The video and under it the cream bar with the track and the links to Spotify, YouTube and Apple Music, 50 px under the story */
.section--pill {
  padding-block-start: 4.375rem;
}

/* The video: 832 px, wider than the text column of 600 px (the same width as the EP block on the home page); on a phone as wide
   as the column. 24 px above the listen bar */
.track-video {
  inline-size: min(100% - 2.5rem, 52rem);
  margin: 0 auto 1.5rem;
}

.pill {
  display: flex;
  align-items: center;
  gap: 1rem;
  min-block-size: 3.8125rem;
  padding-inline: 1.5rem;
  border-radius: 3.125rem;
  background: var(--color-cream);
}

.pill__title {
  flex: 1;
  margin: 0;
  font-size: 1.425rem;
  font-weight: 700;
  line-height: 1.2;
}

.pill__credit {
  display: block;
  margin-block-start: 0.25rem;
  font-size: var(--text-small);
  font-weight: var(--weight-text);
  line-height: 1.35;
}

.pill__link {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  inline-size: var(--target-min);
  block-size: var(--target-min);
  color: var(--color-terracotta-deep);
}

/* On a phone the title gets the whole width and the three buttons stand together on a line below it (a long title such as
   'Kijk eens waar je nu staat' no longer breaks over five lines, and the buttons keep their 44 px) */
@media (max-width: 29.9375rem) {
  .pill {
    flex-wrap: wrap;
    row-gap: 0.25rem;
    padding-block: 0.75rem;
  }

  .pill__title {
    flex-basis: 100%;
  }
}

/* The link to the form under the listen bar: a touch target of at least 44 px */
.sheet-link {
  display: inline-flex;
  align-items: center;
  min-block-size: var(--target-min);
  margin-block-start: 0.5rem;
  color: var(--link);
  text-decoration: none;
}

.sheet-link__text {
  text-decoration: underline;
  text-underline-offset: 0.15em;
}

/* The arrow down is outside the underline, in the text color */
.sheet-link__arrow {
  margin-inline-start: 0.4rem;
  color: var(--text);
}

.special {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 1.25rem;
  margin-block-start: 1.25rem;
}

.special .text {
  flex: 1 1 18rem;
}

.special__cover {
  flex: none;
  inline-size: 7.5rem;
  block-size: 7.5rem;
}
</style>
