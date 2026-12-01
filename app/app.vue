<script setup lang="ts">
// Every page supplies the full title, as in documenten/inhoud/seo.md. No template.
useHead({ titleTemplate: '%s' })

// The non-blocking stylesheet of Adobe Fonts (see app/composables/useAdobeFont.ts); error.vue uses the same function
useAdobeFont()
</script>

<template>
  <div class="page">
    <a class="skip-link" href="#main-content">Ga naar de inhoud</a>
    <CookieManager />
    <SiteHeader />
    <main id="main-content" tabindex="-1">
      <NuxtPage />
    </main>
    <SiteFooter />
  </div>
</template>
