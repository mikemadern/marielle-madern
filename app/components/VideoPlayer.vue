<script setup lang="ts">
import { labels as T } from '~/texts.generated'

// YouTube only loads after a click (privacy and speed). The preview image is on our own server.
// `start` is a counter: if the parent raises it, the video of the shown track starts at once
// (a click on a track card is the permission to load YouTube).
const props = defineProps<{
  id: string
  title: string
  image: string
  // Describes the image when the picture has its own text in it (the featured track); empty: the button names the video
  alt?: string
  start?: number
}>()
// The sizes of the AVIF source (the browser picks it first). The WebP image below it, only for a browser without AVIF, keeps its own sizes
const SIZES = '(max-width: 767px) calc(100vw - 32px), 880px'

const plays = ref(false)
const iframe = ref<HTMLIFrameElement | null>(null)

async function begin() {
  plays.value = true
  // The button disappears as soon as the video starts: put the focus on the video, otherwise the keyboard is lost
  await nextTick()
  iframe.value?.focus({ preventScroll: true })
}

// Another track puts the player back to the preview image, unless the parent also raised the start counter:
// then that track starts at once.
watch(
  () => [props.id, props.start] as const,
  ([, now], [, before]) => {
    if (now !== before) begin()
    else plays.value = false
  },
)

const address = computed(
  () => `https://www.youtube-nocookie.com/embed/${props.id}?autoplay=1&rel=0`,
)
</script>

<template>
  <div class="player">
    <div class="player__frame">
      <iframe
        v-if="plays"
        ref="iframe"
        class="player__iframe"
        :src="address"
        :title="T.videoTitle({ title })"
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowfullscreen
        referrerpolicy="strict-origin-when-cross-origin"
      />
      <template v-else>
        <picture>
          <source type="image/avif" :srcset="avifSrcset(image)" :sizes="SIZES" />
          <NuxtImg
            class="player__image"
            :src="image"
            :alt="alt ?? ''"
            width="880"
            height="495"
            sizes="384px md:880px"
            loading="lazy"
          />
        </picture>
        <button type="button" class="player__button" @click="begin">
          <svg class="player__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M8 5v14l11-7z" fill="currentColor" />
          </svg>
          <span class="visually-hidden">{{ T.videoPlay({ title }) }}</span>
        </button>
      </template>
    </div>
  </div>
</template>

<style scoped>
/* The corners are on the parts themselves, not on the frame: this way the frame does not cut off the focus ring */
.player__frame {
  position: relative;
  aspect-ratio: 16 / 9;
}

.player__image,
.player__iframe,
.player__button {
  border-radius: var(--radius-card);
}

.player__image,
.player__iframe {
  position: absolute;
  inset: 0;
  inline-size: 100%;
  block-size: 100%;
  border: 0;
  object-fit: cover;
}

.player__iframe {
  background: var(--color-text);
}

/* The button covers the whole image (large click area), the circle is at the bottom left */
.player__button {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: flex-end;
  justify-content: flex-start;
  inline-size: 100%;
  padding: 1.25rem;
  border: 0;
  background: transparent;
  color: var(--color-white);
  cursor: pointer;
}

.player__icon {
  inline-size: 4rem;
  block-size: 4rem;
  padding: 1rem;
  border-radius: 50%;
  background: var(--color-terracotta-deep);
  border: 2px solid var(--color-white);
  transition:
    background-color var(--duration-hover) var(--ease-hover),
    scale 100ms;
}

@media (hover: hover) {
  .player__button:hover .player__icon {
    background: var(--color-green);
  }
}

/* Pressed: deep green at once (100 ms), and without 'reduced motion' 6% smaller */
.player__button:active .player__icon {
  background: var(--color-green-deep);
  transition-duration: 100ms;
}

@media (prefers-reduced-motion: no-preference) {
  .player__button:active .player__icon {
    scale: 0.94;
  }
}

@media (max-width: 47.9375rem) {
  .player__button {
    padding: 1rem;
  }

  .player__icon {
    inline-size: 3.5rem;
    block-size: 3.5rem;
    padding: 0.875rem;
  }
}
</style>
