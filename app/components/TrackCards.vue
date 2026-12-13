<script setup lang="ts">
import { labels as T } from '~/texts.generated'

// The nine tracks of the home page as cards. A click on the image puts the track in the large player
// (the parent arranges that); the link goes to the page with the story.
export interface TrackItem {
  slug: string
  title: string
  duration: string
  image: string
  youtube: string
  spotify: string
  appleMusic: string
  line: string
  path: string
}

defineProps<{
  tracks: TrackItem[]
  chosen: string
  playButton: string
  storyButton: string
  durationWord: string
}>()

defineEmits<{ choose: [slug: string] }>()
</script>

<template>
  <ul class="cards">
    <li v-for="nummer in tracks" :key="nummer.slug" class="card">
      <button
        type="button"
        class="card__image-button"
        :aria-label="T.cardPlay({ button: playButton, title: nummer.title })"
        :aria-current="nummer.slug === chosen ? 'true' : undefined"
        @click="$emit('choose', nummer.slug)"
      >
        <picture>
          <source type="image/avif" :srcset="avifSrcsetDensity(nummer.image)" />
          <NuxtImg
            class="card__image"
            :src="nummer.image"
            alt=""
            width="364"
            height="205"
            densities="x1 x2"
            loading="lazy"
          />
        </picture>
        <svg class="card__circle" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M8 5v14l11-7z" fill="currentColor" />
        </svg>
      </button>
      <div class="card__text">
        <h3 class="card__title">{{ nummer.title }}</h3>
        <p class="card__duration">
          <span class="visually-hidden">{{ durationWord }}</span>{{ nummer.duration }}
        </p>
        <p class="card__line">{{ nummer.line }}</p>
        <p class="card__link">
          <NuxtLink :to="nummer.path" :aria-label="T.cardStory({ button: storyButton, title: nummer.title })">{{
            storyButton
          }}</NuxtLink>
        </p>
      </div>
    </li>
  </ul>
</template>

<style scoped>
.cards {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 2.5rem 1.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
  text-align: start;
}

@media (max-width: 47.9375rem) {
  .cards {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1.75rem 1rem;
  }
}

/* The button is the whole image */
.card__image-button {
  position: relative;
  display: block;
  inline-size: 100%;
  padding: 0;
  border: 0;
  border-radius: 1rem;
  background: transparent;
  color: var(--color-white);
  cursor: pointer;
}

/* The track in the player: a ring of 2 px with 2 px of white between, also visible on a dark image.
   A shadow instead of a border: the focus ring (outline) is left alone this way. */
.card__image-button[aria-current='true'] {
  box-shadow:
    0 0 0 2px var(--background),
    0 0 0 4px var(--color-green);
}

.card__image-button[aria-current='true']:focus-visible {
  outline-offset: 6px;
}

.card__image {
  display: block;
  inline-size: 100%;
  block-size: auto;
  aspect-ratio: 16 / 9;
  border-radius: 1rem;
  object-fit: cover;
  transition: filter 100ms;
}

.card__circle {
  position: absolute;
  inset-block-end: 0.75rem;
  inset-inline-start: 0.75rem;
  inline-size: 2.75rem;
  block-size: 2.75rem;
  padding: 0.6875rem;
  border: 2px solid var(--color-white);
  border-radius: 50%;
  background: var(--color-terracotta-deep);
  transition:
    background-color var(--duration-hover) var(--ease-hover),
    scale 100ms;
}

@media (hover: hover) {
  .card__image-button:hover .card__circle {
    background: var(--color-green);
  }
}

/* Pressed: the circle deep green (and without 'reduced motion' 6% smaller), the cover 6% darker, at once (100 ms) */
.card__image-button:active .card__circle {
  background: var(--color-green-deep);
  transition-duration: 100ms;
}

.card__image-button:active .card__image {
  filter: brightness(0.94);
}

@media (prefers-reduced-motion: no-preference) {
  .card__image-button:active .card__circle {
    scale: 0.94;
  }
}

.card__text {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  column-gap: 1rem;
  align-items: baseline;
  margin-block-start: 0.875rem;
}

.card__text p,
.card__text h3 {
  margin: 0;
}

.card__title {
  font-size: var(--text-base);
  font-weight: var(--weight-bold);
  line-height: 1.3;
  /* A short title in two lines: the lines of equal length, so that no single word is left ('Voor nu en voor
     altijd' at 320 px). The same approach as the headings (.heading in base.css). */
  text-wrap: balance;
}

.card__duration {
  font-size: var(--text-small);
}

.card__line,
.card__link {
  grid-column: 1 / -1;
  font-size: var(--text-small);
  color: var(--text);
}

.card__line {
  margin-block-start: 0.25rem;
}

.card__link a {
  display: inline-flex;
  align-items: center;
  min-block-size: var(--target-min);
  color: var(--link);
  text-decoration: underline;
  transition: color 100ms;
}

.card__link a:active {
  color: var(--color-terracotta-deep);
}

@media (max-width: 47.9375rem) {
  .card__text {
    grid-template-columns: minmax(0, 1fr);
  }

  .card__title {
    font-size: 1.0625rem;
  }

  /* On the small images a circle of 44 px touches the drawn title: 36 px, the whole image stays clickable */
  .card__circle {
    inset-block-end: 0.5rem;
    inset-inline-start: 0.5rem;
    inline-size: 2.25rem;
    block-size: 2.25rem;
    padding: 0.4375rem;
  }
}
</style>
