<script setup lang="ts">
// The thank-you page after the form for `newsletter` (see app/components/ThanksPage.vue): not linked, not indexed.
// No sign-up strip in the footer on this page: the visitor has just signed up (the footer reads this)
definePageMeta({ hideNewsletterStrip: true })
</script>

<template>
  <ThanksPage form="newsletter" />
</template>
