<script setup>
defineProps({ name: { type: String, required: true } })
const PATHS = {
  overview: 'M3 3h6v6H3zM11 3h6v4h-6zM11 9h6v8h-6zM3 11h6v6H3z',
  map: 'M3 5l4-2 6 2 4-2v12l-4 2-6-2-4 2zM7 3v12M13 5v12',
  camera: 'M3 6h10v8H3zM13 9l4-2v6l-4-2',
  analytics: 'M3 17h14M6 14V9M10 14V4M14 14v-7',
  alerts: 'M5 14V9a5 5 0 0110 0v5l1.5 1.5h-13zM8.5 17.5h3',
  more: 'M4 10h.01M10 10h.01M16 10h.01',
  chevron: 'M8 5l5 5-5 5',
  close: 'M5 5l10 10M15 5L5 15'
}
</script>

<template>
  <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="PATHS[name]" /></svg>
</template>
