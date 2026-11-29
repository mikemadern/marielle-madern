<script setup lang="ts">
// De cookiekaart (ontwerp: design/cookiebanner.md, goedgekeurd door de eigenaar op 2026-11-29): een kleine witte kaart, vast
// onderaan, over de pagina heen. Drie toestanden:
// - 'vraag':        de banner bij het eerste bezoek, met Accepteren en Weigeren (even duidelijk, zelfde vorm), zonder kruisje
// - 'bevestiging':  na een keuze een korte melding met een kruisje (sluit ook met Escape of na ongeveer 8 seconden)
// - 'instellingen': na een klik op 'Cookie-instellingen' in de voet: één schakelaar 'Google Analytics', geldt meteen
// De kaart is geen dialoog en blokkeert niets. Google Analytics laadt pas nadat de plugin (meten.client.ts) 'ja' kreeg.
// Deze chunk wordt alleen opgehaald als de kaart nodig is (CookieBeheer).
import { COOKIE_TEKSTEN as T } from '~/cookie-teksten'

type Modus = 'vraag' | 'bevestiging' | 'instellingen'

const meten = useNuxtApp().$meten!
const { stand, sluit } = useCookieKaart()
const modus = ref<Modus>(stand.value === 'instellingen' ? 'instellingen' : 'vraag')
// 'geen': de melding na het sluiten van de instellingen zonder dat er een keuze is gemaakt
const bevestigd = ref<'ja' | 'nee' | 'geen' | null>(null)
const statusTekst = ref<string | null>(null)
const aan = computed(() => meten.keuze.value?.ga === 'ja')
const bevestigingTekst = computed(() =>
  bevestigd.value === 'ja'
    ? T.bevestigingJa
    : bevestigd.value === 'nee'
      ? T.bevestigingNee
      : T.bevestigingSluiten,
)

const kaart = ref<HTMLElement | null>(null)
const sluitKnop = ref<HTMLButtonElement | null>(null)
const id = useId()

// De bevestiging sluit vanzelf na ongeveer 8 seconden, maar niet zolang de muis in de kaart staat of de bezoeker met het
// toetsenbord in de kaart zit (dan is er geen haast): op het moment van sluiten kijken we daarnaar en wachten we anders
// nog eens 8 seconden. De focus die de kaart zelf op het kruisje zet na een klik met de muis telt niet mee.
let timer: ReturnType<typeof setTimeout> | undefined
let toetsenbord = false
const armTimer = () => {
  clearTimeout(timer)
  if (modus.value !== 'bevestiging') return
  timer = setTimeout(() => {
    const el = kaart.value
    if (el && (el.matches(':hover') || (toetsenbord && el.contains(document.activeElement))))
      armTimer()
    else sluitKaart(false)
  }, 8000)
}

// Een klik met de muis of een tik heeft `detail` 1 of meer; Enter of spatie op een knop geeft 0 (toetsenbord)
function kies(waarde: 'ja' | 'nee', e: MouseEvent) {
  meten.kies(waarde)
  bevestigd.value = waarde
  modus.value = 'bevestiging'
  toetsenbord = e.detail === 0
  armTimer()
  void nextTick(() => sluitKnop.value?.focus())
}

function wissel() {
  const nu = !aan.value
  meten.kies(nu ? 'ja' : 'nee')
  statusTekst.value = nu ? T.nuAan : T.nuUit
}

// Sluiten. Stond de focus in de kaart, dan gaat hij naar de plek waar de bezoeker vandaan kwam: het begin van de inhoud
// (na een keuze in de banner) of de knop in de voet (na de instellingen). Sluit de kaart vanzelf, dan blijft de focus waar hij is.
// Sluit de bezoeker de instellingen zonder dat er een keuze is gemaakt, dan komt eerst nog een korte melding dat er dan niets
// wordt gemeten (de tekst 'Bevestiging na Sluiten'); de focus gaat dan al naar de knop in de voet en de melding wordt voorgelezen.
function sluitKaart(focusTerug: boolean) {
  const metFocus = focusTerug || kaart.value?.contains(document.activeElement)
  const was = modus.value
  const terugNaarVoet = was === 'instellingen' || bevestigd.value === 'geen'
  if (was === 'instellingen' && meten.keuze.value === null) {
    bevestigd.value = 'geen'
    modus.value = 'bevestiging'
    stand.value = 'melding'
    toetsenbord = false
    armTimer()
  } else {
    sluit()
  }
  if (!metFocus) return
  void nextTick(() => {
    if (terugNaarVoet) document.getElementById('cookie-instellingen-knop')?.focus()
    else document.getElementById('inhoud')?.focus()
  })
}

// Muis of tik: de bezoeker gebruikt het toetsenbord niet (meer)
function opAanwijzer() {
  toetsenbord = false
}

function opToets(e: KeyboardEvent) {
  toetsenbord = true
  if (e.key === 'Escape' && modus.value !== 'vraag') sluitKaart(true)
}

