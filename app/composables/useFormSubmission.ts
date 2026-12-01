// Het versturen van een formulier naar een eindpunt van de Worker, met de toestanden van het formulier: bezig, klaar
// en een melding bij een fout. Dezelfde stappen voor elk formulier (bladmuziek, contact); wat per formulier
// verschilt (de velden, de controle, de body en welke serverfout bij welk veld hoort) geeft het formulier mee.
import type { Ref } from 'vue'

export type Message = 'teVaak' | 'druk' | 'mis'

interface Options {
  // Het eindpunt, bijvoorbeeld '/api/sheet-music'
  path: string
  turnstile: {
    getToken: () => Promise<string>
    newToken: () => void
    cleanUp: () => void
  }
  // Het verborgen veld tegen spam (de waarde komt van het DOM-veld zelf), en de bevestiging die de focus krijgt
  valField: Ref<HTMLInputElement | null>
  website: Ref<string>
  bevestiging: Ref<HTMLElement | { $el?: HTMLElement } | null>
  // Controleert de velden; geeft false als er een fout is (de fouten staan dan al bij de velden)
  validate: () => boolean
  // Zet de focus op het eerste veld met een fout
  toFirstError: () => Promise<void>
  // De inhoud van het verzoek
  body: (token: string, val: string) => Record<string, unknown>
  // De server keurde een veld af (400 'ongeldig' met het veld): zet de fout bij dat veld en geef true als het
  // bekend is; false (of een onbekend veld) geeft de algemene melding
  serverFieldError: (field: string) => boolean | Promise<boolean>
}

export function useFormSubmission(o: Options) {
  const busy = ref(false)
  const done = ref(false)
  // De Worker nam het bericht aan maar de mail komt later (antwoord 200 met `later: true`)
  const delayed = ref(false)
  const melding = ref<Message | null>(null)

  async function send() {
    if (busy.value) return
    melding.value = null
    // Verborgen veld tegen spam: de waarde komt van het DOM-veld zelf (ook als Vue een invoer niet zag, bijvoorbeeld
    // bij een script dat het veld vult). Is het gevuld, dan versturen we niets en tonen we niets.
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
        delayed.value = await res
          .json()
          .then((b) => b?.delayed === true)
          .catch(() => false)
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
        // geen JSON: een algemene fout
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

  return { busy, done, delayed, melding, send }
}
