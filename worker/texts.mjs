// The texts of the two mails (design/teksten-bladmuziek.md, Tekstschrijver). Only fixed text and the
// filled-in title and name; everything a visitor types is made safe for HTML here.

export const SENDER = 'Mariëlle Madern <hallo@mariellemadern.nl>'
export const ADDRESS_MARIELLE = 'hallo@mariellemadern.nl'

// Extra paragraph in the mail with the sheet music to the visitor who ticked the box for the newsletter: after 'Ik hoop dat
// het nummer je iets brengt...' and before 'Veel liefs,'. Without the box it is not there. Fixed text of the Tekstschrijver
// (design/teksten-nieuwsbrief.md, section 2; decision of the owner 2026-11-26), without data of the visitor.
export const NEWSLETTER_PARAGRAPH =
  'Je bent ook aangemeld voor de nieuwsbrief. Via de link onderaan elke nieuwsbrief kun je je weer afmelden.'

const html = (text) =>
  String(text).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )

// A line without line breaks, for subjects and for the plain text
const line = (text) =>
  String(text)
    .replace(/[\p{Zl}\p{Zp}\r\n]+/gu, ' ')
    .trim()

// The name of the visitor for the greeting 'Hoi <name>,'. Anyone can fill in any address and any name on a form,
// so the mail to that address only contains a 'normal' name: only letters (also with accents, all Unicode letters),
// spaces, a hyphen and an apostrophe, after trimming and merging double spaces at most 40 characters.
// Anything else (an address, a link, parentheses, digits, line breaks, too long, empty) gives null: then it says 'Hoi,'.
// Decision of the owner, 2026-11-24.
const PLAIN_NAME = /^[\p{L}\p{M}][\p{L}\p{M} '’-]*$/u
// `max` is the maximum number of characters: 40 for the greeting in a mail, 60 for a first or last name at Brevo and 80
// for a full name at Brevo (worker/brevo.mjs). A name that does not pass gives null and is then simply
// left out: it never refuses a request or sign-up.
export function safeName(name, max = 40) {
  const clean = String(name ?? '')
    .trim()
    .replace(/ {2,}/g, ' ')
  if ([...clean].length > max || !PLAIN_NAME.test(clean) || !/\p{L}/u.test(clean)) return null
  return clean
}

export function mailVisitor({ name, title, newsletter }) {
  const extra = newsletter && NEWSLETTER_PARAGRAPH ? NEWSLETTER_PARAGRAPH : null
  const paragraphs = [
    safeName(name) ? `Hoi ${safeName(name)},` : 'Hoi,',
    `Fijn dat je de bladmuziek van ${title} wilt hebben. Je vindt hem in de bijlage.`,
    'Ik hoop dat het nummer je iets brengt, wanneer je het speelt of zingt.',
    ...(extra ? [extra] : []),
    'Veel liefs,',
    'Mariëlle Madern',
  ]
  return {
    subject: `De bladmuziek van ${title}`,
    text: paragraphs.join('\n\n'),
    html: paragraphs.map((a) => `<p>${html(a)}</p>`).join('\n'),
  }
}

// ---------- Contact form ----------
// The texts of the Tekstschrijver (design/teksten-contactformulier.md, 2026-11-24). The keys of the subject and
// the fields are fixed; the labels come from the design.
export const SUBJECTS = {
  question: 'Algemene vraag',
  booking: 'Boeking',
}

// The fields that only belong to a booking (all six optional, plain text fields)
export const BOOKING_FIELDS = {
  dateTime: 'Datum en tijd',
  place: 'Plaats',
  occasion: 'Soort gelegenheid',
  audience: 'Verwacht aantal bezoekers',
  playTimes: 'Speeltijden en duur',
  budget: 'Budget',
}

// A piece of the visitor for a subject line: without line breaks and control characters, cut off
const short = (text, max) => [...line(text)].slice(0, max).join('')

// The mail to Mariëlle. Everything the visitor types ends up here (plain text and HTML made safe); the
// answer goes via reply_to to the visitor. Subject: a fixed prefix, the subject from the fixed list and
// the name (one line, at most 60 characters): 'Contactformulier: Boeking (Naam)'.
// With the box for the newsletter ticked one extra line (final text of the Tekstschrijver, design/teksten-contact-nieuwsbrief.md): without it the
// mail is exactly as before. The same line is for a mail with the sheet music to Mariëlle, if there is one later (on main there is none).
export const NEWSLETTER_LINE_MARIELLE = 'Nieuwsbrief aangevinkt: ja'

export function mailContactMarielle({ name, email, subject, message, booking, newsletter }) {
  const b = booking ?? {}
  const fields =
    subject === 'booking'
      ? Object.entries(BOOKING_FIELDS).map(([k, label]) =>
          `${label}: ${line(b[k] ?? '')}`.trimEnd(),
        )
      : []
  const lines = [
    `Onderwerp: ${SUBJECTS[subject]}`,
    `Naam: ${line(name)}`,
    `E-mailadres: ${email}`,
    ...(newsletter ? [NEWSLETTER_LINE_MARIELLE] : []),
    ...(fields.length ? ['', ...fields] : []),
    '',
    'Bericht:',
    message,
  ]
  return {
    subject: `Contactformulier: ${SUBJECTS[subject]} (${short(name, 60)})`,
    text: lines.join('\n'),
    html: lines
      .map((r) => (r === '' ? '<br>' : `<p>${html(r).replace(/\n/g, '<br>')}</p>`))
      .join('\n'),
  }
}

// The confirmation to the visitor: ONLY fixed text. Nothing of what the visitor typed (no name, no message,
// no summary, no link) is in it, so that the form cannot be used to send a text of one's own to someone else
// with our sender (decision, 2026-11-24). The fixed line 'Heb jij dit bericht niet verstuurd?'
// helps someone whose address was used (decision of the Manager). No promise about a response time.
export function mailContactConfirmation() {
  const paragraphs = [
    'Hoi,',
    'Dank je voor je bericht. Het is bij mij aangekomen, en ik reageer zo snel ik kan.',
    'Heb jij dit bericht niet verstuurd? Dan hoef je niets te doen.',
    'Veel liefs,',
    'Mariëlle Madern',
  ]
  return {
    subject: 'Je bericht aan Mariëlle Madern is binnengekomen',
    text: paragraphs.join('\n\n'),
    html: paragraphs.map((a) => `<p>${html(a)}</p>`).join('\n'),
  }
}