// De voet en het scrollen houden rekening met de hoogte van de kaart (zolang hij open is), zodat de onderste regel van de
// voet en een veld met focus nooit onder de kaart blijven (WCAG 2.2, 2.4.11). Elke toestand is een nieuw element
// (`:key`), dus bij een wissel wordt opnieuw gemeten en waargenomen.
let waarnemer: ResizeObserver | undefined
function meetRuimte() {
  const el = kaart.value
  if (!el) return
  const onder = Number.parseFloat(getComputedStyle(el).bottom) || 0
  document.documentElement.style.setProperty(
    '--cookie-ruimte',
    `${Math.ceil(el.getBoundingClientRect().height + onder)}px`,
  )
}
function neemWaar() {
  waarnemer?.disconnect()
  meetRuimte()
  if (kaart.value) waarnemer?.observe(kaart.value)
}
watch(modus, () => void nextTick(neemWaar))

// 'Cookie-instellingen' in de voet tijdens de banner of de bevestiging: de kaart wordt de instellingen
watch(stand, (nieuw) => {
  if (nieuw !== 'instellingen' || modus.value === 'instellingen') return
  clearTimeout(timer)
  statusTekst.value = null
  modus.value = 'instellingen'
  void nextTick(() => kaart.value?.focus())
})

onMounted(() => {
  document.documentElement.classList.add('cookie-open')
  waarnemer = new ResizeObserver(meetRuimte)
  neemWaar()
  window.addEventListener('keydown', opToets)
  window.addEventListener('pointerdown', opAanwijzer)
  // Geopend vanuit de voet: de focus gaat naar de kaart. Bij de banner bij het eerste bezoek verplaatst de focus niet.
  if (modus.value === 'instellingen') void nextTick(() => kaart.value?.focus())
})

onBeforeUnmount(() => {
  clearTimeout(timer)
  waarnemer?.disconnect()
  window.removeEventListener('keydown', opToets)
  window.removeEventListener('pointerdown', opAanwijzer)
  document.documentElement.classList.remove('cookie-open')
  document.documentElement.style.removeProperty('--cookie-ruimte')
})
</script>

<template>
  <section
    ref="kaart"
    :key="modus"
    :class="['cookie', modus === 'bevestiging' && 'cookie--bevestiging']"
    :aria-labelledby="modus === 'bevestiging' ? undefined : `${id}-kop`"
    :aria-label="modus === 'bevestiging' ? T.voetKnop : undefined"
    tabindex="-1"
  >
    <!-- De banner bij het eerste bezoek. Geen kruisje: Weigeren is één klik en een derde knop maakt de keuze minder helder. -->
    <template v-if="modus === 'vraag'">
      <p :id="`${id}-kop`" class="cookie__kop">{{ T.kop }}</p>
      <p class="cookie__tekst">
        {{ T.uitleg }} {{ T.linkVoor }} <NuxtLink to="/privacy/">{{ T.linkTekst }}</NuxtLink>.
      </p>
      <div class="cookie__knoppen">
        <button type="button" class="cookie__knop" @click="kies('ja', $event)">
          {{ T.accepteren }}
        </button>
        <button type="button" class="cookie__knop" @click="kies('nee', $event)">
          {{ T.weigeren }}
        </button>
      </div>
    </template>

    <!-- Korte bevestiging na een keuze -->
    <template v-else-if="modus === 'bevestiging'">
      <svg class="cookie__vinkje" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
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
      <p class="cookie__tekst" role="status">
        {{ bevestigingTekst }}
      </p>
      <button
        ref="sluitKnop"
        type="button"
        class="cookie__sluit"
        :aria-label="T.sluiten"
        @click="sluitKaart(true)"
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
      <div class="cookie__titelrij">
        <p :id="`${id}-kop`" class="cookie__kop">{{ T.instellingenTitel }}</p>
        <button
          type="button"
          class="cookie__sluit"
          :aria-label="T.sluiten"
          @click="sluitKaart(true)"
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
      </div>
      <p :class="['cookie__stand', statusTekst && 'cookie__stand--klaar']" role="status">
        <svg
          v-if="statusTekst"
          class="cookie__vinkje cookie__vinkje--klein"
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
        <span>{{ statusTekst ?? (aan ? T.keuzeNuAan : T.keuzeNuUit) }}</span>
      </p>
      <!-- De regel kan het vinkvak in het label niet zien; het is een gewoon vinkvak in een label (zoals bij FormulierVeld) -->
      <!-- eslint-disable-next-line vuejs-accessibility/label-has-for -->
      <label class="cookie__rij">
        <span class="cookie__label">{{ T.schakelaar }}</span>
        <input
          type="checkbox"
          role="switch"
          v-bind="{ switch: '' }"
          class="cookie__schakelaar"
          :checked="aan"
          @change="wissel"
        />
      </label>
      <p class="cookie__tekst">{{ T.schakelaarUitleg }}</p>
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
  border: 1px solid var(--kleur-lichtgoud);
  border-radius: var(--radius-kaart);
  background: var(--kleur-wit);
  box-shadow: 0 0.5rem 2rem rgb(65 66 60 / 0.18);
  color: var(--tekst);
  font-size: var(--tekst-klein);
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

