<script setup lang="ts">
// Hero with a silent background video, as on the current site.
// - Without a preference for reduced motion the video plays by itself, without a button (choice of the client).
// - With "reduced motion" in the browser the video does not start. Then there is a button to start it, and
//   afterwards to pause it. Only these visitors see the button.
// - With "reduce data usage" there is no video, only the still image.
// - The video only starts when the page is ready, so that it does not delay the first view.
// - A browser pauses a muted background video when the page is hidden, frozen or put in the back/forward cache (a phone: another
//   app or tab, the back button of the browser) and does not start a video that was started with play() again by itself. So the
//   video is started again when the page is back, unless the visitor paused it with the button (app/utils/hero-video.ts).
import { shouldResumeHero } from '~/utils/hero-video'

defineProps<{ lines: { text: string; bold: boolean }[] }>()

const video = ref<HTMLVideoElement | null>(null)
let stopListening: (() => void) | null = null
const withVideo = ref(false)
const lessMotion = ref(false)
const plays = ref(false)
// The visitor paused the video with the button: then it is not started again when the page is back
const userPaused = ref(false)
const started = ref(false)

onMounted(async () => {
  lessMotion.value = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const saver = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
    ?.saveData
  withVideo.value = !saver
  if (!withVideo.value || lessMotion.value) return
  // Wait until the video element is in the page
  await nextTick()

  const start = () => {
    started.value = true
    video.value?.play().catch(() => {
      plays.value = false
    })
  }
  if (document.readyState === 'complete') start()
  else window.addEventListener('load', start, { once: true })

  // The page is back: visible again, shown again from the back/forward cache (`pageshow`), or resumed after being frozen (`resume`)
  const back = () => {
    const v = video.value
    if (
      v &&
      shouldResumeHero({
        started: started.value,
        userPaused: userPaused.value,
        lessMotion: lessMotion.value,
        paused: v.paused,
        hidden: document.visibilityState === 'hidden',
      })
    )
      v.play().catch(() => {})
  }
  document.addEventListener('visibilitychange', back)
  document.addEventListener('resume', back)
  window.addEventListener('pageshow', back)
  stopListening = () => {
    document.removeEventListener('visibilitychange', back)
    document.removeEventListener('resume', back)
    window.removeEventListener('pageshow', back)
  }
})
onBeforeUnmount(() => stopListening?.())

function toggle() {
  const v = video.value
  if (!v) return
  if (v.paused) {
    userPaused.value = false
    v.play().catch(() => {})
  } else {
    userPaused.value = true
    v.pause()
  }
}
</script>

<template>
  <section class="hero">
    <!-- The still image is the first frame of the video: whoever gets no video (reduced motion, data saver, no JavaScript) sees
         this, and with a video nothing jumps. The widths belong to scripts/images.mjs.
         Up to 767 px wide the browser always gets poster-768 (16 KB), at any screen density: on a 3x phone the 1280 px file
         (44 KB) made the poster 1.2 s slower for a barely visible gain (seo/homepage-laadtijd.md, measure 3; the owner approved
         the before and after images on 2026-11-30). The poster fills at least 533 css pixels of the hero (cover), so no file
         smaller than 768 px is used: on a 1x screen the 384 px file made the video the LCP (6.0 s instead of 1.8 s). From 768 px
         wide the img chooses between 768 and 1280 px itself. -->
    <picture>
      <source media="(max-width: 767px)" srcset="/afbeeldingen/hero/poster-768.webp" />
      <img
        class="hero__poster"
        src="/afbeeldingen/hero/poster-1280.webp"
        srcset="/afbeeldingen/hero/poster-768.webp 768w, /afbeeldingen/hero/poster-1280.webp 1280w"
        sizes="100vw"
        alt=""
        aria-hidden="true"
        width="1920"
        height="1080"
        fetchpriority="high"
      />
    </picture>
    <video
      v-if="withVideo"
      ref="video"
      class="hero__video"
      muted
      loop
      playsinline
      preload="none"
      aria-hidden="true"
      tabindex="-1"
      @play="plays = true"
      @pause="plays = false"
    >
      <source src="/video/hero.mp4" type="video/mp4" />
    </video>
    <div class="hero__layer" />
    <p class="hero__quote">
      <template v-for="(line, i) in lines" :key="i">
        <strong v-if="line.bold">{{ line.text }}</strong>
        <template v-else>{{ line.text }}</template>
        <br v-if="i < lines.length - 1" />
      </template>
    </p>
    <!-- A round button at the bottom right to stop the background video and let it play again (WCAG 2.2.2: movement
         that lasts longer than five seconds must be pausable). For everyone who gets the video; whoever has set 'reduced
         motion' gets it as a still image and can start it here. -->
    <button
      v-if="withVideo"
      type="button"
      class="hero__pause"
      :aria-label="plays ? 'Pauzeer achtergrondvideo' : 'Speel achtergrondvideo af'"
      @click="toggle"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" class="hero__pause-icon">
        <path v-if="plays" d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" />
        <path v-else d="M8 5v14l11-7z" fill="currentColor" />
      </svg>
    </button>
  </section>
