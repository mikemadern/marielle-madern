<script setup lang="ts">
// YouTube pas laden na een klik (privacy en snelheid). Het voorbeeldbeeld staat op onze eigen server.
// `start` is een teller: verhoogt de ouder hem, dan begint de video van het getoonde nummer meteen
// (een klik op een nummerkaart is de toestemming om YouTube te laden).
const props = defineProps<{
  id: string
  titel: string
  image: string
  note: string
  start?: number
}>()

const plays = ref(false)
const iframe = ref<HTMLIFrameElement | null>(null)

async function begin() {
  plays.value = true
  // De knop verdwijnt zodra de video start: zet de focus op de video, anders raakt het toetsenbord kwijt
  await nextTick()
  iframe.value?.focus({ preventScroll: true })
}

// Een ander nummer zet de speler terug naar het voorbeeldbeeld, tenzij de ouder ook de startteller
// heeft verhoogd: dan begint dat nummer meteen.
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
        :title="`Video: ${titel}`"
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowfullscreen
        referrerpolicy="strict-origin-when-cross-origin"
      />
      <template v-else>
        <NuxtImg
          class="player__image"
          :src="image"
          alt=""
          width="880"
          height="495"
          sizes="384px md:880px"
          loading="lazy"
        />
        <button type="button" class="player__button" @click="begin">
          <svg class="player__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M8 5v14l11-7z" fill="currentColor" />
          </svg>
          <span class="visually-hidden">Speel video af: {{ titel }}</span>
        </button>
      </template>
    </div>
    <p class="player__note">{{ note }}</p>
  </div>
</template>

<style scoped>
/* De hoeken zitten op de onderdelen zelf, niet op het kader: zo snijdt het kader de focusring niet af */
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

/* De knop beslaat het hele beeld (groot klikvlak), het rondje staat linksonder */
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
    background-color 100ms,
    scale 100ms;
}

.player__button:hover .player__icon {
  background: var(--color-green);
}

/* Ingedrukt: groen diep, en zonder 'minder beweging' 6% kleiner */
.player__button:active .player__icon {
  background: var(--color-green-deep);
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

.player__note {
  margin-block: var(--space-2) 0;
  font-size: var(--text-small);
}
</style>
