<script setup lang="ts">
import type { TrackItem } from '~/components/TrackCards.vue'

// The track in the large player, with the short line, the button to the story and the listen links.
// YouTube only loads after a click (see VideoPlayer).
const props = defineProps<{
  nummer: TrackItem
  line: string
  start: number
  playerNote: string
  storyButton: string
  listenSpotify: string
  listenAppleMusic: string
  listenYoutube: string
}>()

// If there is (not yet) an Apple Music link to the track itself, the button goes to the artist page
const APPLE_MUSIC_ARTIST = 'https://music.apple.com/nl/artist/mari%C3%ABlle-madern/1692097525'

const listenLinks = computed(() => {
  const { title, spotify, youtube, appleMusic } = props.nummer
  return [
    {
      icoon: 'spotify',
      text: props.listenSpotify,
      href: `https://open.spotify.com/track/${spotify}`,
      naam: `${props.listenSpotify}: ${title}`,
    },
    {
      icoon: 'apple',
      text: props.listenAppleMusic,
      href: appleMusic ?? APPLE_MUSIC_ARTIST,
      // The link to the artist page does not go to this track: then no title in the name
      naam: appleMusic ? `${props.listenAppleMusic}: ${title}` : props.listenAppleMusic,
    },
    {
      icoon: 'youtube',
      text: props.listenYoutube,
      href: `https://www.youtube.com/watch?v=${youtube}`,
      naam: `${props.listenYoutube}: ${title}`,
    },
  ] as const
})
</script>

<template>
  <div class="featured">
    <VideoPlayer
      :id="nummer.youtube"
      class="featured__player"
      :title="nummer.title"
      :image="nummer.image"
      :note="playerNote"
      :start="start"
    />
    <div class="featured__row">
      <div class="featured__text">
        <h3 class="featured__title">{{ nummer.title }}</h3>
        <p class="featured__line">{{ line }}</p>
      </div>
      <NuxtLink class="button" :to="nummer.path">{{ storyButton }}</NuxtLink>
    </div>
    <ul class="featured__links">
      <li v-for="link in listenLinks" :key="link.icoon">
        <a class="button button--light" :href="link.href" :aria-label="link.naam">
          <Icon :naam="link.icoon" />
          <span class="featured__link-text">{{ link.text }}</span>
        </a>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.featured {
  inline-size: min(100%, 55rem);
  margin-inline: auto;
}

.featured__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 2rem;
  margin-block-start: 1.5rem;
  text-align: start;
}

.featured__title {
  margin: 0;
  font-size: 1.5rem;
  font-weight: var(--weight-bold);
  line-height: 1.2;
}

.featured__line {
  margin: var(--space-1) 0 0;
  font-size: var(--text-base);
  font-weight: var(--weight-text);
}

.featured__links {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 1rem;
  margin: 2.5rem 0 0;
  padding: 0;
  list-style: none;
}

/* Phone and tablet (up to 850 px): the button to the story and the three listen links are in one row that may
   wrap. The three links are round icon buttons of 44 px; the text stays in the code (visually hidden),
   so the accessible name (aria-label) stays the full text. If they do not fit next to the button (under about
   380 px), they are below it, aligned left. */
@media (max-width: 53.125rem) {
  .featured {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 1rem 0.75rem;
  }

  .featured__player {
    flex: 0 0 100%;
  }

  /* The row itself falls away: the text, the button and the links become the parts of .featured */
  .featured__row {
    display: contents;
  }

  .featured__text {
    flex: 0 0 100%;
    margin-block-start: 0.5rem;
    text-align: start;
  }

  .featured__links {
    flex-wrap: nowrap;
    justify-content: flex-start;
    gap: 0.5rem;
    margin: 0;
  }

  .featured__links .button--light {
    inline-size: 2.75rem;
    block-size: 2.75rem;
    min-block-size: 0;
    padding: 0;
    gap: 0;
  }

  .featured__link-text {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
}
</style>
