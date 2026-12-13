<script setup lang="ts">
// The cookie card (design: design/cookiebanner.md, approved by the owner on 2026-11-29): a small white card, fixed at the bottom,
// over the page. Three states:
// - 'vraag':        the banner at the first visit, with Accepteren and Weigeren (equally clear, same shape), without a cross
// - 'bevestiging':  after a choice a short message with a cross (also closes with Escape or after about 8 seconds)
// - 'instellingen': after a click on 'Cookie-instellingen' in the footer: one switch 'Google Analytics', takes effect at once
// The card is not a dialog and blocks nothing. Google Analytics only loads after the plugin (analytics.client.ts) got 'ja'.
// This chunk is only fetched when the card is needed (CookieManager).
import { cookie as T } from '~/texts.generated'

type Mode = 'vraag' | 'bevestiging' | 'instellingen'

const analytics = useNuxtApp().$analytics!
const { state, close } = useCookieCard()
const mode = ref<Mode>(state.value === 'instellingen' ? 'instellingen' : 'vraag')
// 'geen': the message after closing the settings without a choice having been made
const confirmed = ref<'ja' | 'nee' | 'geen' | null>(null)
const statusText = ref<string | null>(null)
const enabled = computed(() => analytics.keuze.value?.ga === 'ja')
const confirmationText = computed(() =>
  confirmed.value === 'ja'
    ? T.confirmationYes
    : confirmed.value === 'nee'
      ? T.confirmationNo
      : T.confirmationClose,
)

const kaart = ref<HTMLElement | null>(null)
const closeButton = ref<HTMLButtonElement | null>(null)
const id = useId()

// The confirmation closes by itself after about 8 seconds, but not while the mouse is in the card or the visitor is in the card
// with the keyboard (then there is no hurry): at the moment of closing we look at that and otherwise wait
// another 8 seconds. The focus that the card itself puts on the cross after a mouse click does not count.
let timer: ReturnType<typeof setTimeout> | undefined
let keyboard = false
const armTimer = () => {
  clearTimeout(timer)
  if (mode.value !== 'bevestiging') return
  timer = setTimeout(() => {
    const el = kaart.value
    if (el && (el.matches(':hover') || (keyboard && el.contains(document.activeElement))))
      armTimer()
    else closeCard(false)
  }, 8000)
}

// A click with the mouse or a tap has `detail` 1 or more; Enter or space on a button gives 0 (keyboard)
function choose(value: 'ja' | 'nee', e: MouseEvent) {
  analytics.choose(value)
  confirmed.value = value
  mode.value = 'bevestiging'
  keyboard = e.detail === 0
  armTimer()
  void nextTick(() => closeButton.value?.focus())
}

function toggle() {
  const now = !enabled.value
  analytics.choose(now ? 'ja' : 'nee')
  statusText.value = now ? T.nowEnabled : T.nowOff
}

// Closing. If the focus was in the card, it goes to the place where the visitor came from: the start of the content
// (after a choice in the banner) or the button in the footer (after the settings). If the card closes by itself, the focus stays where it is.
// If the visitor closes the settings without a choice having been made, a short message comes first that nothing
// is measured then (the text 'Bevestiging na Sluiten'); the focus then already goes to the button in the footer and the message is read aloud.
function closeCard(focusTerug: boolean) {
  const withFocus = focusTerug || kaart.value?.contains(document.activeElement)
  const was = mode.value
  const terugToFooter = was === 'instellingen' || confirmed.value === 'geen'
  if (was === 'instellingen' && analytics.keuze.value === null) {
    confirmed.value = 'geen'
    mode.value = 'bevestiging'
    state.value = 'melding'
    keyboard = false
    armTimer()
  } else {
    close()
  }
  if (!withFocus) return
  void nextTick(() => {
    if (terugToFooter) document.getElementById('privacy-choices-button')?.focus()
    else document.getElementById('main-content')?.focus()
  })
}

// Mouse or tap: the visitor is not using the keyboard (any more)
function onPointer() {
  keyboard = false
}

function onKey(e: KeyboardEvent) {
  keyboard = true
  if (e.key === 'Escape' && mode.value !== 'vraag') closeCard(true)
}

// The footer and the scrolling take the height of the card into account (as long as it is open), so that the bottom line of the
// footer and a field with focus never end up under the card (WCAG 2.2, 2.4.11). Every state is a new element
// (`:key`), so on a switch it is measured and observed again.
let observer: ResizeObserver | undefined
function measureSpace() {
  const el = kaart.value
  if (!el) return
  const under = Number.parseFloat(getComputedStyle(el).bottom) || 0
  document.documentElement.style.setProperty(
    '--consent-space',
    `${Math.ceil(el.getBoundingClientRect().height + under)}px`,
  )
}
function observe() {
  observer?.disconnect()
  measureSpace()
  if (kaart.value) observer?.observe(kaart.value)
}
watch(mode, () => void nextTick(observe))

// 'Cookie-instellingen' in the footer during the banner or the confirmation: the card becomes the settings
watch(state, (next) => {
  if (next !== 'instellingen' || mode.value === 'instellingen') return
  clearTimeout(timer)
  statusText.value = null
  mode.value = 'instellingen'
  void nextTick(() => kaart.value?.focus())
})

