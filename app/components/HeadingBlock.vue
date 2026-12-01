<script setup lang="ts">
// Handschriftregel met de kop eronder. Het handschrift valt deels over de kop, zoals op de huidige site.
// Het handschrift is een gewone regel, de kop is de echte kop (zo klopt de koppenstructuur).
defineProps<{
  // Zonder accent staat er alleen een kop
  accent?: string
  heading?: string
  level?: 1 | 2
  accentColor?: 'gold' | 'terracotta' | 'gold-text' | 'deep'
  normal?: boolean
  // Het id van de kop, voor aria-labelledby van de sectie eromheen
  headingId?: string
}>()
</script>

<template>
  <div class="heading-block">
    <p
      v-if="accent"
      :class="['accent', accentColor && accentColor !== 'gold' && `accent--${accentColor}`]"
    >
      {{ accent }}
    </p>
    <component
      :is="`h${level ?? 2}`"
      v-if="heading"
      :id="headingId"
      class="heading"
      :style="normal ? 'text-transform: none' : undefined"
      >{{ heading }}</component
    >
  </div>
</template>
