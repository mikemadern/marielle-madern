// Check of public/_headers: 'X-Robots-Tag: noindex, nofollow' belongs to exactly these rules: the three thank-you pages
// (NOINDEX_PAGES), and never to another rule that also matches mariellemadern.nl or www.mariellemadern.nl (like '/*' or a
// pattern with a wildcard). A module without side effects, so it can be tested (tests/headers-check.test.mjs).

// The rules for a whole host name that get noindex, written as they are in _headers. Empty since the go-live (2026-12-19): the
// test address new.mariellemadern.nl is gone. A temporary test address gets its rule here and in _headers, in the same PR.
export const NOINDEX_PATTERNS = []

// The pages that are noindex on purpose, on every host name: the thank-you pages after a form (app/components/ThanksPage.vue). Each one
// must have its own rule with noindex in _headers and the meta tag robots noindex in the page, and is not in the sitemap and not
// linked (scripts/check-output.mjs). Every other page with noindex stays an error.
export const NOINDEX_PAGES = [
  '/bladmuziek-aangevraagd/',
  '/bericht-verzonden/',
  '/nieuwsbrief-aangemeld/',
]

// Returns the list of problems (empty when everything is right)
export function headerProblems(text) {
  const problems = []
  const noindex = new Set()
  let pattern = null
  for (const l of text.split('\n')) {
    if (!l.trim() || l.trim().startsWith('#')) continue
    if (!/^\s/.test(l)) {
      pattern = l.trim()
      continue
    }
    if (!/^\s*x-robots-tag\s*:/i.test(l)) continue
    if (![...NOINDEX_PATTERNS, ...NOINDEX_PAGES].includes(pattern ?? '')) {
      problems.push(
        `_headers: X-Robots-Tag at the rule '${pattern}': noindex belongs only to ${[...NOINDEX_PATTERNS, ...NOINDEX_PAGES].join(' and ')}, never to the rest of the real domain`,
      )
    } else if (!/^\s*x-robots-tag\s*:\s*noindex\s*,\s*nofollow\s*$/i.test(l)) {
      problems.push(
        `_headers: the rule '${pattern}' must have exactly 'X-Robots-Tag: noindex, nofollow': '${l.trim()}'`,
      )
    } else noindex.add(pattern)
  }
  for (const p of [...NOINDEX_PATTERNS, ...NOINDEX_PAGES])
    if (!noindex.has(p)) problems.push(`_headers: the rule with noindex for '${p}' is missing`)
  return problems
}
