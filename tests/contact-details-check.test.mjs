// Tests of the checks for the details block on /contact/ (scripts/contact-details-check.mjs).
// Run: pnpm test:app
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  expectedPersonDetails,
  jsonLdProblems,
  privacyProblems,
  telLinkProblems,
  visibleProblems,
} from '../scripts/contact-details-check.mjs'

// Example data for the tests (the same shape as `details` in content/pages/contact.md)
const details = {
  heading: 'Gegevens',
  name: 'Voorbeeld Naam',
  street: 'Voorbeeldstraat 1',
  postalCode: '1234 AB',
  city: 'Voorbeeldstad',
  country: 'NL',
  email: 'naam@voorbeeld.example',
  kvkLabel: 'KvK-nummer',
  kvk: '12345678',
  vatLabel: 'Btw-nummer',
  vat: 'NL123456789B01',
}

const person = (extra = {}) => ({ '@type': 'Person', '@id': 'https://x.example/#identity', name: details.name, ...expectedPersonDetails(details), ...extra })

const block = (d = details) => `<section><h2 id="contact-details-heading">${d.heading}</h2><address class="details__address"><span class="details__line">${d.name}</span><span class="details__line">${d.street}</span><span class="details__line">${d.postalCode} ${d.city}</span><a href="mailto:${d.email}">${d.email}</a></address><dl class="details__numbers"><div><dt>${d.kvkLabel}</dt><dd>${d.kvk}</dd></div><div><dt>${d.vatLabel}</dt><dd>${d.vat}</dd></div></dl></section>`

describe('jsonLdProblems', () => {
  test('/contact/ with the right values is fine', () => {
    assert.deepEqual(jsonLdProblems('/contact/', [person()], details), [])
  })

  test('a different VAT number, KvK number or postcode on /contact/ is reported', () => {
    assert.match(jsonLdProblems('/contact/', [person({ vatID: 'NL000000000B00' })], details)[0], /vatID/)
    assert.match(jsonLdProblems('/contact/', [person({ identifier: { '@type': 'PropertyValue', propertyID: 'KvK', value: '87654321' } })], details)[0], /identifier/)
    const wrongPostcode = person({ address: { ...expectedPersonDetails(details).address, postalCode: '9999 ZZ' } })
    assert.match(jsonLdProblems('/contact/', [wrongPostcode], details)[0], /postalCode/)
  })

  test('the address, the VAT number or the KvK number on another page is reported', () => {
    assert.match(jsonLdProblems('/over-mij/', [person()], details).join(' '), /address, which belongs on \/contact\/ only/)
    assert.match(jsonLdProblems('/over-mij/', [{ '@type': 'Person', vatID: 'x' }], details).join(' '), /vatID/)
    assert.deepEqual(jsonLdProblems('/over-mij/', [{ '@type': 'Person', name: details.name }], details), [])
  })

  test('the details on a node that is not the Person are reported', () => {
    assert.match(jsonLdProblems('/contact/', [person(), { '@type': 'WebPage', address: 'x' }], details).join(' '), /not the Person/)
  })
})

describe('visibleProblems', () => {
  test('the block as the component makes it is fine, also against the JSON-LD', () => {
    assert.deepEqual(visibleProblems(block(), details, [person()]), [])
  })

  test('a visible block that differs from the JSON-LD is reported', () => {
    const other = { ...details, street: 'Andere straat 9' }
    assert.match(visibleProblems(block(other), other, [person()]).join(' '), /not the address in the JSON-LD/)
    const otherNumber = { ...details, vat: 'NL999999999B99' }
    assert.match(visibleProblems(block(otherNumber), otherNumber, [person()]).join(' '), /KvK or VAT number/)
  })

  test('a block that differs from the content is reported', () => {
    assert.match(visibleProblems(block({ ...details, kvk: '11111111' }), details, []).join(' '), /the numbers are/)
  })

  test('a telephone number, a telephone link or a map link in the block is reported', () => {
    assert.match(visibleProblems(block().replace('</address>', '<span>Tel: 06 12345678</span></address>'), details, []).join(' '), /telephone/)
    assert.match(visibleProblems(block().replace('</address>', '<a href="tel:+31612345678">bel</a></address>'), details, []).join(' '), /telephone/)
    assert.match(visibleProblems(block().replace('</address>', '<a href="https://maps.example/x">kaart</a></address>'), details, []).join(' '), /map/)
  })

  test('a no-break space in a visible value counts as a space', () => {
    const nb = block().replace('1234 AB', '1234 AB')
    assert.deepEqual(visibleProblems(nb, details, [person()]), [])
  })
})

describe('privacyProblems', () => {
  test('the privacy statement with the three lines is fine; a changed number is reported', () => {
    const page = `<p>Adres: ${details.street}, ${details.postalCode} ${details.city}<br>${details.kvkLabel}: ${details.kvk}<br>${details.vatLabel}: ${details.vat}</p>`
    assert.deepEqual(privacyProblems(page, details), [])
    assert.match(privacyProblems(page.replace(details.vat, 'NL000000000B00'), details)[0], /Btw-nummer/)
  })
})

describe('telLinkProblems', () => {
  test('a page without a tel: link is fine, also with a mailto: link and the word tel in the text', () => {
    assert.deepEqual(telLinkProblems('<a href="mailto:naam@voorbeeld.example">mail</a><p>Hotel en tel</p>'), [])
  })

  test('a tel: link anywhere on the page is reported, in any form of writing', () => {
    for (const a of ['<a href="tel:+31612345678">bel</a>', "<a href='tel:0612345678'>bel</a>", '<a href=tel:0612345678>bel</a>', '<a HREF="TEL:0612345678">bel</a>', '<footer><a href=" tel:0612345678">bel</a></footer>'])
      assert.equal(telLinkProblems(a).length, 1, a)
  })
})
