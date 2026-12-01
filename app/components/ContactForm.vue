<script setup lang="ts">
// The contact form: a general question or a booking (design/contactformulier.md). It sends to
// POST /api/contact (worker/contact.mjs). Nothing is stored in the browser: what the visitor fills in is only in
// the fields and in that one request.
//
// The same building blocks as the sheet music form: Turnstile only loads when the form is used
// (`useTurnstile`, action `contact`), sending with the states (`useFormSubmission`), `FormField`
// and `FormMessage`.
import { BOOKING_FIELDS, MAIL, TEXTS } from '~/contact-texts'
import { THANKS_PATHS } from '~/thanks-paths'

const T = TEXTS
const F = TEXTS.errors

type FormError = 'nameEmpty' | 'emailEmpty' | 'emailInvalid' | 'messageEmpty'

const subject = ref<'question' | 'booking'>('question')
const name = ref('')
const email = ref('')
const message = ref('')
// What was filled in for a booking is kept if the visitor switches back for a moment, but is only sent with 'Boeking'
const booking = reactive<Record<string, string>>(
  Object.fromEntries(BOOKING_FIELDS.map((v) => [v.key, ''])),
)
// The box for the newsletter: never ticked in advance (also not after an error or when coming back to the page)
const newsletter = ref(false)
const website = ref('') // hidden field against spam: a human does not fill it in
// Only after the page has loaded (hydration) can the form be used; until then the fields are off.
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

const {
  checkOpen,
  load: loadTurnstile,
  getToken,
  newToken,
  cleanUp,
} = useTurnstile({
  action: 'contact',
  spot: widgetSpot,
})
// The form is being used: fetch the thank-you page already (its chunk and its data, a few kilobytes), so that the transition after
// sending is almost direct. Without them the form shows its own confirmation (app/utils/thanks-transition.ts)
const load = () => {
  void prepareThanksPage(THANKS_PATHS.contact)
  return loadTurnstile()
}

onMounted(() => {
  ready.value = true
})

const EMAIL_LINE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// A message at a field disappears as soon as the field is right (do not show a new error on every key press)
watch(name, (v) => {
  if (nameError.value && v.trim()) nameError.value = null
})
watch(email, (v) => {
  if (emailError.value && EMAIL_LINE.test(v.trim())) emailError.value = null
})
watch(message, (v) => {
  if (messageError.value && v.trim()) messageError.value = null
})

function check(): boolean {
  const e = email.value.trim()
  nameError.value = name.value.trim() ? null : 'nameEmpty'
  emailError.value = !e ? 'emailEmpty' : EMAIL_LINE.test(e) ? null : 'emailInvalid'
  messageError.value = message.value.trim() ? null : 'messageEmpty'
  return !nameError.value && !emailError.value && !messageError.value
}

async function toFirstError() {
  await nextTick()
  if (nameError.value) nameField.value?.focus()
  else if (emailError.value) emailField.value?.focus()
  else if (messageError.value) messageField.value?.focus()
}

const { busy, done, delayed, newsletterSubscribed, melding, send } = useFormSubmission({
  path: '/api/contact',
  turnstile: { getToken, newToken, cleanUp },
  valField,
  website,
  bevestiging,
  validate: check,
  toFirstError,
  body: (token, val) => ({
    subject: subject.value,
    name: name.value,
    email: email.value,
    message: message.value,
    ...(subject.value === 'booking' ? booking : {}),
    // Only sent when ticked
    ...(newsletter.value ? { newsletter: true } : {}),
    token,
    website: val,
  }),
  // After a successful sending the visitor goes to the thank-you page (only the kind of form and whether the mail comes later go
  // along, in history.state: no name, address or message). If that fails, the inline confirmation below is the fallback.
  afterSuccess: ({ delayed, newsletterSubscribed }) =>
    goToThanksPage(THANKS_PATHS.contact, {
      v: 1,
      form: 'contact',
      delayed,
      ...(newsletterLineShown(newsletter.value, newsletterSubscribed) ? { newsletter: true } : {}),
    }),
  // The server rejected a field: the error is then shown at that field (the booking fields and the subject cannot
  // go wrong because of what the visitor can type: the fields have the same maximums as the Worker)
  serverFieldError: (field) => {
    if (field === 'name') nameError.value = 'nameEmpty'
    else if (field === 'email') emailError.value = 'emailInvalid'
    else if (field === 'message') messageError.value = 'messageEmpty'
    else return false
    return true
  },
})

// The booking fields in pairs (two columns from 768 px)
const pairs = BOOKING_FIELDS.map((_, i) => BOOKING_FIELDS.slice(i * 2, i * 2 + 2)).filter(
  (p) => p.length,
)
</script>

