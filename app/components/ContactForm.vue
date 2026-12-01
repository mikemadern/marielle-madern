<script setup lang="ts">
// Het contactformulier: een algemene vraag of een boeking (design/contactformulier.md). Het verstuurt naar
// POST /api/contact (worker/contact.mjs). Er wordt niets in de browser bewaard: wat de bezoeker invult staat alleen in
// de velden en in dat ene verzoek.
//
// Zelfde bouwstenen als het formulier voor de bladmuziek: Turnstile laadt pas als het formulier wordt gebruikt
// (`useTurnstile`, actie `contact`), het versturen met de toestanden (`useFormulierVerzending`), `FormulierVeld`
// en `FormulierMelding`.
import { BOOKING_FIELDS, MAIL, TEXTS } from '~/contact-texts'

const T = TEXTS
const F = TEXTS.errors

type FormError = 'nameEmpty' | 'emailEmpty' | 'emailInvalid' | 'messageEmpty'

const onderwerp = ref<'vraag' | 'boeking'>('vraag')
const naam = ref('')
const email = ref('')
const bericht = ref('')
// Wat bij een boeking is ingevuld blijft bewaard als de bezoeker even terugwisselt, maar gaat alleen mee bij 'Boeking'
const boeking = reactive<Record<string, string>>(
  Object.fromEntries(BOOKING_FIELDS.map((v) => [v.key, ''])),
)
const website = ref('') // verborgen veld tegen spam: een mens vult het niet in
// Pas na het laden van de pagina (hydratatie) kan het formulier worden gebruikt; tot dan staan de velden uit.
const ready = ref(false)
const nameError = ref<FormError | null>(null)
const emailError = ref<FormError | null>(null)
const messageError = ref<FormError | null>(null)

const nameField = ref<HTMLInputElement | null>(null)
const emailField = ref<HTMLInputElement | null>(null)
const messageField = ref<HTMLTextAreaElement | null>(null)
const bevestiging = ref<HTMLElement | null>(null)
const widgetSpot = ref<HTMLElement | null>(null)
const valField = ref<HTMLInputElement | null>(null)

const explanationId = 'contact-uitleg'

const { checkOpen, load, getToken, newToken, cleanUp } = useTurnstile({
  action: 'contact',
  spot: widgetSpot,
})

onMounted(() => {
  ready.value = true
})

const EMAIL_LINE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Een melding bij een veld verdwijnt zodra het veld klopt (niet bij elke toetsaanslag een nieuwe fout tonen)
watch(naam, (v) => {
  if (nameError.value && v.trim()) nameError.value = null
})
watch(email, (v) => {
  if (emailError.value && EMAIL_LINE.test(v.trim())) emailError.value = null
})
watch(bericht, (v) => {
  if (messageError.value && v.trim()) messageError.value = null
})

function check(): boolean {
  const e = email.value.trim()
  nameError.value = naam.value.trim() ? null : 'nameEmpty'
  emailError.value = !e ? 'emailEmpty' : EMAIL_LINE.test(e) ? null : 'emailInvalid'
  messageError.value = bericht.value.trim() ? null : 'messageEmpty'
  return !nameError.value && !emailError.value && !messageError.value
}

async function toFirstError() {
  await nextTick()
  if (nameError.value) nameField.value?.focus()
  else if (emailError.value) emailField.value?.focus()
  else if (messageError.value) messageField.value?.focus()
}

const { busy, done, later, melding, send } = useFormSubmission({
  path: '/api/contact',
  turnstile: { getToken, newToken, cleanUp },
  valField,
  website,
  bevestiging,
  validate: check,
  toFirstError,
  body: (token, val) => ({
    onderwerp: onderwerp.value,
    naam: naam.value,
    email: email.value,
    bericht: bericht.value,
    ...(onderwerp.value === 'boeking' ? boeking : {}),
    token,
    website: val,
  }),
  // De server keurde een veld af: de fout staat dan bij dat veld (de boekingsvelden en het onderwerp kunnen niet
  // fout gaan door wat de bezoeker kan intikken: de velden hebben dezelfde maxima als de Worker)
  serverFieldError: (veld) => {
    if (veld === 'naam') nameError.value = 'nameEmpty'
    else if (veld === 'email') emailError.value = 'emailInvalid'
    else if (veld === 'bericht') messageError.value = 'messageEmpty'
    else return false
    return true
  },
})

