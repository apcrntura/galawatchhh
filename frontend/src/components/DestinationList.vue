<script setup>
import { ref, computed } from 'vue'
import { useData } from '../stores/data'
import { reading, rank } from '../lib/overview'
import LevelTag from './LevelTag.vue'

const emit = defineEmits(['pick'])
const data = useData()
const query = ref('')

// lower-case and strip accents so "Peñablanca" matches "penablanca"
const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

// Every typed word must appear in the name or region
const results = computed(() => {
  const words = norm(query.value).split(/\s+/).filter(Boolean)
  return rank(data.items).filter(d => {
    const hay = norm(d.name + ' ' + d.region)
    return words.every(w => hay.includes(w))
  })
})

function pick(id) { data.selectedId = id; emit('pick', id) }
function onEnter() { if (results.value.length) pick(results.value[0].id) }
</script>

<template>
  <div class="dl">
    <div class="dl-search">
      <label class="field">Destinations
        <input v-model="query" type="search" placeholder="Search name or province" autocomplete="off" spellcheck="false" @keydown.enter.prevent="onEnter" @keydown.esc="query = ''">
      </label>
      <p class="note" aria-live="polite">{{ results.length }} of {{ data.items.length }}</p>
    </div>
    <ul class="dl-list">
      <li v-for="d in results" :key="d.id">
        <button type="button" class="dl-item" :class="{ on: d.id === data.selectedId }" :aria-current="d.id === data.selectedId || undefined" @click="pick(d.id)">
          <span class="dl-top"><b>{{ d.name }}</b><span class="dl-pct">{{ reading(d).pct == null ? '—' : reading(d).pct + '%' }}</span></span>
          <span class="dl-region">{{ d.region }}</span>
          <LevelTag :d="d" />
          <span class="dl-track"><span v-if="reading(d).pct != null" :style="{ width: reading(d).pct + '%', background: d.color }"></span></span>
        </button>
      </li>
    </ul>
    <p v-if="!results.length" class="empty">No destination matches "{{ query.trim() }}". <button type="button" class="btn small" @click="query = ''">Clear search</button></p>
  </div>
</template>

<style scoped>
.dl { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.dl-search { padding: 12px 12px 8px; border-bottom: 1px solid var(--line); }
.dl-search .note { margin-top: 4px; }
.dl-list { flex: 1; overflow-y: auto; list-style: none; overscroll-behavior: contain; }
.dl-item { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; width: 100%; padding: 10px 12px; border: 0; border-left: 3px solid transparent; border-bottom: 1px solid var(--line); background: #fff; text-align: left; cursor: pointer; color: var(--ink); }
.dl-item:hover { background: var(--bg); }
.dl-item.on { background: #f7f3e6; border-left-color: var(--gold); }
.dl-top { display: flex; justify-content: space-between; gap: 8px; width: 100%; font-size: 13px; }
.dl-pct { font-variant-numeric: tabular-nums; font-weight: 600; }
.dl-region { font-size: 12px; color: var(--t3); }
.dl-track { display: block; width: 100%; height: 3px; margin-top: 4px; background: var(--line); }
.dl-track span { display: block; height: 100%; }
</style>