<template>
  <section class="contact" aria-label="Contactformulier">
    <div v-if="done" class="card">
      <FormMessage ref="bevestiging" kind="good" role="status" tabindex="-1">
        <p v-if="delayed">{{ T.confirmationLater }}</p>
        <div v-else>
          <p class="message__heading">{{ T.confirmationHeading }}</p>
          <p>{{ T.bevestiging }}</p>
        </div>
        <p v-if="newsletterLineShown(newsletter, newsletterSubscribed)">{{ T.confirmationNewsletter }}</p>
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
      <!-- Only text in noscript (no elements): otherwise hydration does not match what the browser sees -->
      <noscript class="card__line">{{ T.withoutScript }}</noscript>
      <!-- If the script does not load, there is a form that does nothing: after a few seconds the same
           explanation then appears (CSS only, so no hydration difference). If the page has loaded, this line disappears. -->
      <p v-if="!ready" class="card__line without-script">{{ T.withoutScript }}</p>

      <fieldset class="consent">
        <legend class="consent__heading">{{ T.subject }}</legend>
        <div class="consent__rows">
          <label for="contact-subject-question" class="consent__row">
            <input
              id="contact-subject-question"
              v-model="subject"
              class="consent__input"
              type="radio"
              name="subject"
              value="question"
              :disabled="!ready"
            />
            <span>{{ T.question }}</span>
          </label>
          <label for="contact-subject-booking" class="consent__row">
            <input
              id="contact-subject-booking"
              v-model="subject"
              class="consent__input"
              type="radio"
              name="subject"
              value="booking"
              :disabled="!ready"
            />
            <span>{{ T.booking }}</span>
          </label>
        </div>
      </fieldset>

      <div v-if="subject === 'booking'" class="group">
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
                v-model="booking[v.key]"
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
        :label="T.name"
        :error="nameError ? F[nameError] : null"
      >
        <input
          id="contact-name"
          ref="nameField"
          v-model="name"
          class="field__input"
          type="text"
          name="name"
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
        :error="emailError ? F[emailError] : null"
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
        :label="T.message"
        :error="messageError ? F[messageError] : null"
      >
        <textarea
          id="contact-message"
          ref="messageField"
          v-model="message"
          class="field__input field__input--textarea"
          name="message"
          maxlength="5000"
          required
          :disabled="!ready"
          :aria-invalid="messageError ? 'true' : 'false'"
          :aria-describedby="messageError ? 'contact-message-error' : undefined"
        />
      </FormField>

      <!-- The box for the newsletter: after the message, before the check of Cloudflare and the button (design/contact-nieuwsbrief.md) -->
      <div class="checkbox">
        <label for="contact-newsletter" class="checkbox__row">
          <input
            id="contact-newsletter"
            v-model="newsletter"
            class="checkbox__input"
            type="checkbox"
            name="newsletter"
            :disabled="!ready"
          />
          <span>{{ T.newsletter }}</span>
        </label>
        <p class="checkbox__explanation">{{ T.newsletterExplanation }}</p>
      </div>

      <!-- Hidden field against spam: not visible, not in the tab order, not read aloud -->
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

      <!-- Cloudflare puts the check box here, only when it asks for a check -->
      <div ref="widgetSpot" :class="['widget', checkOpen && 'widget--open']" />

      <div role="alert" class="holder">
        <FormMessage v-if="melding" kind="error">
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
/* The cream card: 600 px wide (the text column), inner space 40 px, on mobile 24 / 20 */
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

/* The hidden field against spam */
.honeypot {
  position: absolute;
  inset-inline-start: -10000px;
  inline-size: 1px;
  block-size: 1px;
  overflow: hidden;
}

/* The choice: normal radio buttons in a fieldset. Every row is 44 px high and can be tapped, the circle is 24 px.
   On the phone below each other, from 768 px next to each other. */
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

/* The booking fields: a group between two thin lines. There is no movement of the height: the group appears in one
   go. Without 'reduced motion' it comes into view softly (only the opacity, 150 ms). */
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

/* From 768 px two columns (each 250 px at a card of 600 px); label, help text and field of a pair are on
   one line, even if the help texts differ in length (subgrid, in FormField) */
@media (min-width: 48rem) {
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0 1.25rem;
  }
}

/* The explanation for a form that does not load: invisible and without space, and visible after 6 seconds (only if the
   page has not loaded by then). Without JavaScript the noscript line is already there; then this line stays away. */
.without-script {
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
  .without-script {
    display: none;
  }
}

/* The message holder is always there (for screen readers) but takes no space when it is empty */
.holder:not(:has(.message)) {
  margin-block-end: -1.25rem;
}

/* Only space when Cloudflare puts a check box there */
.widget:not(.widget--open) {
  margin-block-end: -1.25rem;
}

/* On mobile the button is as wide as the card */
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

/* For those who want less motion: the circle stands still, the text says enough */
@media (prefers-reduced-motion: reduce) {
  .button__circle {
    animation: none;
  }
}
</style>
