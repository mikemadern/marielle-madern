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
    <div v-if="done" class="kaart">
      <FormMessage ref="bevestiging" soort="goed" role="status" tabindex="-1">
        <p v-if="later">{{ T.confirmationLater }}</p>
        <div v-else>
          <p class="melding__kop">{{ T.confirmationHeading }}</p>
          <p>{{ T.bevestiging }}</p>
        </div>
      </FormMessage>
    </div>

    <form
      v-else
      class="kaart"
      method="post"
      action="/api/contact"
      novalidate
      @submit.prevent="send"
      @focusin="load"
    >
      <!-- Alleen tekst in noscript (geen elementen): anders klopt de hydratatie niet met wat de browser ziet -->
      <noscript class="kaart__regel">{{ T.withoutScript }}</noscript>
      <!-- Laadt het script niet, dan staat er een formulier dat niets doet: na een paar seconden verschijnt dan
           dezelfde uitleg (alleen CSS, dus geen hydratatieverschil). Is de pagina geladen, dan verdwijnt deze regel. -->
      <p v-if="!ready" class="kaart__regel zonder-script">{{ T.withoutScript }}</p>

      <fieldset class="keuze">
        <legend class="keuze__kop">{{ T.onderwerp }}</legend>
        <div class="keuze__rijen">
          <label for="contact-onderwerp-vraag" class="keuze__rij">
            <input
              id="contact-onderwerp-vraag"
              v-model="onderwerp"
              class="keuze__invoer"
              type="radio"
              name="onderwerp"
              value="vraag"
              :disabled="!ready"
            />
            <span>{{ T.vraag }}</span>
          </label>
          <label for="contact-onderwerp-boeking" class="keuze__rij">
            <input
              id="contact-onderwerp-boeking"
              v-model="onderwerp"
              class="keuze__invoer"
              type="radio"
              name="onderwerp"
              value="boeking"
              :disabled="!ready"
            />
            <span>{{ T.boeking }}</span>
          </label>
        </div>
      </fieldset>

      <div v-if="onderwerp === 'boeking'" class="groep">
        <fieldset class="groep__set" aria-describedby="contact-boeking-regel">
          <legend class="keuze__kop groep__kop">{{ T.bookingHeading }}</legend>
          <p id="contact-boeking-regel" class="groep__regel">{{ T.bookingLine }}</p>
          <div v-for="(paar, i) in pairs" :key="i" class="paar">
            <FormField
              v-for="v in paar"
              :id="`contact-${v.key}`"
              :key="v.key"
              :error-id="`contact-${v.key}-fout`"
              :label="v.label"
              :help="v.help"
            >
              <input
                :id="`contact-${v.key}`"
                v-model="boeking[v.key]"
                class="veld__invoer"
                type="text"
                :name="v.key"
                autocomplete="off"
                enterkeyhint="next"
                :maxlength="v.max"
                :disabled="!ready"
                :aria-describedby="`contact-${v.key}-hulp`"
              />
            </FormField>
          </div>
        </fieldset>
      </div>

      <FormField
        id="contact-naam"
        error-id="contact-naam-fout"
        :label="T.naam"
        :fout="nameError ? F[nameError] : null"
      >
        <input
          id="contact-naam"
          ref="nameField"
          v-model="naam"
          class="veld__invoer"
          type="text"
          name="naam"
          autocomplete="name"
          enterkeyhint="next"
          maxlength="100"
          required
          :disabled="!ready"
          :aria-invalid="nameError ? 'true' : 'false'"
          :aria-describedby="nameError ? 'contact-naam-fout' : undefined"
        />
      </FormField>

      <FormField
        id="contact-email"
        error-id="contact-email-fout"
        :label="T.email"
        :fout="emailError ? F[emailError] : null"
      >
        <input
          id="contact-email"
          ref="emailField"
          v-model="email"
          class="veld__invoer"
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
          :aria-describedby="emailError ? 'contact-email-fout' : undefined"
        />
      </FormField>

      <FormField
        id="contact-bericht"
        error-id="contact-bericht-fout"
        :label="T.bericht"
        :fout="messageError ? F[messageError] : null"
      >
        <textarea
          id="contact-bericht"
          ref="messageField"
          v-model="bericht"
          class="veld__invoer veld__invoer--tekstvak"
          name="bericht"
          maxlength="5000"
          required
          :disabled="!ready"
          :aria-invalid="messageError ? 'true' : 'false'"
          :aria-describedby="messageError ? 'contact-bericht-fout' : undefined"
        />
      </FormField>

      <!-- Verborgen veld tegen spam: niet zichtbaar, niet in de tabvolgorde, niet voorgelezen -->
      <div class="val" aria-hidden="true">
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

      <div role="alert" class="houder">
        <FormMessage v-if="melding" soort="fout">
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
        class="knop kaart__knop"
        :disabled="!ready"
        :aria-disabled="busy ? 'true' : undefined"
      >
        <template v-if="busy">
          <span class="knop__rondje" aria-hidden="true" />{{ T.buttonBusy }}
        </template>
        <template v-else>{{ T.knop }}</template>
      </button>

      <p :id="explanationId" class="kaart__uitleg">
        {{ T.explanationFor }}<NuxtLink to="/privacy/">{{ T.explanationLink }}</NuxtLink
        >{{ T.explanationAfter }}
      </p>
    </form>
  </section>
