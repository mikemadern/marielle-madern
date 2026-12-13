import { labels as T } from '../texts-generated/labels.ts'

// A link to another website always opens in a new tab, and says so to a screen reader only (the look does not change).
// One place for the words and the attributes: the component ExternalLink (app/components/ExternalLink.vue) and the options of the
// markdown renderer (nuxt.config.ts) use them, and the build check (scripts/check-output.mjs) checks the result in the built pages.
export const NEW_TAB_TEXT = T.newTab
export const NEW_TAB_TARGET = '_blank'
export const NEW_TAB_REL = ['noopener', 'noreferrer']

// The name of a link with an icon only (or with its own aria-label) gets the note behind it: 'Facebook (opent in een nieuw tabblad)'
export const withNewTabNote = (label: string) => `${label} (${NEW_TAB_TEXT})`
