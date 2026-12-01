<script setup lang="ts">
// Het formulier om de bladmuziek van een nummer per e-mail te vragen (design/bladmuziek-formulier.md).
// Het verstuurt naar POST /api/bladmuziek (worker/sheet-music.mjs). Er wordt niets in de browser bewaard:
// naam en adres staan alleen in de velden en in dat ene verzoek.
//
// Cloudflare Turnstile laadt pas als het formulier wordt gebruikt (focus in het formulier of een klik op de
// koppeling erheen), zoals de YouTube-speler pas na een klik laadt. De actie `bladmuziek` hoort bij de controle
// in de Worker. Het laden van Turnstile (`useTurnstile`) en het versturen met de toestanden van het formulier
// (`useFormulierVerzending`) zijn gedeeld met de andere formulieren van de site.
import { MAIL, TEXTS } from '~/sheet-music-texts'

const props = defineProps<{ nummer: string; title: string }>()

const T = TEXTS
const F = TEXTS.errors

type FormError = 'nameEmpty' | 'emailEmpty' | 'emailInvalid'

const naam = ref('')
const email = ref('')
const nieuwsbrief = ref(false)
const website = ref('') // verborgen veld tegen spam: een mens vult het niet in
// Pas na het laden van de pagina (hydratatie) kan het formulier worden gebruikt; tot dan staan de velden uit.
// Zonder JavaScript of voor het laden kan er dus niets worden verstuurd, ook niet als GET met naam en adres in het adres.
const ready = ref(false)
const nameError = ref<FormError | null>(null)
const emailError = ref<FormError | null>(null)

const nameField = ref<HTMLInputElement | null>(null)
const emailField = ref<HTMLInputElement | null>(null)
const bevestiging = ref<HTMLElement | null>(null)
const widgetSpot = ref<HTMLElement | null>(null)
const valField = ref<HTMLInputElement | null>(null)

const explanationId = 'bladmuziek-uitleg'

const { checkOpen, load, getToken, newToken, cleanUp } = useTurnstile({
  action: 'bladmuziek',
  spot: widgetSpot,
})

// De koppeling bij de luisterbalk roept dit aan: laden, zodat het widget klaar is als het formulier in beeld is
defineExpose({ load })

onMounted(() => {
  ready.value = true
  if (location.hash === '#sheet-music') void load()
})

const EMAIL_LINE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Een melding bij een veld verdwijnt zodra het veld klopt (niet bij elke toetsaanslag een nieuwe fout tonen)
watch(naam, (v) => {
  if (nameError.value && v.trim()) nameError.value = null
})
watch(email, (v) => {
  if (emailError.value && EMAIL_LINE.test(v.trim())) emailError.value = null
})

function check(): boolean {
  const n = naam.value.replace(/\s+/g, ' ').trim()
  const e = email.value.trim()
  nameError.value = n ? null : 'nameEmpty'
  emailError.value = !e ? 'emailEmpty' : EMAIL_LINE.test(e) ? null : 'emailInvalid'
  return !nameError.value && !emailError.value
}

async function toFirstError() {
  await nextTick()
  if (nameError.value) nameField.value?.focus()
  else if (emailError.value) emailField.value?.focus()
}

const { busy, done, melding, send } = useFormSubmission({
  path: '/api/bladmuziek',
  turnstile: { getToken, newToken, cleanUp },
  valField,
  website,
  bevestiging,
  validate: check,
  toFirstError,
  body: (token, val) => ({
    naam: naam.value,
    email: email.value,
    nieuwsbrief: nieuwsbrief.value,
    nummer: props.nummer,
    token,
    website: val,
  }),
  // De server keurde de naam of het adres af: de fout staat dan bij dat veld
  serverFieldError: (veld) => {
    if (veld === 'naam') nameError.value = 'nameEmpty'
    else if (veld === 'email') emailError.value = 'emailInvalid'
    else return false
    return true
  },
})
</script>