onMounted(() => {
  document.documentElement.classList.add('consent-open')
  observer = new ResizeObserver(measureSpace)
  observe()
  window.addEventListener('keydown', onKey)
  window.addEventListener('pointerdown', onPointer)
  // Opened from the footer: the focus goes to the card. With the banner at the first visit the focus does not move.
  if (mode.value === 'instellingen') void nextTick(() => kaart.value?.focus())
})

onBeforeUnmount(() => {
  clearTimeout(timer)
  observer?.disconnect()
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('pointerdown', onPointer)
  document.documentElement.classList.remove('consent-open')
  document.documentElement.style.removeProperty('--consent-space')
})
</script>

<template>
  <section
    ref="kaart"
    :key="mode"
    :class="['cookie', mode === 'bevestiging' && 'cookie--confirmation']"
    :aria-labelledby="mode === 'bevestiging' ? undefined : `${id}-heading`"
    :aria-label="mode === 'bevestiging' ? T.footerButton : undefined"
    tabindex="-1"
  >
    <!-- The banner at the first visit. No cross: Weigeren is one click and a third button makes the choice less clear. -->
    <template v-if="mode === 'vraag'">
      <p :id="`${id}-heading`" class="cookie__heading">{{ T.heading }}</p>
      <p class="cookie__text">
        {{ T.explanation }} <RichText :value="T.privacy" />
      </p>
      <div class="cookie__buttons">
        <button type="button" class="cookie__button" @click="choose('ja', $event)">
          {{ T.accept }}
        </button>
        <button type="button" class="cookie__button" @click="choose('nee', $event)">
          {{ T.refuse }}
        </button>
      </div>
    </template>

    <!-- Short confirmation after a choice -->
    <template v-else-if="mode === 'bevestiging'">
      <svg class="cookie__checkmark" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="10.8" fill="none" stroke="currentColor" stroke-width="2.4" />
        <path
          d="M7 12.4l3.6 3.6 6.4-7"
          fill="none"
          stroke="currentColor"
          stroke-width="2.4"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      <p class="cookie__text" role="status">
        {{ confirmationText }}
      </p>
      <button
        ref="closeButton"
        type="button"
        class="cookie__close"
        :aria-label="T.close"
        @click="closeCard(true)"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path
            d="M6 6l12 12M18 6L6 18"
            fill="none"
            stroke="currentColor"
            stroke-width="2.2"
            stroke-linecap="round"
          />
        </svg>
      </button>
    </template>

    <!-- Cookie-instellingen: one switch, a change takes effect at once -->
    <template v-else>
      <div class="cookie__title-row">
        <p :id="`${id}-heading`" class="cookie__heading">{{ T.settingsTitle }}</p>
        <button type="button" class="cookie__close" :aria-label="T.close" @click="closeCard(true)">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path
              d="M6 6l12 12M18 6L6 18"
              fill="none"
              stroke="currentColor"
              stroke-width="2.2"
              stroke-linecap="round"
            />
          </svg>
        </button>
      </div>
      <p :class="['cookie__state', statusText && 'cookie__state--done']" role="status">
        <svg
          v-if="statusText"
          class="cookie__checkmark cookie__checkmark--small"
          viewBox="0 0 24 24"
          aria-hidden="true"
          focusable="false"
        >
          <circle cx="12" cy="12" r="10.8" fill="none" stroke="currentColor" stroke-width="2.4" />
          <path
            d="M7 12.4l3.6 3.6 6.4-7"
            fill="none"
            stroke="currentColor"
            stroke-width="2.4"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        <span>{{ statusText ?? (enabled ? T.consentNowEnabled : T.consentNowOff) }}</span>
      </p>
      <!-- The line cannot see the checkbox in the label; it is a normal checkbox in a label (as with FormField) -->
      <!-- eslint-disable-next-line vuejs-accessibility/label-has-for -->
      <label class="cookie__row">
        <span class="cookie__label">{{ T.switchLabel }}</span>
        <input
          type="checkbox"
          role="switch"
          v-bind="{ switch: '' }"
          class="cookie__switch"
          :checked="enabled"
          @change="toggle"
        />
      </label>
      <p class="cookie__text">{{ T.switchExplanation }}</p>
    </template>
  </section>
</template>

<style scoped>
/* A small white card, fixed at the bottom, over the page: nothing shifts (no CLS). On a phone the full width
   with 12 px of space, from 768 px at the bottom left and 416 px wide. Above the page, but under the heading: an open mobile menu
   lies above the card (the heading has z-index 2). */
.cookie {
  position: fixed;
  z-index: 1;
  inset-inline: 0.75rem;
  inset-block-end: 0.75rem;
  padding: 1rem 1.25rem 1.25rem;
  border: 1px solid var(--color-light-gold);
  border-radius: var(--radius-card);
  background: var(--color-white);
  box-shadow: 0 0.5rem 2rem rgb(65 66 60 / 0.18);
  color: var(--text);
  font-size: var(--text-small);
  line-height: 1.5;
}

