<script setup lang="ts">
// Decides when the cookie card appears (only in the browser) and fetches the card itself (a separate, lazy chunk) only
// when it is needed: whoever already has a choice downloads nothing extra until they open 'Cookie-instellingen'.
// Is in app.vue and in error.vue, right after the link 'Ga naar de inhoud'.
const { state } = useCookieCard()

// Waits until the Adobe font (mae-variable) has loaded, at most 3 seconds. If the font comes after the card is shown,
// the lines of the card break differently and the card jumps up one or two lines: a layout shift (CLS) that is
// a large part of the score for a card of well over 400 px wide. The font comes in two steps (the stylesheet of the
// kit itself fetches another stylesheet with the @font-face), so we look at the font itself, not at the stylesheet.
// 'mae-variable Fallback' (a local font with the same metrics) is loaded at once and so does not count.
async function waitingForFont() {
  const end = Date.now() + 3000
  const loaded = () =>
    [...document.fonts].some(
      (f) => /^["']?mae-variable["']?$/.test(f.family) && f.status === 'loaded',
    )
  while (Date.now() < end && !loaded()) await new Promise((r) => setTimeout(r, 50))
  // One more frame: the page has then applied the font as well
  await new Promise((r) => requestAnimationFrame(() => r(null)))
}

onMounted(() => {
  const analytics = useNuxtApp().$analytics
  if (!analytics?.enabled) return
  // Only after hydration and a quiet moment: the banner must not delay the first view and the LCP
  onNuxtReady(() => {
    const show = async () => {
      await waitingForFont()
      if (state.value === 'geen' && analytics.choiceRead.value && analytics.keuze.value === null)
        state.value = 'eerste'
    }
    if ('requestIdleCallback' in window)
      window.requestIdleCallback(() => void show(), { timeout: 2000 })
    else setTimeout(() => void show(), 200)
  })
})
</script>

<template>
  <LazyCookieCard v-if="state !== 'geen'" />
</template>