<template>
  <section id="sheet-music" class="sheet-music" aria-labelledby="sheet-music-heading">
    <HeadingBlock :heading="T.heading" heading-id="sheet-music-heading" />

    <div v-if="done" class="card">
      <FormMessage ref="bevestiging" soort="good" role="status" tabindex="-1">
        <div>
          <p class="message__heading">{{ T.confirmationHeading }}</p>
          <p>{{ T.bevestiging }}</p>
        </div>
      </FormMessage>
    </div>

    <form
      v-else
      class="card"
      method="post"
      action="/api/bladmuziek"
      novalidate
      @submit.prevent="send"
      @focusin="load"
    >
      <p class="card__line">{{ T.line }}</p>
      <!-- Alleen tekst in noscript (geen elementen): anders klopt de hydratatie niet met wat de browser ziet -->
      <noscript class="card__line"
        >{{ T.withoutScript }}{{ MAIL }}{{ T.withoutScriptAfter }}</noscript
      >
      <!-- Laadt het script niet (storing, geblokkeerd bestand), dan staat er een formulier dat niets doet: na een
           paar seconden verschijnt dan dezelfde uitleg (alleen CSS, zonder script, dus geen hydratatieverschil).
           Is de pagina geladen, dan verdwijnt deze regel. -->
      <p v-if="!ready" class="card__line with-out-script">
        {{ T.withoutScript }}{{ MAIL }}{{ T.withoutScriptAfter }}
      </p>

      <FormField
        id="sheet-music-name"
        error-id="sheet-music-name-error"
        :label="T.naam"
        :fout="nameError ? F[nameError] : null"
      >
        <input
          id="sheet-music-name"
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
          :aria-describedby="nameError ? 'sheet-music-name-error' : undefined"
        />
      </FormField>

      <FormField
        id="sheet-music-email"
        error-id="sheet-music-email-error"
        :label="T.email"
        :fout="emailError ? F[emailError] : null"
      >
        <input
          id="sheet-music-email"
          ref="emailField"
          v-model="email"
          class="field__input"
          type="email"
          name="email"
          autocomplete="email"
          autocapitalize="none"
          autocorrect="off"
          spellcheck="false"
          enterkeyhint="send"
          maxlength="254"
          required
          :disabled="!ready"
          :aria-invalid="emailError ? 'true' : 'false'"
          :aria-describedby="
            emailError ? `sheet-music-email-error ${explanationId}` : explanationId
          "
        />
      </FormField>

      <!-- Verborgen veld tegen spam: niet zichtbaar, niet in de tabvolgorde, niet voorgelezen -->
      <div class="honeypot" aria-hidden="true">
        <label for="sheet-music-website"
          >Website
          <input
            id="sheet-music-website"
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

      <div class="check-box">
        <label for="sheet-music-newsletter" class="check-box__row">
          <input
            id="sheet-music-newsletter"
            v-model="nieuwsbrief"
            class="check-box__input"
            type="checkbox"
            name="nieuwsbrief"
            :disabled="!ready"
            :aria-label="T.newsletterAria"
          />
          <span>{{ T.nieuwsbrief }}</span>
        </label>
        <p class="check-box__explanation">{{ T.newsletterExplanation }}</p>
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
        :aria-label="busy ? undefined : `${T.button} van ${title}`"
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
.sheet-music {
  scroll-margin-block-start: 2rem;
}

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

/* Het vakje: de hele rij is aan te tikken (44 px hoog), het vakje zelf is 24 px */
.check-box__row {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  min-block-size: var(--target-min);
  cursor: pointer;
}

.check-box__input {
  flex: none;
  inline-size: 1.5rem;
  block-size: 1.5rem;
  margin: 0;
  accent-color: var(--color-terracotta-deep);
}

.check-box__explanation {
  margin: 0.25rem 0 0;
  padding-inline-start: 2.25rem;
  font-size: var(--text-small);
  line-height: 1.5;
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

/* Alleen ruimte als Cloudflare een controlevak neerzet: zonder controlevak neemt het geen plaats in
   (de 20 px tussen de onderdelen valt dan weg) */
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