// De boekingsvelden in paren (twee kolommen vanaf 768 px)
const pairs = BOOKING_FIELDS.map((_, i) => BOOKING_FIELDS.slice(i * 2, i * 2 + 2)).filter(
  (p) => p.length,
)
</script>

<template>
  <section class="contact" aria-label="Contactformulier">
    <div v-if="done" class="card">
      <FormMessage ref="bevestiging" soort="good" role="status" tabindex="-1">
        <p v-if="later">{{ T.confirmationLater }}</p>
        <div v-else>
          <p class="message__heading">{{ T.confirmationHeading }}</p>
          <p>{{ T.bevestiging }}</p>
        </div>
      </FormMessage>
    </div>

    <form
      v-else
      class="card"
      method="post"
      action="/api/contact"
      novalidate
      @submit.prevent="send"
      @focusin="load"
    >
      <!-- Alleen tekst in noscript (geen elementen): anders klopt de hydratatie niet met wat de browser ziet -->
      <noscript class="card__line">{{ T.withoutScript }}</noscript>
      <!-- Laadt het script niet, dan staat er een formulier dat niets doet: na een paar seconden verschijnt dan
           dezelfde uitleg (alleen CSS, dus geen hydratatieverschil). Is de pagina geladen, dan verdwijnt deze regel. -->
      <p v-if="!ready" class="card__line with-out-script">{{ T.withoutScript }}</p>

      <fieldset class="consent">
        <legend class="consent__heading">{{ T.onderwerp }}</legend>
        <div class="consent__rows">
          <label for="contact-subject-question" class="consent__row">
            <input
              id="contact-subject-question"
              v-model="onderwerp"
              class="consent__input"
              type="radio"
              name="onderwerp"
              value="vraag"
              :disabled="!ready"
            />
            <span>{{ T.vraag }}</span>
          </label>
          <label for="contact-subject-booking" class="consent__row">
            <input
              id="contact-subject-booking"
              v-model="onderwerp"
              class="consent__input"
              type="radio"
              name="onderwerp"
              value="boeking"
              :disabled="!ready"
            />
            <span>{{ T.boeking }}</span>
          </label>
        </div>
      </fieldset>

      <div v-if="onderwerp === 'boeking'" class="group">
        <fieldset class="group__set" aria-describedby="contact-booking-line">
          <legend class="consent__heading group__heading">{{ T.bookingHeading }}</legend>
          <p id="contact-booking-line" class="group__line">{{ T.bookingLine }}</p>
          <div v-for="(paar, i) in pairs" :key="i" class="pair">
            <FormField
              v-for="v in paar"
              :id="`contact-${v.key}`"
              :key="v.key"
              :error-id="`contact-${v.key}-error`"
              :label="v.label"
              :help="v.help"
            >
              <input
                :id="`contact-${v.key}`"
                v-model="boeking[v.key]"
                class="field__input"
                type="text"
                :name="v.key"
                autocomplete="off"
                enterkeyhint="next"
                :maxlength="v.max"
                :disabled="!ready"
                :aria-describedby="`contact-${v.key}-help`"
              />
            </FormField>
          </div>
        </fieldset>
      </div>

      <FormField
        id="contact-name"
        error-id="contact-name-error"
        :label="T.naam"
        :fout="nameError ? F[nameError] : null"
      >
        <input
          id="contact-name"
          ref="nameField"
          v-model="naam"
          class="field__input"
          type="text"
          name="naam"
          autocomplete="name"
          enterkeyhint="next"
          maxlength="100"
          required
          :disabled="!ready"
          :aria-invalid="nameError ? 'true' : 'false'"
          :aria-describedby="nameError ? 'contact-name-error' : undefined"
        />
      </FormField>

      <FormField
        id="contact-email"
        error-id="contact-email-error"
        :label="T.email"
        :fout="emailError ? F[emailError] : null"
      >
        <input
          id="contact-email"
          ref="emailField"
          v-model="email"
          class="field__input"
          type="email"
          name="email"
          autocomplete="email"
          autocapitalize="none"
          autocorrect="off"
          spellcheck="false"
          enterkeyhint="next"
          maxlength="254"
          required
          :disabled="!ready"
          :aria-invalid="emailError ? 'true' : 'false'"
          :aria-describedby="emailError ? 'contact-email-error' : undefined"
        />
      </FormField>

      <FormField
        id="contact-message"
        error-id="contact-message-error"
        :label="T.bericht"
        :fout="messageError ? F[messageError] : null"
      >
        <textarea
          id="contact-message"
          ref="messageField"
          v-model="bericht"
          class="field__input field__input--text-area"
          name="bericht"
          maxlength="5000"
          required
          :disabled="!ready"
          :aria-invalid="messageError ? 'true' : 'false'"
          :aria-describedby="messageError ? 'contact-message-error' : undefined"
        />
      </FormField>

      <!-- Verborgen veld tegen spam: niet zichtbaar, niet in de tabvolgorde, niet voorgelezen -->
      <div class="honeypot" aria-hidden="true">
        <label for="contact-website"
          >Website
          <input
            id="contact-website"
            ref="valField"
            v-model="website"
            type="text"
            name="website"
            tabindex="-1"
            autocomplete="off"
            :disabled="!ready"
          />
        </label>
      </div>

      <!-- Hier zet Cloudflare het controlevak neer, alleen als het een controle vraagt -->
      <div ref="widgetSpot" :class="['widget', checkOpen && 'widget--open']" />

      <div role="alert" class="holder">
        <FormMessage v-if="melding" soort="error">
          <p v-if="melding === 'teVaak'">{{ F.tooOften }}</p>
          <p v-else-if="melding === 'druk'">
            {{ F.busy }}<a :href="`mailto:${MAIL}`">{{ MAIL }}</a
            >{{ F.busyAfter }}
          </p>
          <p v-else>
            {{ F.error }}<a :href="`mailto:${MAIL}`">{{ MAIL }}</a
            >{{ F.errorAfter }}
          </p>
        </FormMessage>
      </div>

      <button
        type="submit"
        class="button card__button"
        :disabled="!ready"
        :aria-disabled="busy ? 'true' : undefined"
      >
        <template v-if="busy">
          <span class="button__circle" aria-hidden="true" />{{ T.buttonBusy }}
        </template>
        <template v-else>{{ T.button }}</template>
      </button>

      <p :id="explanationId" class="card__explanation">
        {{ T.explanationFor }}<NuxtLink to="/privacy/">{{ T.explanationLink }}</NuxtLink
        >{{ T.explanationAfter }}
      </p>
    </form>
  </section>
