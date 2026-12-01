<script setup lang="ts">
// Brede gekleurde kopbalk met de paginatitel en twee bladtekeningen, zoals op de huidige site.
// **tekst** in de titel wordt vet (op Contact: "Neem **contact** op").
const props = defineProps<{
  title: string
  color: 'sage' | 'light-gold' | 'blush'
}>()

const parts = computed(() =>
  props.title.split('**').map((text, i) => ({ text, bold: i % 2 === 1 })),
)
</script>

<template>
  <div :class="['banner', `banner--${color}`]">
    <span class="banner__leaf banner__leaf--left" aria-hidden="true" />
    <span class="banner__leaf banner__leaf--right" aria-hidden="true" />
    <h1 class="banner__title">
      <template v-for="(part, i) in parts" :key="i">
        <b v-if="part.bold">{{ part.text }}</b>
        <template v-else>{{ part.text }}</template>
      </template>
    </h1>
  </div>
</template>
