// The types, the addresses of the buttons and the state of the thank-you pages after a form (design/teksten-bedanktpagina.md). The texts are in
// texts/thanks.yml (app/thanks-content.ts gives them per form). Every page has the same keys; `confirmationWithTrack` is a function that
// takes the title of the track.
export interface ThanksTexts {
  title: string
  description: string
  // The heading in the header bar after a request
  heading: string
  // After a request: the line of handwriting and the heading below it (HeadingBlock), then the text
  accent: string
  confirmation: string
  // The first line of the text when the title of the track is known (only the sheet music form)
  confirmationWithTrack?: (values: { title: string }) => string
  whatNow: string
  nextStep: string
  delayed: string
  directHeading: string
  directText: string
  directButton: string
  // A line under the text when the visitor was also signed up for the newsletter (only the contact form)
  newsletterLine?: string
}

export type ThanksForm = 'sheet-music' | 'contact' | 'newsletter'

// Where the buttons go: the next step after a request, and the way back from a direct visit
export const THANKS_LINKS: Record<ThanksForm, { next: string; direct: string }> = {
  'sheet-music': { next: '/over-de-muziek/', direct: '/over-de-muziek/' },
  contact: { next: '/', direct: '/' },
  newsletter: { next: '/over-de-muziek/', direct: '/' },
}

// What the form leaves in history.state for the page (never in the address, never stored): the form, the track (the name in its
// address, for the sheet music), whether the mail comes later and (contact) whether the sign-up for the newsletter was accepted. No name,
// address or message.
export interface ThanksState {
  v: 1
  form: ThanksForm
  track?: string
  delayed?: boolean
  // Also signed up for the newsletter at the contact form (Brevo has accepted it): only for the contact form, only a real true
  newsletter?: boolean
}

// Reads and checks a state: anything that is not exactly this shape is ignored (the page then shows the neutral text)
export function readThanksState(value: unknown, form: ThanksForm): ThanksState | null {
  if (!value || typeof value !== 'object') return null
  const s = value as Record<string, unknown>
  if (s.v !== 1 || s.form !== form) return null
  const track =
    typeof s.track === 'string' && /^[a-z0-9-]{1,80}$/.test(s.track) ? s.track : undefined
  return {
    v: 1,
    form,
    track,
    delayed: s.delayed === true,
    ...(form === 'contact' && s.newsletter === true ? { newsletter: true } : {}),
  }
}
