<script setup lang="ts">
import { track as T } from '~/texts.generated'

// The links to the previous and next track and to all tracks, under the lyrics (and under the form for
// sheet music, if there is one): always the last part of the page before the footer.
defineProps<{
  previous?: { path: string; title: string }
  next?: { path: string; title: string }
}>()
</script>

<template>
  <!-- Under the lyrics, as the last of the page: whoever has read the song wants to continue there. Only the title
       and 'Alle nummers' are underlined; the label above it belongs to the same link (one touch area). At the
       first or last track the place of the missing link stays empty. -->
  <nav class="track-nav" :aria-label="T.navLabel">
    <NuxtLink v-if="previous" :to="`${previous.path}/`" rel="prev" class="track-nav__link">
      <span class="track-nav__label">{{ T.navPrevious }}</span>
      <span class="track-nav__title">{{ previous.title }}</span>
    </NuxtLink>
    <NuxtLink
      v-if="next"
      :to="`${next.path}/`"
      rel="next"
      class="track-nav__link track-nav__link--next"
    >
      <span class="track-nav__label">{{ T.navNext }}</span>
      <span class="track-nav__title">{{ next.title }}</span>
    </NuxtLink>
    <NuxtLink to="/over-de-muziek/" class="track-nav__all">{{ T.navAll }}</NuxtLink>
  </nav>
</template>

<style scoped>
/* Links under the lyrics (advice of the Designer, PR #62): a line of 1 px light gold with 56 px of space above it,
   24 px between the line and the links, 24 px between the columns and 8 px between the rows. Previous track on the left, Next
   track on the right, 'Alle nummers' centered below it. Also on the phone, with 16 px between the columns (decision of the owner,
   2026-12-14; design/tracknav-naast-elkaar/README.md); only on a screen narrower than 320 px (or a very large text size) everything
   goes below each other. */
.track-nav {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.5rem 1.5rem;
  margin-block-start: 3.5rem;
  padding-block-start: 1.5rem;
  border-block-start: 1px solid var(--color-light-gold);
}

/* Every link is at least 44 px high: the label and the title together form the touch area */
.track-nav__link {
  grid-column: 1;
  justify-self: start;
  display: flex;
  flex-direction: column;
  justify-content: center;
  min-block-size: var(--target-min);
  text-decoration: none;
}

.track-nav__link--next {
  grid-column: 2;
  justify-self: end;
  align-items: flex-end;
  text-align: end;
}

.track-nav__label {
  font-size: var(--text-small);
  color: var(--color-text);
  text-decoration: none;
}

.track-nav__title {
  font-size: var(--text-base);
  color: var(--color-green);
  text-decoration: underline;
  text-underline-offset: 0.2em;
  /* A long title breaks into two lines of about the same length */
  text-wrap: balance;
}

.track-nav__all {
  grid-column: 1 / -1;
  justify-self: center;
  display: inline-flex;
  align-items: center;
  min-block-size: var(--target-min);
  font-size: var(--text-base);
}

@media (max-width: 47.9375rem) {
  .track-nav {
    column-gap: 1rem;
  }
}

@media (max-width: 19.9375rem) {
  .track-nav {
    grid-template-columns: 1fr;
  }

  .track-nav__link,
  .track-nav__link--next {
    grid-column: 1;
    justify-self: start;
    align-items: flex-start;
    text-align: start;
  }

  .track-nav__all {
    justify-self: start;
  }
}
</style>
