// The addresses of the thank-you pages. A tiny module of its own: the forms import it (to go there and to fetch the page in
// advance), and the texts of the pages (texts/thanks.yml, app/thanks-content.ts) stay in the chunk of the thank-you pages and are not loaded with a form.
//
// The addresses are also in public/_headers, public/_redirects and the checks of the build (scripts/headers-check.mjs); a page is
// never linked: the visitor only comes there after a successful sending.
export const THANKS_PATHS = {
  'sheet-music': '/bladmuziek-aangevraagd/',
  contact: '/bericht-verzonden/',
  newsletter: '/nieuwsbrief-aangemeld/',
} as const
