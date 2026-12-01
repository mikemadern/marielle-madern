// The stylesheet of Adobe Fonts (kit bxn6xtn, mae-variable) loads non-blocking: media="print" until it has loaded,
// so that the first view does not wait for the servers of Adobe (until the font is there, the text is in the
// fallback font from base.css). It sets itself to 'all' via onload (before the page has loaded) and afterwards via the
// reactive value below. The second is needed because Nuxt keeps track of the head and would otherwise set `media` back to
// 'print' when the page loads and on every change of page (then the font would drop out).
//
// This is in its own function because two places need it: `app.vue` for all pages, and `error.vue`:
// on an error (the 404 page) Nuxt shows `error.vue` instead of `app.vue`, and then the link was missing, so that the
// error page stayed in the fallback font.
export function useAdobeFont() {
  const adobeMedia = ref('print')
  onMounted(() => {
    adobeMedia.value = 'all'
  })
  useHead({
    link: [
      {
        rel: 'stylesheet',
        href: 'https://use.typekit.net/bxn6xtn.css',
        media: adobeMedia,
        onload: "this.media='all'",
      },
    ],
  })
}
