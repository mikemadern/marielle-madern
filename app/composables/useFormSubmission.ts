// Sending a form to an endpoint of the Worker, with the states of the form: busy, done
// and a message on an error. The same steps for every form (sheet music, contact); what differs per form
// (the fields, the check, the body and which server error belongs to which field) is passed in by the form.
import type { Ref } from 'vue'

export type Message = 'teVaak' | 'druk' | 'mis'

interface Options {
  // The endpoint, for example '/api/sheet-music'
  path: string
  turnstile: {
    getToken: () => Promise<string>
    newToken: () => void
    cleanUp: () => void
  }
  // The hidden field against spam (the value comes from the DOM field itself), and the confirmation that gets the focus
  valField: Ref<HTMLInputElement | null>
  website: Ref<string>
  bevestiging: Ref<HTMLElement | { $el?: HTMLElement } | null>
  // Checks the fields; gives false when there is an error (the errors are then already at the fields)
  validate: () => boolean
  // Puts the focus on the first field with an error
  toFirstError: () => Promise<void>
  // The content of the request
  body: (token: string, val: string) => Record<string, unknown>
  // The server rejected a field (400 'invalid' with the field): put the error at that field and give true when the
  // field is known; false (or an unknown field) gives the general message
  serverFieldError: (field: string) => boolean | Promise<boolean>
  // After a successful sending: the form goes to its thank-you page (app/utils/thanks-transition.ts) and gives true when it moved. If this gives
  // false (or throws), the inline confirmation of the form is shown as before (the fallback).
  // `newsletterSubscribed` is true when the Worker says that the box for the newsletter was ticked and Brevo has accepted it (only the contact form)
  afterSuccess?: (result: { delayed: boolean; newsletterSubscribed: boolean }) => Promise<boolean> | boolean
}

export function useFormSubmission(o: Options) {
  const busy = ref(false)
  const done = ref(false)
  // The Worker accepted the message but the mail comes later (answer 200 with `delayed: true`)
  const delayed = ref(false)
  // The Worker accepted the sign-up for the newsletter (the answer has `newsletterSubscribed: true`)
  const newsletterSubscribed = ref(false)
  const melding = ref<Message | null>(null)

  async function send() {
    if (busy.value) return
    melding.value = null
    // Hidden field against spam: the value comes from the DOM field itself (also when Vue did not see an input, for example
    // with a script that fills the field). If it is filled, we send nothing and show nothing.
    const val = o.valField.value?.value ?? o.website.value
    if (val !== '') return
    if (!o.validate()) return o.toFirstError()
    busy.value = true
    try {
      let t: string
      try {
        t = await o.turnstile.getToken()
      } catch {
        melding.value = 'mis'
        return
      }
      const res = await fetch(o.path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(o.body(t, val)),
      })
      o.turnstile.newToken()
      if (res.ok) {
        o.turnstile.cleanUp()
        const answer = await res.json().catch(() => null)
        delayed.value = answer?.delayed === true
        newsletterSubscribed.value = answer?.newsletterSubscribed === true
        if (o.afterSuccess) {
          const moved = await (async () =>
            o.afterSuccess?.({
              delayed: delayed.value,
              newsletterSubscribed: newsletterSubscribed.value,
            }))().catch(() => false)
          if (moved) return
        }
        done.value = true
        await nextTick()
        const b = o.bevestiging.value
        ;((b as { $el?: HTMLElement } | null)?.$el ?? (b as HTMLElement | null))?.focus()
        return
      }
      let error = ''
      let field = ''
      try {
        const body = await res.json()
        error = String(body?.error ?? '')
        field = String(body?.field ?? '')
      } catch {
        // not JSON: a general error
      }
      if (res.status === 400 && error === 'invalid' && field && (await o.serverFieldError(field))) {
        await o.toFirstError()
      } else if (res.status === 429) {
        melding.value = 'teVaak'
      } else if (res.status === 503) {
        melding.value = 'druk'
      } else {
        melding.value = 'mis'
      }
    } catch {
      o.turnstile.newToken()
      melding.value = 'mis'
    } finally {
      busy.value = false
    }
  }

  return { busy, done, delayed, newsletterSubscribed, melding, send }
}