@media (min-width: 48rem) {
  .cookie {
    inset-inline: 1.5rem auto;
    inset-block-end: 1.5rem;
    inline-size: 26rem;
  }
}

/* It has its own focus ring (the card gets focus with a script, not keyboard focus) */
.cookie:focus {
  outline: none;
}

.cookie__heading {
  margin: 0 0 0.125rem;
  font-size: 1.0625rem;
  font-weight: var(--weight-bold);
  line-height: 1.5;
}

.cookie__text {
  margin: 0;
}

/* The link comes from RichText (a child component), which has no scoped attribute of this component: :deep reaches it */
.cookie__text :deep(a) {
  color: var(--link);
  text-underline-offset: 0.15em;
}

/* Accepteren and Weigeren: exactly equal (shape, size, color, weight, border), next to each other, equally wide */
.cookie__buttons {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.5rem;
  margin-block-start: 0.75rem;
}

.cookie__button {
  min-block-size: 3rem;
  padding: 0.25rem 0.5rem;
  border: 2px solid var(--color-green);
  border-radius: var(--radius-button);
  background: var(--color-white);
  color: var(--color-green);
  font: inherit;
  font-size: 1.0625rem;
  font-weight: var(--weight-bold);
  cursor: pointer;
  transition:
    background-color var(--duration-hover) var(--ease-hover),
    color var(--duration-hover) var(--ease-hover);
}

@media (hover: hover) {
  .cookie__button:hover {
    background: var(--color-green);
    color: var(--color-white);
  }
}

.cookie__button:active {
  background: var(--color-green-deep);
  color: var(--color-white);
  transition-duration: 100ms;
}

/* Confirmation: a low card with a check mark, text and cross; green border with a thick green left border, like 'success' in
   the forms */
.cookie--confirmation {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  padding: 0.84375rem 0.5rem 0.84375rem 1.25rem;
  border-color: var(--color-green);
  border-inline-start-width: 6px;
}

.cookie__checkmark {
  flex: none;
  inline-size: 1.25rem;
  block-size: 1.25rem;
  color: var(--color-green);
}

.cookie--confirmation .cookie__text {
  flex: 1;
}

/* The cross is close to the text (the text gets the space, so that it fits in three lines on a phone) */
.cookie--confirmation .cookie__close {
  margin-inline-start: -0.5rem;
}

/* Kruisje: 44 x 44 px */
.cookie__close {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  inline-size: var(--target-min);
  block-size: var(--target-min);
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--text);
  cursor: pointer;
  transition: background-color var(--duration-hover) var(--ease-hover);
}

@media (hover: hover) {
  .cookie__close:hover {
    background: var(--color-cream);
  }
}

.cookie__close svg {
  inline-size: 1.25rem;
  block-size: 1.25rem;
}

/* Instellingen */
.cookie__title-row {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  justify-content: space-between;
  margin-block: -0.25rem 0;
}

.cookie__title-row .cookie__heading {
  margin: 0;
}

.cookie__title-row .cookie__close {
  margin-inline-end: -0.5rem;
}

.cookie__state {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  margin: 0;
  color: var(--text-soft);
}

.cookie__state--done {
  color: var(--color-green);
  font-weight: var(--weight-bold);
}

.cookie__checkmark--small {
  inline-size: 1.125rem;
  block-size: 1.125rem;
}

/* The whole row (text and switch) can be clicked, 44 px high */
.cookie__row {
  display: flex;
  gap: 1rem;
  align-items: center;
  justify-content: space-between;
  min-block-size: var(--target-min);
  margin-block: 0.125rem;
  cursor: pointer;
}

.cookie__label {
  font-size: 1.0625rem;
  font-weight: var(--weight-bold);
}

/* Switch 52 x 32 px (a normal checkbox with role switch, so that the whole row and the space bar work by themselves; the `switch` attribute gives Safari 17.4 and higher the native switch semantics, in the other browsers this is the styled fallback from the guideline). Off: white with a grey border and a dot (6.7:1 on white). On: green fill, white dot (6.1:1). The state
   is always also in text next to it. */
.cookie__switch {
  position: relative;
  flex: none;
  appearance: none;
  margin: 0;
  inline-size: 3.25rem;
  block-size: 2rem;
  padding: 0;
  border: 2px solid var(--text-soft);
  border-radius: 1rem;
  background: var(--color-white);
  cursor: pointer;
}

.cookie__switch::after {
  content: '';
  position: absolute;
  inset-block-start: 50%;
  inset-inline-start: 0.25rem;
  inline-size: 1.25rem;
  block-size: 1.25rem;
  border-radius: 50%;
  background: var(--text-soft);
  translate: 0 -50%;
}

.cookie__switch:checked {
  border-color: var(--color-green);
  background: var(--color-green);
}

.cookie__switch:checked::after {
  background: var(--color-white);
  translate: 1.25rem -50%;
}

@media (prefers-reduced-motion: no-preference) {
  .cookie__switch,
  .cookie__switch::after {
    transition:
      translate 150ms,
      background-color 150ms;
  }
}
</style>
