<script setup lang="ts">
// The form to request the sheet music of a track by e-mail (design/bladmuziek-formulier.md).
// It sends to POST /api/sheet-music (worker/sheet-music.mjs). Nothing is stored in the browser:
// name and address are only in the fields and in that one request.
//
// Cloudflare Turnstile only loads when the form is used (focus in the form or a click on the
// link to it), just as the YouTube player only loads after a click. The action `sheet-music` belongs to the check
// in the Worker. The loading of Turnstile (`useTurnstile`) and the sending with the states of the form
// (`useFormSubmission`) are shared with the other forms of the site.
import { MAIL, TEXTS } from '~/sheet-music-texts'
import { THANKS_PATHS } from '~/thanks-paths'

const props = defineProps<{ track: string; title: string }>()

const T = TEXTS
const F = TEXTS.errors

type FormError = 'nameEmpty' | 'emailEmpty' | 'emailInvalid'

const name = ref('')
const email = ref('')
const newsletter = ref(false)
const website = ref('') // hidden field against spam: a human does not fill it in
// Only after the page has loaded (hydration) can the form be used; until then the fields are off.
// So without JavaScript or before loading nothing can be sent, not even as a GET with name and address in the address.
const ready = ref(false)
const nameError = ref<FormError | null>(null)
const emailError = ref<FormError | null>(null)

const nameField = ref<HTMLInputElement | null>(null)
const emailField = ref<HTMLInputElement | null>(null)
const bevestiging = ref<HTMLElement | null>(null)
const widgetSpot = ref<HTMLElement | null>(null)
const valField = ref<HTMLInputElement | null>(null)

const explanationId = 'bladmuziek-uitleg'

const {
  checkOpen,
  load: loadTurnstile,
  getToken,
  newToken,
  cleanUp,
} = useTurnstile({
  action: 'sheet-music',
  spot: widgetSpot,
})
// The form is being used: fetch the thank-you page already (its chunk and its data, a few kilobytes), so that the transition after
// sending is almost direct. Without them the form shows its own confirmation (app/utils/thanks-transition.ts)
const load = () => {
  void prepareThanksPage(THANKS_PATHS['sheet-music'])
  return loadTurnstile()
}

// The link at the listen bar calls this: load, so that the widget is ready when the form is in view
defineExpose({ load })

onMounted(() => {
  ready.value = true
  if (location.hash === '#sheet-music') void load()
})

const EMAIL_LINE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// A message at a field disappears as soon as the field is right (do not show a new error on every key press)
watch(name, (v) => {
  if (nameError.value && v.trim()) nameError.value = null
})
watch(email, (v) => {
  if (emailError.value && EMAIL_LINE.test(v.trim())) emailError.value = null
})

function check(): boolean {
  const n = name.value.replace(/\s+/g, ' ').trim()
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
  path: '/api/sheet-music',
  turnstile: { getToken, newToken, cleanUp },
  valField,
  website,
  bevestiging,
  validate: check,
  toFirstError,
  body: (token, val) => ({
    name: name.value,
    email: email.value,
    newsletter: newsletter.value,
    track: props.track,
    token,
    website: val,
  }),
  // After a successful sending the visitor goes to the thank-you page (only the kind of form, the name of the track and whether the mail
  // comes later go along, in history.state: no name, address or message). If that fails, the inline confirmation is the fallback.
  afterSuccess: ({ delayed }) =>
    goToThanksPage(THANKS_PATHS['sheet-music'], { v: 1, form: 'sheet-music', track: props.track, delayed }),
  // The server rejected the name or the address: the error is then shown at that field
  serverFieldError: (field) => {
    if (field === 'name') nameError.value = 'nameEmpty'
    else if (field === 'email') emailError.value = 'emailInvalid'
    else return false
    return true
  },
})
</script>

<template>
  <section id="sheet-music" class="sheet-music" aria-labelledby="sheet-music-heading">
    <HeadingBlock :heading="T.heading" heading-id="sheet-music-heading" />

    <div v-if="done" class="card">
      <FormMessage ref="bevestiging" kind="good" role="status" tabindex="-1">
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
      action="/api/sheet-music"
      novalidate
      @submit.prevent="send"
      @focusin="load"
    >
      <p class="card__line">{{ T.line }}</p>
      <!-- Only text in noscript (no elements): otherwise hydration does not match what the browser sees -->
      <noscript class="card__line"
        >{{ T.withoutScript }}{{ MAIL }}{{ T.withoutScriptAfter }}</noscript
      >
      <!-- If the script does not load (outage, blocked file), there is a form that does nothing: after a
           few seconds the same explanation appears (CSS only, without script, so no hydration difference).
           If the page has loaded, this line disappears. -->
      <p v-if="!ready" class="card__line without-script">
        {{ T.withoutScript }}{{ MAIL }}{{ T.withoutScriptAfter }}
      </p>

      <FormField
        id="sheet-music-name"
        error-id="sheet-music-name-error"
        :label="T.name"
        :error="nameError ? F[nameError] : null"
      >
        <input
          id="sheet-music-name"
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
          :aria-describedby="nameError ? 'sheet-music-name-error' : undefined"
        />
      </FormField>

      <FormField
        id="sheet-music-email"
        error-id="sheet-music-email-error"
        :label="T.email"
        :error="emailError ? F[emailError] : null"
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

      <!-- Hidden field against spam: not visible, not in the tab order, not read aloud -->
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

      <div class="checkbox">
        <label for="sheet-music-newsletter" class="checkbox__row">
          <input
            id="sheet-music-newsletter"
            v-model="newsletter"
            class="checkbox__input"
            type="checkbox"
            name="newsletter"
            :disabled="!ready"
            :aria-label="T.newsletterAria"
          />
          <span>{{ T.newsletter }}</span>
        </label>
        <p class="checkbox__explanation">{{ T.newsletterExplanation }}</p>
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

/* The box: the whole row can be tapped (44 px high), the box itself is 24 px */
.checkbox__row {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  min-block-size: var(--target-min);
  cursor: pointer;
}

.checkbox__input {
  flex: none;
  inline-size: 1.5rem;
  block-size: 1.5rem;
  margin: 0;
  accent-color: var(--color-terracotta-deep);
}

.checkbox__explanation {
  margin: 0.25rem 0 0;
  padding-inline-start: 2.25rem;
  font-size: var(--text-small);
  line-height: 1.5;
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

/* Only space when Cloudflare puts a check box there: without a check box it takes no place
   (the 20 px between the parts then falls away) */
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
