// The build check for links to other websites: every <a href="https://other-site/..."> in a built page opens in a new tab
// (target="_blank"), has rel with noopener and noreferrer, and says so to a screen reader (the words in the aria-label or in a visually
// hidden text). The words come from app/utils/external-link.ts, the same file the component and the markdown options use.
import { NEW_TAB_TEXT } from '../app/utils/external-link.ts'

const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]

// `ownHost`: the host of the site itself (a link to it is not an external link)
export function externalLinkProblems(html, ownHost) {
  const body = html.slice(html.indexOf('<body'))
  const problems = []
  for (const m of body.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/g)) {
    const tag = m[0].match(/^<a\b[^>]*>/)[0]
    const href = attr(tag, 'href')
    if (!href || !/^https?:\/\//i.test(href)) continue
    let host
    try {
      host = new URL(href).host
    } catch {
      problems.push(`the link ${href} is not a valid address`)
      continue
    }
    if (host === ownHost) continue
    if (attr(tag, 'target') !== '_blank') problems.push(`the external link ${href} has no target="_blank"`)
    const rel = (attr(tag, 'rel') ?? '').split(/\s+/)
    for (const word of ['noopener', 'noreferrer'])
      if (!rel.includes(word)) problems.push(`the external link ${href} has no rel="${word}"`)
    const label = attr(tag, 'aria-label')
    const named = label ? label.includes(NEW_TAB_TEXT) : /class="visually-hidden"[^>]*>[^<]*opent in een nieuw tabblad/.test(m[0])
    if (!named) problems.push(`the external link ${href} does not say "${NEW_TAB_TEXT}" to a screen reader`)
  }
  return problems
}
