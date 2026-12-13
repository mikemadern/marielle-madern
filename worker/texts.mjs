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

// ---------- Layout of the HTML part ----------
// The mails of the Worker look the same as the mails of Brevo (the welcome mail and the default template, 2026-12-02):
// the whole background cream, one column of 600 px aligned left with margins of 24 px (16 px on a phone), Tahoma 16 px,
// and the logo under the closing, where the name stood as a line of text (the plain text keeps the name). It is a
// personal mail, so no header, no button, no footer. The colours are those of the house style (huisstijl.md).
// Tables and inline styles, because mail programs do not read more; the `<style>` block only adds the margin between
// the paragraphs and the phone width, and the mail reads well without it.
const BACKGROUND = '#FAF5EF'
const TEXT_COLOR = '#41423C'
const SIGNATURE = 'Mariëlle Madern'
// The logo as PNG, because mail programs do not show an SVG: public/mail/logo-mariellemadern.png, 400 px wide and shown
// at 200 px (sharp on a screen with a high resolution), the same drawing as in the mails of Brevo. A mail needs an
// absolute address, so it is on the real domain: the image is there from the go-live on; before that the mail shows the
// alt text 'Mariëlle Madern' instead of the logo and stays readable.
const LOGO_URL = 'https://mariellemadern.nl/mail/logo-mariellemadern.png'
const LOGO = `<img src="${LOGO_URL}" width="200" alt="${html(SIGNATURE)}" style="display:block;width:200px;max-width:100%;height:auto;border:0;">`

