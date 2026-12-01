// Marks the page as loaded: `html.app-mounted` as soon as the app has been mounted in the browser. The explanation line of the sign-up form
// in the footer (form.css, `.without-script`) only counts for a page whose script did not load; the form itself wakes up later, when
// the strip comes into view, and the line must not appear in between (and then disappear again, a layout shift).
export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.hook('app:mounted', () => document.documentElement.classList.add('app-mounted'))
})
