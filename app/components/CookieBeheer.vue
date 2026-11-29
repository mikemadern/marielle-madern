<script setup lang="ts">
// Beslist wanneer de cookiekaart verschijnt (alleen in de browser) en haalt de kaart zelf (een aparte, lazy chunk) pas op
// als hij nodig is: wie al een keuze heeft, downloadt niets extra tot hij 'Cookie-instellingen' opent.
// Staat in app.vue en in error.vue, direct na de link 'Ga naar de inhoud'.
const { stand } = useCookieKaart()

// Wacht tot het lettertype van Adobe (mae-variable) is geladen, hoogstens 3 seconden. Komt het lettertype nadat de kaart staat,
// dan breken de regels van de kaart anders af en springt de kaart een of twee regels omhoog: een layoutverschuiving (CLS) die bij
// een kaart van ruim 400 px breed een groot deel van de score is. Het lettertype komt in twee stappen (het stylesheet van de
// kit haalt zelf nog een stylesheet met de @font-face op), dus kijken we naar het lettertype zelf, niet naar het stylesheet.
// 'mae-variable Fallback' (een lokaal lettertype met dezelfde maten) is meteen geladen en telt dus niet mee.
async function wachtOpLettertype() {
  const eind = Date.now() + 3000
  const geladen = () =>
    [...document.fonts].some(
      (f) => /^["']?mae-variable["']?$/.test(f.family) && f.status === 'loaded',
    )
  while (Date.now() < eind && !geladen()) await new Promise((r) => setTimeout(r, 50))
  // Eén beeldvenster erbij: de pagina heeft het lettertype dan ook toegepast
  await new Promise((r) => requestAnimationFrame(() => r(null)))
}

onMounted(() => {
  const meten = useNuxtApp().$meten
  if (!meten?.aan) return
  // Pas na de hydratie en een rustig moment: de banner mag de eerste weergave en de LCP niet vertragen
  onNuxtReady(() => {
    const toon = async () => {
      await wachtOpLettertype()
      if (stand.value === 'geen' && meten.gelezen.value && meten.keuze.value === null)
        stand.value = 'eerste'
    }
    if ('requestIdleCallback' in window)
      window.requestIdleCallback(() => void toon(), { timeout: 2000 })
    else setTimeout(() => void toon(), 200)
  })
})
</script>

<template>
  <LazyCookieKaart v-if="stand !== 'geen'" />
</template>
