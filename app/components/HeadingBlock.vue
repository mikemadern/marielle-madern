<script setup lang="ts">
// A line of handwriting with the heading below it. The handwriting partly falls over the heading, as on the current site.
// The handwriting is a normal line, the heading is the real heading (so the heading structure is right).
defineProps<{
  // Without an accent there is only a heading
  accent?: string
  heading?: string
  level?: 1 | 2
  accentColor?: 'gold' | 'terracotta' | 'gold-text' | 'deep'
  normal?: boolean
  // The id of the heading, for aria-labelledby of the section around it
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
