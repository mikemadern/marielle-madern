<script setup lang="ts">
// A message in a form: `error` (red border, exclamation mark) or `good` (green border, check mark), with the text in the
// slot. The form itself is responsible for placing `role`, `tabindex` and `ref` (they fall through to
// the outer `div`).
defineProps<{ kind: 'error' | 'good' }>()
</script>

<template>
  <div :class="['message', `message--${kind}`]">
    <svg
      v-if="kind === 'good'"
      class="message__icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="12" r="10.8" fill="none" stroke="currentColor" stroke-width="2.4" />
      <path
        d="M7 12.4l3.6 3.6 6.4-7"
        fill="none"
        stroke="currentColor"
        stroke-width="2.4"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
    <svg v-else class="message__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="12" fill="currentColor" />
      <path d="M12 6.5v7" stroke="#fff" stroke-width="2.6" stroke-linecap="round" />
      <circle cx="12" cy="17.4" r="1.6" fill="#fff" />
    </svg>
    <slot />
  </div>
</template>
