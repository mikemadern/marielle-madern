<script setup lang="ts">
// Het aanmeldformulier voor de nieuwsbrief in de strook bovenin de voet, op elke pagina (design/nieuwsbrief-aanmelden.md).
// Het verstuurt naar POST /api/nieuwsbrief (worker/newsletter.mjs): alleen het e-mailadres is verplicht, voornaam en
// achternaam zijn optioneel. Er wordt niets in de browser bewaard.
//
// De voet laadt dit onderdeel pas als het in beeld komt (`hydrate-on-visible`) en zonder preload; Turnstile laadt pas als
// het formulier wordt gebruikt (focus in het formulier), met de actie `nieuwsbrief`. Dezelfde bouwstenen als de andere
// formulieren: `useTurnstile`, `useFormulierVerzending`, `FormulierVeld` en `FormulierMelding`.
import { MAIL, TEXTS } from '~/newsletter-texts'

defineProps<{ labelledby?: string }>()

const T = TEXTS
const F = TEXTS.errors

type FormError = 'emailEmpty' | 'emailInvalid'

const voornaam = ref('')
const achternaam = ref('')
const email = ref('')
const website = ref('') // verborgen veld tegen spam: een mens vult het niet in
// Pas na het laden (hydratatie) kan het formulier worden gebruikt; tot dan staan de velden uit.
const ready = ref(false)
const emailError = ref<FormError | null>(null)

const emailField = ref<HTMLInputElement | null>(null)
const bevestiging = ref<HTMLElement | null>(null)
const widgetSpot = ref<HTMLElement | null>(null)
const valField = ref<HTMLInputElement | null>(null)

const { checkOpen, load, getToken, newToken, cleanUp } = useTurnstile({
  action: 'nieuwsbrief',
  spot: widgetSpot,
})

onMounted(() => {
  ready.value = true
})

const EMAIL_LINE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// De melding bij het adres verdwijnt zodra het adres klopt (niet bij elke toetsaanslag een nieuwe fout tonen)
watch(email, (v) => {
  if (emailError.value && EMAIL_LINE.test(v.trim())) emailError.value = null
})

// Alleen het e-mailadres kan een fout geven: lege naamvelden nooit, ingevulde namen blijven staan
function check(): boolean {
  const e = email.value.trim()
  emailError.value = !e ? 'emailEmpty' : EMAIL_LINE.test(e) ? null : 'emailInvalid'
  return !emailError.value
}

async function toFirstError() {
  await nextTick()
  if (emailError.value) emailField.value?.focus()
}

const { busy, done, later, melding, send } = useFormSubmission({
  path: '/api/nieuwsbrief',
  turnstile: { getToken, newToken, cleanUp },
  valField,
  website,
  bevestiging,
  validate: check,
  toFirstError,
  body: (token, val) => ({
    voornaam: voornaam.value,
    achternaam: achternaam.value,
    email: email.value,
    token,
    website: val,
  }),
  // De server keurde het adres af (bijvoorbeeld door Brevo): de fout staat dan bij het adres. Namen worden nooit afgekeurd.
  serverFieldError: (veld) => {
    if (veld !== 'email') return false
    emailError.value = 'emailInvalid'
    return true
  },
})
</script>

<template>
  <div v-if="done" class="newsletter">
    <FormMessage ref="bevestiging" soort="good" role="status" tabindex="-1">
      <div>
        <p class="message__heading">{{ T.confirmationHeading }}</p>
        <p>{{ later ? T.confirmationLater : T.bevestiging }}</p>
      </div>
    </FormMessage>
  </div>

  <form
    v-else
    class="newsletter"
    method="post"
    action="/api/nieuwsbrief"
    novalidate
    :aria-labelledby="labelledby"
    @submit.prevent="send"
    @focusin="load"
  >
    <!-- Alleen tekst in noscript (geen elementen): anders klopt de hydratatie niet met wat de browser ziet -->
    <noscript class="newsletter__line">{{ T.withoutScript }}</noscript>
    <!-- Laadt het script niet, dan staat er een formulier dat niets doet: na een paar seconden verschijnt dan dezelfde
         uitleg (alleen CSS, dus geen hydratatieverschil). Is de pagina geladen, dan verdwijnt deze regel. -->
    <p v-if="!ready" class="newsletter__line with-out-script">{{ T.withoutScript }}</p>

    <div class="newsletter__names">
      <FormField
        id="newsletter-first-name"
        error-id="newsletter-first-name-error"
        :label="T.voornaam"
        :optional="T.optional"
      >
        <input
          id="newsletter-first-name"
          v-model="voornaam"
          class="field__input"
          type="text"
          name="voornaam"
          autocomplete="given-name"
          enterkeyhint="next"
          maxlength="60"
          :disabled="!ready"
        />
      </FormField>
      <FormField
        id="newsletter-last-name"
        error-id="newsletter-last-name-error"
        :label="T.achternaam"
        :optional="T.optional"
      >
        <input
          id="newsletter-last-name"
          v-model="achternaam"
          class="field__input"
          type="text"
          name="achternaam"
          autocomplete="family-name"
          enterkeyhint="next"
          maxlength="60"
          :disabled="!ready"
        />
      </FormField>
    </div>

    <FormField
      id="newsletter-email"
      error-id="newsletter-email-error"
      :label="T.email"
      :fout="emailError ? F[emailError] : null"
    >
      <input
        id="newsletter-email"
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
          emailError ? 'newsletter-email-error newsletter-explanation' : 'newsletter-explanation'
        "
      />
    </FormField>

    <!-- Verborgen veld tegen spam: niet zichtbaar, niet in de tabvolgorde, niet voorgelezen -->
    <div class="honeypot" aria-hidden="true">
      <label for="newsletter-website"
        >Website
        <input
          id="newsletter-website"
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
      class="button newsletter__button"
      :disabled="!ready"
      :aria-disabled="busy ? 'true' : undefined"
    >
      <template v-if="busy">
        <span class="button__circle" aria-hidden="true" />{{ T.buttonBusy }}
      </template>
      <template v-else>{{ T.button }}</template>
    </button>

    <p id="newsletter-explanation" class="newsletter__explanation">
      {{ T.explanationFor }}<NuxtLink to="/privacy/">{{ T.explanationLink }}</NuxtLink
      >{{ T.explanationAfter }}
    </p>
  </form>
</template>
