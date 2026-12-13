// The build checks for the details block on /contact/ (name, address, e-mail, KvK and VAT number): the visible block, the JSON-LD of the page
// and the privacy statement must all say what content/pages/contact.md (`details`) says, and the address and the numbers may be in the
// JSON-LD of /contact/ only. Telephone, e-mail, birthDate and gender stay forbidden everywhere (FORBIDDEN in scripts/check-output.mjs).
// The functions take the content of the pages as text so that tests can feed them wrong data.

// A no-break space is a space for the comparison (the euro rule puts one after a euro sign; texts may have them elsewhere)
const clean = (s) => String(s ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim()
const text = (html) => clean(String(html).replace(/<[^>]*>/g, ' '))
const keysOf = (o) =>
  o && typeof o === 'object' ? Object.entries(o).flatMap(([k, v]) => [k, ...keysOf(v)]) : []

// The keys of the JSON-LD that belong to the details block: only on /contact/
export const DETAIL_KEYS = ['address', 'vatID', 'identifier']

// What the Person of /contact/ must have, from the content
export function expectedPersonDetails(d) {
  return {
    address: {
      '@type': 'PostalAddress',
      streetAddress: d.street,
      postalCode: d.postalCode,
      addressLocality: d.city,
      addressCountry: d.country,
    },
    vatID: d.vat,
    identifier: { '@type': 'PropertyValue', propertyID: 'KvK', value: d.kvk },
  }
}

// The JSON-LD nodes of a page against the content; `route` is '/contact/' or another path
export function jsonLdProblems(route, nodes, details) {
  const problems = []
  if (route !== '/contact/') {
    for (const k of DETAIL_KEYS)
      if (keysOf(nodes).includes(k))
        problems.push(`JSON-LD contains ${k}, which belongs on /contact/ only`)
    return problems
  }
  const person = nodes.find((n) => [].concat(n['@type']).includes('Person'))
  if (!person) return ['/contact/ has no Person in its JSON-LD']
  const want = expectedPersonDetails(details)
  if (person.name !== details.name) problems.push(`Person.name is ${person.name}, the content says ${details.name}`)
  for (const [part, value] of Object.entries({
    streetAddress: want.address.streetAddress,
    postalCode: want.address.postalCode,
    addressLocality: want.address.addressLocality,
    addressCountry: want.address.addressCountry,
  }))
    if (person.address?.[part] !== value)
      problems.push(`Person.address.${part} is ${person.address?.[part]}, the content says ${value}`)
  if (person.address?.['@type'] !== 'PostalAddress') problems.push('Person.address is not a PostalAddress')
  if (person.vatID !== want.vatID) problems.push(`Person.vatID is ${person.vatID}, the content says ${want.vatID}`)
  if (person.identifier?.propertyID !== 'KvK' || person.identifier?.value !== want.identifier.value)
    problems.push(`Person.identifier is ${JSON.stringify(person.identifier)}, the content says KvK ${want.identifier.value}`)
  // Nothing else of the block may be in the data of another node
  for (const n of nodes)
    if (n !== person)
      for (const k of DETAIL_KEYS) if (keysOf(n).includes(k)) problems.push(`${k} is on a node that is not the Person`)
  return problems
}

// The visible block of /contact/ against the content, and against the JSON-LD of the same page
export function visibleProblems(html, details, nodes = []) {
  const problems = []
  const address = html.match(/<address\b[^>]*>([\s\S]*?)<\/address>/)?.[1]
  const dl = html.match(/<dl\b[^>]*class="details__numbers"[^>]*>([\s\S]*?)<\/dl>/)?.[1]
  const heading = html.match(/<h2\b[^>]*id="contact-details-heading"[^>]*>([\s\S]*?)<\/h2>/)?.[1]
  if (!address) return ['/contact/ has no <address> with the details']
  if (!dl) problems.push('/contact/ has no <dl> with the numbers')
  if (text(heading) !== clean(details.heading)) problems.push(`the heading of the block is "${text(heading)}", the content says "${details.heading}"`)
  const lines = [...address.matchAll(/<span\b[^>]*details__line[^>]*>([\s\S]*?)<\/span>/g)].map((m) => text(m[1]))
  const want = [details.name, details.street, `${details.postalCode} ${details.city}`].map(clean)
  if (JSON.stringify(lines) !== JSON.stringify(want))
    problems.push(`the address lines are ${JSON.stringify(lines)}, the content says ${JSON.stringify(want)}`)
  const mail = address.match(/<a\b[^>]*href="mailto:([^"]*)"[^>]*>([\s\S]*?)<\/a>/)
  if (!mail || mail[1] !== details.email || text(mail[2]) !== clean(details.email))
    problems.push(`the e-mail link is not ${details.email}`)
  const numbers = [...(dl ?? '').matchAll(/<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/g)].map((m) => [text(m[1]), text(m[2])])
  const wantNumbers = [[clean(details.kvkLabel), clean(details.kvk)], [clean(details.vatLabel), clean(details.vat)]]
  if (JSON.stringify(numbers) !== JSON.stringify(wantNumbers))
    problems.push(`the numbers are ${JSON.stringify(numbers)}, the content says ${JSON.stringify(wantNumbers)}`)
  // No telephone number and no link to a map or to a social channel in the block
  const block = `${address} ${dl ?? ''}`
  if (/href="tel:/i.test(block) || /\+31|\b0\d{1,2}[ -]?\d{7,8}\b|\btel(efoon)?\b/i.test(text(block)))
    problems.push('the block has a telephone number or a telephone link (not wanted)')
  if (/maps\.|google\.[a-z]+\/maps|openstreetmap|facebook|instagram|youtube|spotify|linkedin/i.test(block))
    problems.push('the block has a link to a map or to a social channel (not wanted)')
  // The same as the JSON-LD of this page
  const person = nodes.find((n) => [].concat(n['@type']).includes('Person'))
  if (person) {
    const ld = [person.name, person.address?.streetAddress, `${person.address?.postalCode} ${person.address?.addressLocality}`].map(clean)
    if (JSON.stringify(lines) !== JSON.stringify(ld))
      problems.push(`the visible address ${JSON.stringify(lines)} is not the address in the JSON-LD ${JSON.stringify(ld)}`)
    if (numbers[0]?.[1] !== clean(person.identifier?.value) || numbers[1]?.[1] !== clean(person.vatID))
      problems.push('the visible KvK or VAT number is not the one in the JSON-LD')
  }
  return problems
}

// The privacy statement says the same name, address and numbers (visible text of the built page)
export function privacyProblems(html, details) {
  const t = text(html)
  const problems = []
  for (const line of [
    `Adres: ${details.street}, ${details.postalCode} ${details.city}`,
    `${details.kvkLabel}: ${details.kvk}`,
    `${details.vatLabel}: ${details.vat}`,
  ])
    if (!t.includes(clean(line))) problems.push(`the privacy statement lacks the line "${line}"`)
  return problems
}

// The contact page has no telephone number (decision of the owner): no link that dials one, anywhere in the HTML of the page
export function telLinkProblems(html) {
  return /href\s*=\s*["']?\s*tel:/i.test(html) ? ['the page has a link that dials a telephone number (tel:); there is no telephone number on this site'] : []
}
