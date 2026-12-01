<script setup lang="ts">
// The sign-up form for the newsletter in the strip at the top of the footer, on every page (design/nieuwsbrief-aanmelden.md).
// It sends to POST /api/newsletter (worker/newsletter.mjs): only the e-mail address is required, first name and
// last name are optional. Nothing is stored in the browser.
//
// The footer only loads this component when it comes into view (`hydrate-on-visible`) and without preload; Turnstile only loads when
// the form is used (focus in the form), with the action `newsletter`. The same building blocks as the other
// forms: `useTurnstile`, `useFormSubmission`, `FormField` and `FormMessage`.
import { MAIL, TEXTS } from '~/newsletter-texts'
import { THANKS_PATHS } from '~/thanks-paths'

defineProps<{ labelledby?: string }>()

const T = TEXTS
const F = TEXTS.errors

type FormError = 'emailEmpty' | 'emailInvalid'

const firstName = ref('')
const lastName = ref('')
const email = ref('')
const website = ref('') // hidden field against spam: a human does not fill it in
// Only after loading (hydration) can the form be used; until then the fields are off.
const ready = ref(false)
const emailError = ref<FormError | null>(null)

const emailField = ref<HTMLInputElement | null>(null)
const bevestiging = ref<HTMLElement | null>(null)
const widgetSpot = ref<HTMLElement | null>(null)
const valField = ref<HTMLInputElement | null>(null)

const {
  checkOpen,
  load: loadTurnstile,
  getToken,
  newToken,
  cleanUp,
} = useTurnstile({
  action: 'newsletter',
  spot: widgetSpot,
})
// The form is being used: fetch the thank-you page already (its chunk and its data, a few kilobytes), so that the transition after
// sending is almost direct. Without them the form shows its own confirmation (app/utils/thanks-transition.ts)
const load = () => {
  void prepareThanksPage(THANKS_PATHS.newsletter)
  return loadTurnstile()
}

onMounted(() => {
  ready.value = true
})

const EMAIL_LINE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// The message at the address disappears as soon as the address is right (do not show a new error on every key press)
watch(email, (v) => {
  if (emailError.value && EMAIL_LINE.test(v.trim())) emailError.value = null
})

// Only the e-mail address can give an error: empty name fields never, filled-in names stay
function check(): boolean {
  const e = email.value.trim()
  emailError.value = !e ? 'emailEmpty' : EMAIL_LINE.test(e) ? null : 'emailInvalid'
  return !emailError.value
}

async function toFirstError() {
  await nextTick()
  if (emailError.value) emailField.value?.focus()
}

const { busy, done, delayed, melding, send } = useFormSubmission({
  path: '/api/newsletter',
  turnstile: { getToken, newToken, cleanUp },
  valField,
  website,
  bevestiging,
  validate: check,
  toFirstError,
  body: (token, val) => ({
    firstName: firstName.value,
    lastName: lastName.value,
    email: email.value,
    token,
    website: val,
  }),
  // After a successful sign-up the visitor goes to the thank-you page (only the kind of form and whether the sign-up comes later go
  // along, in history.state: no name or address). If that fails, the inline confirmation is the fallback.
  afterSuccess: ({ delayed }) =>
    goToThanksPage(THANKS_PATHS.newsletter, { v: 1, form: 'newsletter', delayed }),
  // The server rejected the address (for example because of Brevo): the error is then shown at the address. Names are never rejected.
  serverFieldError: (field) => {
    if (field !== 'email') return false
    emailError.value = 'emailInvalid'
    return true
  },
})
</script>

<template>
  <div v-if="done" class="newsletter">
    <FormMessage ref="bevestiging" kind="good" role="status" tabindex="-1">
      <div>
        <p class="message__heading">{{ T.confirmationHeading }}</p>
        <p>{{ delayed ? T.confirmationLater : T.bevestiging }}</p>
      </div>
    </FormMessage>
  </div>

  <form
    v-else
    class="newsletter"
    method="post"
    action="/api/newsletter"
    novalidate
    :aria-labelledby="labelledby"
    @submit.prevent="send"
    @focusin="load"
  >
    <!-- Only text in noscript (no elements): otherwise hydration does not match what the browser sees -->
    <noscript class="newsletter__line">{{ T.withoutScript }}</noscript>
    <!-- If the script does not load, there is a form that does nothing: after a few seconds the same
         explanation appears (CSS only, so no hydration difference). If the page has loaded, this line disappears. -->
    <p v-if="!ready" class="newsletter__line without-script">{{ T.withoutScript }}</p>

    <div class="newsletter__names">
      <FormField
        id="newsletter-first-name"
        error-id="newsletter-first-name-error"
        :label="T.firstName"
        :optional="T.optional"
      >
        <input
          id="newsletter-first-name"
          v-model="firstName"
          class="field__input"
          type="text"
          name="firstName"
          autocomplete="given-name"
          enterkeyhint="next"
          maxlength="60"
          :disabled="!ready"
        />
      </FormField>
      <FormField
        id="newsletter-last-name"
        error-id="newsletter-last-name-error"
        :label="T.lastName"
        :optional="T.optional"
      >
        <input
          id="newsletter-last-name"
          v-model="lastName"
          class="field__input"
          type="text"
          name="lastName"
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
      :error="emailError ? F[emailError] : null"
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

    <!-- Hidden field against spam: not visible, not in the tab order, not read aloud -->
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
