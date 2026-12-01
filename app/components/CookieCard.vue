<script setup lang="ts">
// De cookiekaart (ontwerp: design/cookiebanner.md, goedgekeurd door de eigenaar op 2026-11-29): een kleine witte kaart, vast
// onderaan, over de pagina heen. Drie toestanden:
// - 'vraag':        de banner bij het eerste bezoek, met Accepteren en Weigeren (even duidelijk, zelfde vorm), zonder kruisje
// - 'bevestiging':  na een keuze een korte melding met een kruisje (sluit ook met Escape of na ongeveer 8 seconden)
// - 'instellingen': na een klik op 'Cookie-instellingen' in de voet: één schakelaar 'Google Analytics', geldt meteen
// De kaart is geen dialoog en blokkeert niets. Google Analytics laadt pas nadat de plugin (meten.client.ts) 'ja' kreeg.
// Deze chunk wordt alleen opgehaald als de kaart nodig is (CookieBeheer).
import { COOKIE_TEXTS as T } from '~/cookie-texts'

type Mode = 'vraag' | 'bevestiging' | 'instellingen'

const analytics = useNuxtApp().$analytics!
const { state, close } = useCookieCard()
const mode = ref<Mode>(state.value === 'instellingen' ? 'instellingen' : 'vraag')
// 'geen': de melding na het sluiten van de instellingen zonder dat er een keuze is gemaakt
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

// De bevestiging sluit vanzelf na ongeveer 8 seconden, maar niet zolang de muis in de kaart staat of de bezoeker met het
// toetsenbord in de kaart zit (dan is er geen haast): op het moment van sluiten kijken we daarnaar en wachten we anders
// nog eens 8 seconden. De focus die de kaart zelf op het kruisje zet na een klik met de muis telt niet mee.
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

// Een klik met de muis of een tik heeft `detail` 1 of meer; Enter of spatie op een knop geeft 0 (toetsenbord)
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

// Sluiten. Stond de focus in de kaart, dan gaat hij naar de plek waar de bezoeker vandaan kwam: het begin van de inhoud
// (na een keuze in de banner) of de knop in de voet (na de instellingen). Sluit de kaart vanzelf, dan blijft de focus waar hij is.
// Sluit de bezoeker de instellingen zonder dat er een keuze is gemaakt, dan komt eerst nog een korte melding dat er dan niets
// wordt gemeten (de tekst 'Bevestiging na Sluiten'); de focus gaat dan al naar de knop in de voet en de melding wordt voorgelezen.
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
    if (terugToFooter) document.getElementById('cookie-settings-button')?.focus()
    else document.getElementById('main-content')?.focus()
  })
}

// Muis of tik: de bezoeker gebruikt het toetsenbord niet (meer)
function onPointer() {
  keyboard = false
}

function onKey(e: KeyboardEvent) {
  keyboard = true
  if (e.key === 'Escape' && mode.value !== 'vraag') closeCard(true)
}

// De voet en het scrollen houden rekening met de hoogte van de kaart (zolang hij open is), zodat de onderste regel van de
// voet en een veld met focus nooit onder de kaart blijven (WCAG 2.2, 2.4.11). Elke toestand is een nieuw element
// (`:key`), dus bij een wissel wordt opnieuw gemeten en waargenomen.
let observer: ResizeObserver | undefined
function measureSpace() {
  const el = kaart.value
  if (!el) return
  const under = Number.parseFloat(getComputedStyle(el).bottom) || 0
  document.documentElement.style.setProperty(
    '--cookie-space',
    `${Math.ceil(el.getBoundingClientRect().height + under)}px`,
  )
}
function observe() {
  observer?.disconnect()
  measureSpace()
  if (kaart.value) observer?.observe(kaart.value)
}
watch(mode, () => void nextTick(observe))

// 'Cookie-instellingen' in de voet tijdens de banner of de bevestiging: de kaart wordt de instellingen
watch(state, (next) => {
  if (next !== 'instellingen' || mode.value === 'instellingen') return
  clearTimeout(timer)
  statusText.value = null
  mode.value = 'instellingen'
  void nextTick(() => kaart.value?.focus())
})

onMounted(() => {
  document.documentElement.classList.add('cookie-open')
  observer = new ResizeObserver(measureSpace)
  observe()
  window.addEventListener('keydown', onKey)
  window.addEventListener('pointerdown', onPointer)
  // Geopend vanuit de voet: de focus gaat naar de kaart. Bij de banner bij het eerste bezoek verplaatst de focus niet.
  if (mode.value === 'instellingen') void nextTick(() => kaart.value?.focus())
})

onBeforeUnmount(() => {
  clearTimeout(timer)
  observer?.disconnect()
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('pointerdown', onPointer)
  document.documentElement.classList.remove('cookie-open')
  document.documentElement.style.removeProperty('--cookie-space')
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
    <!-- De banner bij het eerste bezoek. Geen kruisje: Weigeren is één klik en een derde knop maakt de keuze minder helder. -->
    <template v-if="mode === 'vraag'">
      <p :id="`${id}-heading`" class="cookie__heading">{{ T.heading }}</p>
      <p class="cookie__text">
        {{ T.explanation }} {{ T.linkFor }} <NuxtLink to="/privacy/">{{ T.linkText }}</NuxtLink>.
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

    <!-- Korte bevestiging na een keuze -->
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

    <!-- Cookie-instellingen: één schakelaar, een wijziging geldt meteen -->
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
      <!-- De regel kan het vinkvak in het label niet zien; het is een gewoon vinkvak in een label (zoals bij FormulierVeld) -->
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
/* Een kleine witte kaart, vast onderaan, over de pagina heen: er verschuift niets (geen CLS). Op een telefoon de volle breedte
   met 12 px ruimte, vanaf 768 px linksonder en 416 px breed. Boven de pagina, maar onder de kop: een geopend mobiel menu
   ligt boven de kaart (de kop heeft z-index 2). */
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

/* Er is zelf een focusring (de kaart krijgt focus met een script, geen toetsenbordfocus) */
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

.cookie__text a {
  color: var(--link);
  text-underline-offset: 0.15em;
}

/* Accepteren en Weigeren: precies gelijk (vorm, maat, kleur, gewicht, rand), naast elkaar, even breed */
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
  transition: background-color 100ms;
}

.cookie__button:hover {
  background: var(--color-green);
  color: var(--color-white);
}

.cookie__button:active {
  background: var(--color-green-deep);
  color: var(--color-white);
}

/* Bevestiging: een lage kaart met vinkje, tekst en kruisje; groene rand met een dikke groene linkerrand, zoals 'gelukt' bij
   de formulieren */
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

/* Het kruisje ligt dicht bij de tekst (de tekst krijgt de ruimte, zodat hij op een telefoon in drie regels past) */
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
}

.cookie__close:hover {
  background: var(--color-cream);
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

/* De hele rij (tekst en schakelaar) is aan te klikken, 44 px hoog */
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

/* Schakelaar 52 x 32 px (een gewoon vinkvak met role switch, zodat de hele rij en de spatiebalk vanzelf werken; het `switch`-attribuut geeft Safari 17.4 en hoger de eigen schakelaar-semantiek, in de andere browsers is dit de opgemaakte terugval uit de richtlijn). Uit: wit met grijze rand en bolletje (6,7:1 op wit). Aan: groen vlak, wit bolletje (6,1:1). De stand
   staat daarnaast altijd ook in tekst. */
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