</template>

<style scoped>
/* De crème kaart: 600 px breed (de tekstkolom), binnenruimte 40 px, op mobiel 24 / 20 */
.kaart {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  padding: 1.5rem 1.25rem;
  border-radius: 1rem;
  background: var(--kleur-creme);
}

@media (min-width: 48rem) {
  .kaart {
    padding: 2.5rem;
  }
}

.kaart__regel,
.kaart__uitleg {
  margin: 0;
}

.kaart__uitleg {
  font-size: var(--tekst-klein);
  line-height: 1.5;
}

.kaart__uitleg a {
  color: var(--link);
  text-underline-offset: 0.15em;
}

/* Het verborgen veld tegen spam */
.val {
  position: absolute;
  inset-inline-start: -10000px;
  inline-size: 1px;
  block-size: 1px;
  overflow: hidden;
}

/* De keuze: gewone keuzerondjes in een fieldset. Elke rij is 44 px hoog en aan te tikken, het rondje is 24 px.
   Op de telefoon onder elkaar, vanaf 768 px naast elkaar. */
.keuze,
.groep__set {
  min-inline-size: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.keuze__kop {
  padding: 0;
  margin-block-end: 0.5rem;
  font-weight: var(--gewicht-vet);
}

.keuze__rijen {
  display: flex;
  flex-direction: column;
}

@media (min-width: 48rem) {
  .keuze__rijen {
    flex-direction: row;
    gap: 2rem;
  }
}

.keuze__rij {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  min-block-size: var(--doel-min);
  cursor: pointer;
}

.keuze__invoer {
  flex: none;
  inline-size: 1.5rem;
  block-size: 1.5rem;
  margin: 0;
  accent-color: var(--kleur-terracotta-diep);
}

/* De boekingsvelden: een groep tussen twee dunne lijnen. Er is geen beweging van de hoogte: de groep staat er in één
   keer. Zonder 'minder beweging' komt hij zacht in beeld (alleen de doorzichtigheid, 150 ms). */
.groep {
  padding-block: 1rem 1.5rem;
  border-block: 1px solid var(--kleur-lichtgoud);
}

@media (prefers-reduced-motion: no-preference) {
  .groep {
    animation: komt-binnen 150ms ease-out;
  }
}

@keyframes komt-binnen {
  from {
    opacity: 0;
  }
}

.groep__kop {
  margin-block-end: 0.25rem;
}

.groep__regel {
  margin: 0 0 1.25rem;
  font-size: var(--tekst-klein);
  line-height: 1.5;
}

.paar {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.paar + .paar {
  margin-block-start: 1.25rem;
}

/* Vanaf 768 px twee kolommen (elk 250 px bij een kaart van 600 px); label, hulptekst en veld van een paar staan op
   één lijn, ook als de hulpteksten verschillend lang zijn (subgrid, in FormulierVeld) */
@media (min-width: 48rem) {
  .paar {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0 1.25rem;
  }
}

/* De uitleg bij een formulier dat niet laadt: onzichtbaar en zonder ruimte, en na 6 seconden zichtbaar (alleen als de
   pagina dan nog niet is geladen). Zonder JavaScript staat de noscript-regel er al; dan blijft deze regel weg. */
.zonder-script {
  margin-block-end: -1.25rem;
  block-size: 0;
  overflow: hidden;
  visibility: hidden;
  animation: toon-uitleg 0.01s 6s forwards;
}

@keyframes toon-uitleg {
  to {
    margin-block-end: 0;
    block-size: auto;
    overflow: visible;
    visibility: visible;
  }
}

@media (scripting: none) {
  .zonder-script {
    display: none;
  }
}

/* De melding-houder is er altijd (voor schermlezers) maar neemt geen ruimte als hij leeg is */
.houder:not(:has(.melding)) {
  margin-block-end: -1.25rem;
}

/* Alleen ruimte als Cloudflare een controlevak neerzet */
.widget:not(.widget--open) {
  margin-block-end: -1.25rem;
}

/* De knop is op mobiel zo breed als de kaart */
.kaart__knop {
  inline-size: 100%;
  padding-inline: 1rem;
  border: 0;
  font: inherit;
  cursor: pointer;
}

.kaart__knop[aria-disabled='true'] {
  cursor: progress;
}

@media (min-width: 48rem) {
  .kaart__knop {
    align-self: flex-start;
    inline-size: auto;
    padding-inline: 1.875rem;
  }
}

.knop__rondje {
  inline-size: 1.25rem;
  block-size: 1.25rem;
  margin-inline-end: 0.75rem;
  border: 3px solid rgb(255 255 255 / 0.4);
  border-block-start-color: var(--kleur-wit);
  border-radius: 50%;
  animation: draai 0.9s linear infinite;
}

@keyframes draai {
  to {
    transform: rotate(360deg);
  }
}

/* Voor wie minder beweging wil: het rondje staat stil, de tekst zegt genoeg */
@media (prefers-reduced-motion: reduce) {
  .knop__rondje {
    animation: none;
  }
}
</style>
