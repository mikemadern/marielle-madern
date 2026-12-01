<script setup lang="ts">
// A field of a form: label above the field, the field itself in the slot, and below it the place for the error message
// (always present, for screen readers: `role="alert"`). The message has an icon and text, so the error is not
// visible by color alone. The field itself gets `aria-invalid` and `aria-describedby` (pointing to `errorId`) and
// the class `field__input` for the style; the form does that, because it knows what kind of field it is.
// With `help` there is a help text between the label and the field (id `<id>-help`; the form links it with
// `aria-describedby`). An input with `field__input--textarea` (a `textarea`) is 168 px high.
// With `optional` there is '(optioneel)' in the label, in a calm grey and normal weight: it belongs to the name of the field.
defineProps<{
  id: string
  errorId: string
  label: string
  optional?: string
  help?: string
  error?: string | null
}>()
</script>

<template>
  <div :class="['field', help && 'field--help']">
    <!-- The field itself is in the slot (and has the `id`), so the label belongs to it via `for` -->
    <template v-if="help">
      <!-- eslint-disable-next-line vuejs-accessibility/label-has-for -->
      <label :for="id" class="field__label field__label--help">{{ label }}</label>
      <p :id="`${id}-help`" class="field__help">{{ help }}</p>
      <slot />
    </template>
    <!-- eslint-disable-next-line vuejs-accessibility/label-has-for -->
    <label v-else :for="id" class="field__caption">
      <span class="field__label"
        >{{ label }}<span v-if="optional" class="field__optional"> ({{ optional }})</span></span
      >
      <slot />
    </label>
    <div :id="errorId" role="alert">
      <p v-if="error" class="field__error">
        <svg class="message__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <circle cx="12" cy="12" r="12" fill="currentColor" />
          <path d="M12 6.5v7" stroke="#fff" stroke-width="2.6" stroke-linecap="round" />
          <circle cx="12" cy="17.4" r="1.6" fill="#fff" />
        </svg>
        {{ error }}
      </p>
    </div>
  </div>
</template>