</template>

<style scoped>
/* De crème kaart: 600 px breed (de tekstkolom), binnenruimte 40 px, op mobiel 24 / 20 */
.card {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  padding: 1.5rem 1.25rem;
  border-radius: 1rem;
  background: var(--color-cream);
}

@media (min-width: 48rem) {
  .card {
    padding: 2.5rem;
  }
}

.card__line,
.card__explanation {
  margin: 0;
}

.card__explanation {
  font-size: var(--text-small);
  line-height: 1.5;
}

.card__explanation a {
  color: var(--link);
  text-underline-offset: 0.15em;
}

/* Het verborgen veld tegen spam */
.honeypot {
  position: absolute;
  inset-inline-start: -10000px;
  inline-size: 1px;
  block-size: 1px;
  overflow: hidden;
}

/* De keuze: gewone keuzerondjes in een fieldset. Elke rij is 44 px hoog en aan te tikken, het rondje is 24 px.
   Op de telefoon onder elkaar, vanaf 768 px naast elkaar. */
.consent,
.group__set {
  min-inline-size: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.consent__heading {
  padding: 0;
  margin-block-end: 0.5rem;
  font-weight: var(--weight-bold);
}

.consent__rows {
  display: flex;
  flex-direction: column;
}

@media (min-width: 48rem) {
  .consent__rows {
    flex-direction: row;
    gap: 2rem;
  }
}

.consent__row {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  min-block-size: var(--target-min);
  cursor: pointer;
}

.consent__input {
  flex: none;
  inline-size: 1.5rem;
  block-size: 1.5rem;
  margin: 0;
  accent-color: var(--color-terracotta-deep);
}

/* De boekingsvelden: een groep tussen twee dunne lijnen. Er is geen beweging van de hoogte: de groep staat er in één
   keer. Zonder 'minder beweging' komt hij zacht in beeld (alleen de doorzichtigheid, 150 ms). */
.group {
  padding-block: 1rem 1.5rem;
  border-block: 1px solid var(--color-light-gold);
}

@media (prefers-reduced-motion: no-preference) {
  .group {
    animation: appear 150ms ease-out;
  }
}

@keyframes appear {
  from {
    opacity: 0;
  }
}

.group__heading {
  margin-block-end: 0.25rem;
}

.group__line {
  margin: 0 0 1.25rem;
  font-size: var(--text-small);
  line-height: 1.5;
}

.pair {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.pair + .pair {
  margin-block-start: 1.25rem;
}

/* Vanaf 768 px twee kolommen (elk 250 px bij een kaart van 600 px); label, hulptekst en veld van een paar staan op
   één lijn, ook als de hulpteksten verschillend lang zijn (subgrid, in FormulierVeld) */
@media (min-width: 48rem) {
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0 1.25rem;
  }
}

/* De uitleg bij een formulier dat niet laadt: onzichtbaar en zonder ruimte, en na 6 seconden zichtbaar (alleen als de
   pagina dan nog niet is geladen). Zonder JavaScript staat de noscript-regel er al; dan blijft deze regel weg. */
.with-out-script {
  margin-block-end: -1.25rem;
  block-size: 0;
  overflow: hidden;
  visibility: hidden;
  animation: show-explanation 0.01s 6s forwards;
}

@keyframes show-explanation {
  to {
    margin-block-end: 0;
    block-size: auto;
    overflow: visible;
    visibility: visible;
  }
}

@media (scripting: none) {
  .with-out-script {
    display: none;
  }
}

/* De melding-houder is er altijd (voor schermlezers) maar neemt geen ruimte als hij leeg is */
.holder:not(:has(.message)) {
  margin-block-end: -1.25rem;
}

/* Alleen ruimte als Cloudflare een controlevak neerzet */
.widget:not(.widget--open) {
  margin-block-end: -1.25rem;
}

/* De knop is op mobiel zo breed als de kaart */
.card__button {
  inline-size: 100%;
  padding-inline: 1rem;
  border: 0;
  font: inherit;
  cursor: pointer;
}

.card__button[aria-disabled='true'] {
  cursor: progress;
}

@media (min-width: 48rem) {
  .card__button {
    align-self: flex-start;
    inline-size: auto;
    padding-inline: 1.875rem;
  }
}

.button__circle {
  inline-size: 1.25rem;
  block-size: 1.25rem;
  margin-inline-end: 0.75rem;
  border: 3px solid rgb(255 255 255 / 0.4);
  border-block-start-color: var(--color-white);
  border-radius: 50%;
  animation: spin 0.9s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

/* Voor wie minder beweging wil: het rondje staat stil, de tekst zegt genoeg */
@media (prefers-reduced-motion: reduce) {
  .button__circle {
    animation: none;
  }
}
</style>
