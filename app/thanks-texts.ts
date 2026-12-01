// The texts of the thank-you pages after a form (design/teksten-bedanktpagina.md, Tekstschrijver, 2026-11-30). All fixed text is here,
// so that a change can be made in one place. The values are Dutch (visible texts); the keys are English.
// Every page has the same keys. `{title}` in `confirmationWithTrack` is replaced by the title of the track.
export interface ThanksTexts {
  title: string
  description: string
  heading: string
  confirmation: string
  confirmationWithTrack?: string
  whatNow: string
  nextStep: string
  delayed: string
  directHeading: string
  directText: string
  directButton: string
}

export type ThanksForm = 'sheet-music' | 'contact' | 'newsletter'

export const THANKS: Record<ThanksForm, ThanksTexts> = {
  'sheet-music': {
    title: 'Bladmuziek aangevraagd - Mariëlle Madern',
    description:
      'De bladmuziek is naar je e-mailadres verstuurd. Kijk ook in je spam of ongewenste mail.',
    heading: 'Dank je wel.',
    confirmation: 'De bladmuziek is naar je e-mailadres verstuurd.',
    confirmationWithTrack: 'Je mail met de bladmuziek van ‘{title}’ is verstuurd.',
    whatNow: 'Kijk ook in je spam of ongewenste mail als hij niet in je postvak staat.',
    nextStep: 'Terug naar de nummers',
    delayed: 'Je aanvraag is binnen. De mail komt iets later aan. Je hoeft niets opnieuw te doen.',
    directHeading: 'Niets aangevraagd.',
    directText: 'Kies een nummer om de bladmuziek aan te vragen.',
    directButton: 'Terug naar de nummers',
  },
  contact: {
    title: 'Bericht verzonden - Mariëlle Madern',
    description:
      'Je bericht is aangekomen bij Mariëlle. Er komt een bevestiging naar je e-mailadres.',
    heading: 'Dank je wel.',
    confirmation: 'Je bericht is aangekomen.',
    whatNow:
      'Je krijgt een bevestiging per e-mail. Ik reageer zo snel ik kan. Kijk ook in je spam of ongewenste mail als je de bevestiging niet ziet.',
    nextStep: 'Terug naar de startpagina',
    delayed: 'Je bericht is binnen. De mail komt iets later aan. Je hoeft niets opnieuw te doen.',
    directHeading: 'Nog geen bericht.',
    directText: 'Stuur een bericht via het contactformulier.',
    directButton: 'Terug naar de startpagina',
  },
  newsletter: {
    title: 'Nieuwsbrief - Mariëlle Madern',
    description:
      'Je bent aangemeld voor de nieuwsbrief van Mariëlle Madern. Je kunt je altijd afmelden.',
    heading: 'Dank je wel.',
    confirmation: 'Je bent aangemeld voor de nieuwsbrief.',
    whatNow:
      'Er komt geen bevestigingsmail. Afmelden kan altijd via de link onderaan elke nieuwsbrief.',
    nextStep: 'Naar Over de muziek',
    delayed: 'Je aanmelding is binnen. In elke nieuwsbrief staat een link om je af te melden.',
    directHeading: 'Niet aangemeld.',
    directText: 'Je kunt je aanmelden voor de nieuwsbrief via de strook onderaan de startpagina.',
    directButton: 'Terug naar de startpagina',
  },
}

// Where the buttons go: the next step after a request, and the way back from a direct visit
export const THANKS_LINKS: Record<ThanksForm, { next: string; direct: string }> = {
  'sheet-music': { next: '/over-de-muziek/', direct: '/over-de-muziek/' },
  contact: { next: '/', direct: '/' },
  newsletter: { next: '/over-de-muziek/', direct: '/' },
}

// The addresses of the pages. They are also in public/_headers, public/_redirects and the checks of the build
// (scripts/headers-check.mjs); a page is never linked: the visitor only comes there after a successful sending.
export const THANKS_PATHS: Record<ThanksForm, string> = {
  'sheet-music': '/bladmuziek-aangevraagd/',
  contact: '/bericht-verzonden/',
  newsletter: '/nieuwsbrief-aangemeld/',
}

// What the form leaves in history.state for the page (never in the address, never stored): the form, the track (the name in its
// address, for the sheet music) and whether the mail comes later. No name, address or message.
export interface ThanksState {
  v: 1
  form: ThanksForm
  track?: string
  delayed?: boolean
}

// Reads and checks a state: anything that is not exactly this shape is ignored (the page then shows the neutral text)
export function readThanksState(value: unknown, form: ThanksForm): ThanksState | null {
  if (!value || typeof value !== 'object') return null
  const s = value as Record<string, unknown>
  if (s.v !== 1 || s.form !== form) return null
  const track =
    typeof s.track === 'string' && /^[a-z0-9-]{1,80}$/.test(s.track) ? s.track : undefined
  return { v: 1, form, track, delayed: s.delayed === true }
}
