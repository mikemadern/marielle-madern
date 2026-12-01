// De teksten van de twee mails (design/teksten-bladmuziek.md, Tekstschrijver). Alleen vaste tekst en de
// ingevulde titel en naam; alles wat een bezoeker intikt wordt hier voor HTML veilig gemaakt.

export const SENDER = 'Mariëlle Madern <hallo@mariellemadern.nl>'
export const ADDRESS_MARIELLE = 'hallo@mariellemadern.nl'

// Extra alinea in de mail met de bladmuziek aan de bezoeker die het vakje voor de nieuwsbrief heeft aangevinkt: na 'Ik hoop dat
// het nummer je iets brengt...' en vóór 'Liefs,'. Zonder vakje staat hij er niet. Vaste tekst van de Tekstschrijver
// (design/teksten-nieuwsbrief.md, sectie 2; besluit van de eigenaar 2026-11-26), zonder gegevens van de bezoeker.
export const NEWSLETTER_PARAGRAPH =
  'Je bent ook aangemeld voor de nieuwsbrief. Via de link onderaan elke nieuwsbrief kun je je weer afmelden.'

const html = (tekst) =>
  String(tekst).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )

// Een regel zonder regeleinden, voor onderwerpen en voor de platte tekst
const line = (tekst) =>
  String(tekst)
    .replace(/[\p{Zl}\p{Zp}\r\n]+/gu, ' ')
    .trim()

// De naam van de bezoeker voor in de aanhef 'Dag <naam>,'. Iedereen kan op een formulier elk adres en elke naam invullen,
// dus de mail aan dat adres bevat alleen een 'gewone' naam: uitsluitend letters (ook met accenten, alle Unicode-letters),
// spaties, een koppelteken en een apostrof, na het trimmen en het samenvoegen van dubbele spaties maximaal 40 tekens.
// Alles anders (een adres, een link, haakjes, cijfers, regeleinden, te lang, leeg) geeft null: dan staat er 'Dag,'.
// Besluit van de eigenaar, 2026-11-24.
const PLAIN_NAME = /^[\p{L}\p{M}][\p{L}\p{M} '’-]*$/u
// `max` is het maximum aantal tekens: 40 voor de aanhef in een mail, 60 voor een voor- of achternaam bij Brevo en 80
// voor een volledige naam bij Brevo (worker/brevo.mjs). Een naam die er niet door komt geeft null en wordt dan gewoon
// weggelaten: het weigert nooit een aanvraag of aanmelding.
export function safeName(naam, max = 40) {
  const clean = String(naam ?? '')
    .trim()
    .replace(/ {2,}/g, ' ')
  if ([...clean].length > max || !PLAIN_NAME.test(clean) || !/\p{L}/u.test(clean)) return null
  return clean
}

export function mailVisitor({ naam, titel, nieuwsbrief }) {
  const extra = nieuwsbrief && NEWSLETTER_PARAGRAPH ? NEWSLETTER_PARAGRAPH : null
  const paragraphs = [
    safeName(naam) ? `Dag ${safeName(naam)},` : 'Dag,',
    `Fijn dat je de bladmuziek van ${titel} wilt hebben. Je vindt hem in de bijlage.`,
    'Ik hoop dat het nummer je iets brengt, wanneer je het speelt of zingt.',
    ...(extra ? [extra] : []),
    'Liefs,',
    'Mariëlle Madern',
  ]
  return {
    subject: `De bladmuziek van ${titel}`,
    text: paragraphs.join('\n\n'),
    html: paragraphs.map((a) => `<p>${html(a)}</p>`).join('\n'),
  }
}

// ---------- Contactformulier ----------
// De teksten van de Tekstschrijver (design/teksten-contactformulier.md, 2026-11-24). De sleutels van het onderwerp en
// de velden zijn vast; de labels komen uit het ontwerp.
export const SUBJECTS = {
  vraag: 'Algemene vraag',
  boeking: 'Boeking',
}

// De velden die alleen bij een boeking horen (alle zes optioneel, gewone tekstvelden)
export const BOOKING_FIELDS = {
  datumtijd: 'Datum en tijd',
  plaats: 'Plaats',
  gelegenheid: 'Soort gelegenheid',
  aantal: 'Verwacht aantal bezoekers',
  speeltijden: 'Speeltijden en duur',
  budget: 'Budget',
}

// Een stukje van de bezoeker voor in een onderwerpregel: zonder regeleinden en stuurtekens, afgekapt
const short = (tekst, max) => [...line(tekst)].slice(0, max).join('')

// De mail aan Mariëlle. Alles wat de bezoeker intikt komt hier terecht (platte tekst en veilig gemaakte HTML); het
// antwoord gaat via reply_to naar de bezoeker. Onderwerp: een vast voorvoegsel, het onderwerp uit de vaste lijst en
// de naam (één regel, maximaal 60 tekens): 'Contactformulier: Boeking (Naam)'.
export function mailContactMarielle({ naam, email, onderwerp, bericht, boeking }) {
  const b = boeking ?? {}
  const fields =
    onderwerp === 'boeking'
      ? Object.entries(BOOKING_FIELDS).map(([k, label]) =>
          `${label}: ${line(b[k] ?? '')}`.trimEnd(),
        )
      : []
  const lines = [
    `Onderwerp: ${SUBJECTS[onderwerp]}`,
    `Naam: ${line(naam)}`,
    `E-mailadres: ${email}`,
    ...(fields.length ? ['', ...fields] : []),
    '',
    'Bericht:',
    bericht,
  ]
  return {
    subject: `Contactformulier: ${SUBJECTS[onderwerp]} (${short(naam, 60)})`,
    text: lines.join('\n'),
    html: lines
      .map((r) => (r === '' ? '<br>' : `<p>${html(r).replace(/\n/g, '<br>')}</p>`))
      .join('\n'),
  }
}

// De bevestiging aan de bezoeker: ALLEEN vaste tekst. Niets van wat de bezoeker intikte (geen naam, geen bericht,
// geen samenvatting, geen link) staat erin, zodat het formulier niet kan worden gebruikt om met onze afzender een
// eigen tekst naar iemand anders te sturen (besluit, 2026-11-24). De vaste regel 'Heb jij dit bericht niet verstuurd?'
// helpt iemand wiens adres is gebruikt (besluit van de Manager). Geen belofte over een reactietermijn.
export function mailContactConfirmation() {
  const paragraphs = [
    'Dag,',
    'Dank je voor je bericht. Het is bij mij aangekomen, en ik reageer zo snel ik kan.',
    'Heb jij dit bericht niet verstuurd? Dan hoef je niets te doen.',
    'Liefs,',
    'Mariëlle Madern',
  ]
  return {
    subject: 'Je bericht aan Mariëlle Madern is binnengekomen',
    text: paragraphs.join('\n\n'),
    html: paragraphs.map((a) => `<p>${html(a)}</p>`).join('\n'),
  }
}