// A paragraph is a text, or a list of parts for a paragraph with links: a text, or { link: 'the words', href: 'the address' }. Only fixed
// text and fixed addresses of ours go into a link, never something a visitor typed. An address only becomes a link in the HTML when it is
// https:// or mailto: with nothing in it that could break out of the attribute; anything else stays plain, made-safe text. The plain text
// shows the words and the address: 'Facebook <https://...>', and for a mail address only the address.
const SAFE_HREF = /^(?:https:\/\/|mailto:)[^\s"'<>&]+$/
const partHtml = (part) =>
  typeof part === 'string'
    ? html(part)
    : SAFE_HREF.test(part.href)
      ? `<a href="${html(part.href)}">${html(part.link)}</a>`
      : html(part.link)
const partText = (part) =>
  typeof part === 'string'
    ? part
    : part.href.startsWith('mailto:')
      ? part.link
      : `${part.link} <${part.href}>`
export const paragraphHtml = (a) => `<p>${Array.isArray(a) ? a.map(partHtml).join('') : html(a)}</p>`
export const paragraphText = (a) => (Array.isArray(a) ? a.map(partText).join('') : a)

// The paragraphs as HTML: each text made safe, one paragraph per line (no empty lines in the mail)
const paragraphsHtml = (texts) => texts.map(paragraphHtml).join('\n')

// The invitation to share a recording, in the mail with the sheet music (design/teksten-bladmuziekmail-delen.md, variant A, decision of the
// owner 2026-12-12). The addresses of Facebook and Instagram are those of the footer of the site (app/data/channels.ts); a test compares them.
export const FACEBOOK_URL = 'https://www.facebook.com/marielle.overeem'
export const INSTAGRAM_URL = 'https://www.instagram.com/mariellemadern/'
export const SHARE_PARAGRAPH = [
  'Als je dit nummer hebt gespeeld of gezongen, zou ik het graag horen en zien. Een opname, een foto of een video van de uitvoering mag je mailen naar ',
  { link: ADDRESS_MARIELLE, href: `mailto:${ADDRESS_MARIELLE}` },
  ', of delen op ',
  { link: 'Facebook', href: FACEBOOK_URL },
  ' of ',
  { link: 'Instagram', href: INSTAGRAM_URL },
  '. Laat het me weten als ik het mag delen.',
]

// `content` is HTML that is already safe; `title` is plain text (the title of the mail, made safe here)
function layout(title, content) {
  return [
    '<!DOCTYPE html>',
    '<html lang="nl" xmlns="http://www.w3.org/1999/xhtml">',
    '<head>',
    '<meta http-equiv="Content-Type" content="text/html; charset=utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1.0">',
    '<meta name="x-apple-disable-message-reformatting">',
    `<title>${html(title)}</title>`,
    '<style type="text/css">',
    `html, body { margin: 0; padding: 0; background-color: ${BACKGROUND}; }`,
    'p { margin: 0 0 16px 0; }',
    '@media (max-width: 620px) {',
    '  .column { width: 100% !important; }',
    '  .pad { padding-left: 16px !important; padding-right: 16px !important; }',
    '}',
    '</style>',
    '</head>',
    `<body bgcolor="${BACKGROUND}" style="margin:0;padding:0;background-color:${BACKGROUND};">`,
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="${BACKGROUND}" style="width:100%;background-color:${BACKGROUND};">`,
    '<tr>',
    `<td align="left" valign="top" bgcolor="${BACKGROUND}" style="background-color:${BACKGROUND};">`,
    `<table role="presentation" class="column" width="600" align="left" cellspacing="0" cellpadding="0" border="0" bgcolor="${BACKGROUND}" style="width:600px;max-width:100%;background-color:${BACKGROUND};">`,
    '<tr>',
    `<td class="pad" align="left" style="padding:24px 24px 32px 24px;font-family:Tahoma,Geneva,sans-serif;font-size:16px;line-height:1.5;color:${TEXT_COLOR};">`,
    content,
    '</td>',
    '</tr>',
    '</table>',
    '</td>',
    '</tr>',
    '</table>',
    '</body>',
    '</html>',
  ].join('\n')
}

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
    SHARE_PARAGRAPH,
    ...(extra ? [extra] : []),
    'Veel liefs,',
  ]
  const subject = `De bladmuziek van ${title}`
  return {
    subject,
    text: [...paragraphs.map(paragraphText), SIGNATURE].join('\n\n'),
    html: layout(subject, `${paragraphsHtml(paragraphs)}\n${LOGO}`),
  }
}

// ---------- The weekly mail to Mariëlle ----------
// The number of times sheet music was requested (design/teksten-wekelijkse-bladmuziekmail.md). Only counts and titles from the content, no
// name or address of anyone; no logo and no closing (a message to Mariëlle, like the contact mail). Not sent when the count is zero.
// `list` ('Hart van glas 4, Wat een liefde 3') and `sinceLabel` ('zondag 6 december, 20:00') are made by worker/weekly.mjs.
export function mailWeeklyCount({ total, list, sinceLabel }) {
  const once = total === 1
  const paragraphs = [
    once
      ? `Deze week is er één keer bladmuziek aangevraagd: ${list}.`
      : `Deze week is er ${total} keer bladmuziek aangevraagd: ${list}.`,
    `Het gaat om de aanvragen sinds ${sinceLabel}.`,
    'In deze mail staan geen namen of e-mailadressen van aanvragers.',
  ]
  const subject = once
    ? 'Bladmuziek deze week: één keer aangevraagd'
    : `Bladmuziek deze week: ${total} keer aangevraagd`
  return {
    subject,
    text: paragraphs.join('\n\n'),
    html: layout(subject, paragraphsHtml(paragraphs)),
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
    // Same layout as the other mails, without the logo: this mail is a message to Mariëlle, it has no closing. The title is
    // fixed text: the subject contains what the visitor typed.
    html: layout(
      'Contactformulier',
      lines.map((r) => (r === '' ? '<br>' : `<p>${html(r).replace(/\n/g, '<br>')}</p>`)).join('\n'),
    ),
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
  ]
  const subject = 'Je bericht aan Mariëlle Madern is binnengekomen'
  return {
    subject,
    text: [...paragraphs, SIGNATURE].join('\n\n'),
    html: layout(subject, `${paragraphsHtml(paragraphs)}\n${LOGO}`),
  }
}
