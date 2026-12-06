// The euro sign and the amount belong together: a line must never end with '€' and go on with the amount ('€ 11,95' broken over two lines). So in every
// visible text a non-breaking space (U+00A0) follows the euro sign, never an ordinary space. A module without side effects, so it can be tested
// (tests/euro-check.test.mjs); used by scripts/check.mjs (the content) and scripts/check-output.mjs (the built pages).
const NBSP = ' '

// An ordinary space (or a tab) after a euro sign
const ORDINARY = /€[ \t]/

// Where the text of a built page is: the HTML without script and style, and the texts in the meta tags (description, og, twitter)
export function visibleText(html) {
  const metas = [...html.matchAll(/<meta\b[^>]*\bcontent="([^"]*)"[^>]*>/g)].map((m) => m[1])
  const body = html
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
  return [body, ...metas].join('\n')
}

// Gives a list of problems (short texts) for a text: each euro sign with an ordinary space after it
export function euroProblems(text) {
  const problems = []
  const lines = String(text).split('\n')
  lines.forEach((line) => {
    let at = line.search(ORDINARY)
    while (at !== -1) {
      const around = line.slice(Math.max(0, at - 20), at + 20).replaceAll('\t', ' ')
      problems.push(`an ordinary space after '€' (use a non-breaking space, U+00A0): '${around}'`)
      const next = line.slice(at + 1).search(ORDINARY)
      at = next === -1 ? -1 : at + 1 + next
    }
  })
  return problems
}

export { NBSP }