</template>

<style scoped>
/* 600 px high (on mobile 300 px), with the sage as background as now */
.hero {
  position: relative;
  display: grid;
  align-items: center;
  justify-items: center;
  grid-template-rows: 1fr auto;
  min-block-size: 37.5rem;
  background: var(--color-sage);
  color: var(--color-white);
  overflow: hidden;
  text-align: center;
}

@media (max-width: 47.9375rem) {
  .hero {
    min-block-size: 18.75rem;
    /* Extra space among other things (4.5 rem), so that the round pause button at the bottom right does not touch the text */
    padding-block: 3rem 4.5rem;
  }
}

/* The picture around the poster fills the hero like the img did (absolutely positioned, so it is not a grid item and nothing in
   the hero moves; display: contents did make it a grid item in Chrome and pushed the text down by 6 px) */
.hero > picture {
  position: absolute;
  inset: 0;
}

.hero__poster,
.hero__video,
.hero__layer {
  position: absolute;
  inset: 0;
  inline-size: 100%;
  block-size: 100%;
}

.hero__poster,
.hero__video {
  object-fit: cover;
}

/* Dark layer in the text color, so that white stays readable on every image (65 percent) */
.hero__layer {
  background: var(--overlay-hero);
}

.hero__quote {
  position: relative;
  inline-size: min(100% - 2.5rem, 50rem);
  margin: 0;
  font-size: var(--text-hero);
  font-weight: 400;
  line-height: 1.1667;
  letter-spacing: -0.0333em;
}

.hero__quote strong {
  font-weight: 600;
}

.hero__pause {
  /* At the bottom right in the hero, 44 px round, in the style of the play button at the featured track (deep terracotta,
     white border), as in the proposal of the Designer */
  position: absolute;
  inset-block-end: 1rem;
  inset-inline-end: 1rem;
  display: flex;
  align-items: center;
  justify-content: center;
  inline-size: var(--target-min);
  block-size: var(--target-min);
  padding: 0;
  border: 2px solid var(--color-white);
  border-radius: 50%;
  background: var(--color-terracotta-deep);
  color: var(--color-white);
  cursor: pointer;
  transition:
    background-color 100ms,
    scale 100ms;
}

.hero__pause:hover {
  background: var(--color-green);
}

/* Pressed: deep green, and without 'reduced motion' 6% smaller */
.hero__pause:active {
  background: var(--color-green-deep);
}

@media (prefers-reduced-motion: no-preference) {
  .hero__pause:active {
    scale: 0.94;
  }
}

.hero__pause:focus-visible {
  outline-color: var(--color-white);
}

.hero__pause-icon {
  inline-size: 1.25rem;
  block-size: 1.25rem;
}
</style>
