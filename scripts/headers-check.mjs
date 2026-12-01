// Check of public/_headers: 'X-Robots-Tag: noindex, nofollow' belongs to exactly two rules, the test address and the previews on workers.dev and
// the test address new.mariellemadern.nl, and never to a rule that also matches mariellemadern.nl or www.mariellemadern.nl (like '/*'
// or a pattern with a wildcard). A module without side effects, so it can be tested (tests/headers-check.test.mjs).

// The rules (the patterns) that get noindex, written as they are in _headers
export const NOINDEX_PATTERNS = [
  'https://:version.:subdomain.workers.dev/*',
  'https://new.mariellemadern.nl/*',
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
    if (!NOINDEX_PATTERNS.includes(pattern ?? '')) {
      problems.push(
        `_headers: X-Robots-Tag at the rule '${pattern}': noindex belongs only to ${NOINDEX_PATTERNS.join(' and ')}, never to the real domain`,
      )
    } else if (!/^\s*x-robots-tag\s*:\s*noindex\s*,\s*nofollow\s*$/i.test(l)) {
      problems.push(
        `_headers: the rule '${pattern}' must have exactly 'X-Robots-Tag: noindex, nofollow': '${l.trim()}'`,
      )
    } else noindex.add(pattern)
  }
  for (const p of NOINDEX_PATTERNS)
    if (!noindex.has(p)) problems.push(`_headers: the rule with noindex for '${p}' is missing`)
  return problems
}