.cookie__kop {
  margin: 0 0 0.125rem;
  font-size: 1.0625rem;
  font-weight: var(--gewicht-vet);
  line-height: 1.5;
}

.cookie__tekst {
  margin: 0;
}

.cookie__tekst a {
  color: var(--link);
  text-underline-offset: 0.15em;
}

/* Accepteren en Weigeren: precies gelijk (vorm, maat, kleur, gewicht, rand), naast elkaar, even breed */
.cookie__knoppen {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.5rem;
  margin-block-start: 0.75rem;
}

.cookie__knop {
  min-block-size: 3rem;
  padding: 0.25rem 0.5rem;
  border: 2px solid var(--kleur-groen);
  border-radius: var(--radius-knop);
  background: var(--kleur-wit);
  color: var(--kleur-groen);
  font: inherit;
  font-size: 1.0625rem;
  font-weight: var(--gewicht-vet);
  cursor: pointer;
  transition: background-color 100ms;
}

.cookie__knop:hover {
  background: var(--kleur-groen);
  color: var(--kleur-wit);
}

.cookie__knop:active {
  background: var(--kleur-groen-diep);
  color: var(--kleur-wit);
}

/* Bevestiging: een lage kaart met vinkje, tekst en kruisje; groene rand met een dikke groene linkerrand, zoals 'gelukt' bij
   de formulieren */
.cookie--bevestiging {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  padding: 0.84375rem 0.5rem 0.84375rem 1.25rem;
  border-color: var(--kleur-groen);
  border-inline-start-width: 6px;
}

.cookie__vinkje {
  flex: none;
  inline-size: 1.25rem;
  block-size: 1.25rem;
  color: var(--kleur-groen);
}

.cookie--bevestiging .cookie__tekst {
  flex: 1;
}

/* Het kruisje ligt dicht bij de tekst (de tekst krijgt de ruimte, zodat hij op een telefoon in drie regels past) */
.cookie--bevestiging .cookie__sluit {
  margin-inline-start: -0.5rem;
}

/* Kruisje: 44 x 44 px */
.cookie__sluit {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  inline-size: var(--doel-min);
  block-size: var(--doel-min);
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--tekst);
  cursor: pointer;
}

.cookie__sluit:hover {
  background: var(--kleur-creme);
}

.cookie__sluit svg {
  inline-size: 1.25rem;
  block-size: 1.25rem;
}

/* Instellingen */
.cookie__titelrij {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  justify-content: space-between;
  margin-block: -0.25rem 0;
}

.cookie__titelrij .cookie__kop {
  margin: 0;
}

.cookie__titelrij .cookie__sluit {
  margin-inline-end: -0.5rem;
}

.cookie__stand {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  margin: 0;
  color: var(--tekst-zacht);
}

.cookie__stand--klaar {
  color: var(--kleur-groen);
  font-weight: var(--gewicht-vet);
}

.cookie__vinkje--klein {
  inline-size: 1.125rem;
  block-size: 1.125rem;
}

/* De hele rij (tekst en schakelaar) is aan te klikken, 44 px hoog */
.cookie__rij {
  display: flex;
  gap: 1rem;
  align-items: center;
  justify-content: space-between;
  min-block-size: var(--doel-min);
  margin-block: 0.125rem;
  cursor: pointer;
}

.cookie__label {
  font-size: 1.0625rem;
  font-weight: var(--gewicht-vet);
}

/* Schakelaar 52 x 32 px (een gewoon vinkvak met role switch, zodat de hele rij en de spatiebalk vanzelf werken; het `switch`-attribuut geeft Safari 17.4 en hoger de eigen schakelaar-semantiek, in de andere browsers is dit de opgemaakte terugval uit de richtlijn). Uit: wit met grijze rand en bolletje (6,7:1 op wit). Aan: groen vlak, wit bolletje (6,1:1). De stand
   staat daarnaast altijd ook in tekst. */
.cookie__schakelaar {
  position: relative;
  flex: none;
  appearance: none;
  margin: 0;
  inline-size: 3.25rem;
  block-size: 2rem;
  padding: 0;
  border: 2px solid var(--tekst-zacht);
  border-radius: 1rem;
  background: var(--kleur-wit);
  cursor: pointer;
}

.cookie__schakelaar::after {
  content: '';
  position: absolute;
  inset-block-start: 50%;
  inset-inline-start: 0.25rem;
  inline-size: 1.25rem;
  block-size: 1.25rem;
  border-radius: 50%;
  background: var(--tekst-zacht);
  translate: 0 -50%;
}

.cookie__schakelaar:checked {
  border-color: var(--kleur-groen);
  background: var(--kleur-groen);
}

.cookie__schakelaar:checked::after {
  background: var(--kleur-wit);
  translate: 1.25rem -50%;
}

@media (prefers-reduced-motion: no-preference) {
  .cookie__schakelaar,
  .cookie__schakelaar::after {
    transition:
      translate 150ms,
      background-color 150ms;
  }
}
</style>
