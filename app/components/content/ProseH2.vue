<script setup lang="ts">
// A heading from Markdown without an anchor link in the heading. Nuxt Content makes every heading a link by default,
// which is an extra, unnecessary stop for screen readers and keyboard users.
defineProps<{ id?: string }>()
</script>

<template>
  <h2 :id="id">
    <slot />
  </h2>
</template>
