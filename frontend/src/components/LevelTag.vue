<script setup>
import { computed } from 'vue'
import { reading } from '../lib/overview'
const props = defineProps({ d: { type: Object, required: true } })
const r = computed(() => reading(props.d))
</script>

<template>
  <span class="tag" :class="r.level || r.state">{{ r.label }}</span>
</template>
