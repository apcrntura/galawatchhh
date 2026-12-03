<script setup>
import { ref, computed } from 'vue'
import { useData } from '../stores/data'

const data = useData()
const query = ref('')

// lower-case and strip accents so "Angeles" matches "angeles" and "Peñablanca" matches "penablanca"
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

// Every typed word must appear in the name or region ("city pampanga" finds Angeles City, Pampanga)
const results = computed(() => {
  const words = norm(query.value).split(/\s+/).filter(Boolean)
  if (!words.length) return data.items
  return data.items.filter(d => {
    const hay = norm(d.name + ' ' + d.region)
    return words.every(w => hay.includes(w))
  })
})

const searching = computed(() => query.value.trim() !== '')

function pick(id) { data.selectedId = id }
function onEnter() { if (results.value.length) pick(results.value[0].id) }   // Enter opens the first match
function clear() { query.value = '' }
</script>

<template>
  <div class="dest-panel">
    <div class="dest-search">
      <svg class="dest-search-icon" viewBox="0 0 20 20" width="14" height="14" aria-hidden="true">
        <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="2"/>
        <line x1="12.8" y1="12.8" x2="18" y2="18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      </svg>
      <input
        v-model="query" type="text" class="dest-search-input"
        placeholder="Search destinations"
        aria-label="Search destinations" autocomplete="off" spellcheck="false"
        @keydown.enter.prevent="onEnter" @keydown.esc="clear"
      >
      <button v-if="searching" type="button" class="dest-search-clear" aria-label="Clear search" @click="clear">&times;</button>
    </div>
    <div v-if="searching" class="dest-count">{{ results.length }} of {{ data.items.length }} destinations</div>

    <div class="dest-list-wrap">
      <div
        v-for="d in results" :key="d.id"
        class="dest-item" :class="{ active: d.id === data.selectedId }"
        @click="pick(d.id)"
      >
        <div class="dest-top">
          <div class="dest-name">{{ d.name }}</div>
          <div class="dest-cap" :style="{ color: d.color }">{{ d.cap }}%</div>
        </div>
        <div class="dest-region">{{ d.region }}</div>
        <div class="dest-bar-track"><div class="dest-bar-fill" :style="{ background: d.color, width: d.cap + '%' }"></div></div>
      </div>
      <div v-if="!results.length" class="dest-empty">
        No destination matches "{{ query.trim() }}".
        <button type="button" class="dest-empty-btn" @click="clear">Clear search</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* Fills the space under the "Destinations" title. The search box stays fixed; only the list scrolls. */
.dest-panel { flex: 1; min-height: 0; display: flex; flex-direction: column; }

.dest-search { position: relative; flex-shrink: 0; padding: 2px 10px 8px; }
.dest-search-icon { position: absolute; left: 20px; top: 11px; color: #94a3b8; pointer-events: none; }
.dest-search-input {
  width: 100%; box-sizing: border-box; padding: 8px 28px 8px 30px;
  font: inherit; font-size: 12.5px; color: #1e293b;
  background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; outline: none;
}
.dest-search-input::placeholder { color: #94a3b8; }
.dest-search-input:focus { background: #fff; border-color: #0ea5e9; box-shadow: 0 0 0 3px rgba(14, 165, 233, .15); }
.dest-search-clear {
  position: absolute; right: 16px; top: 6px; width: 22px; height: 22px; line-height: 20px; padding: 0;
  border: 0; border-radius: 50%; background: transparent; color: #64748b; font-size: 18px; cursor: pointer;
}
.dest-search-clear:hover { background: #e2e8f0; color: #1e293b; }
.dest-count { flex-shrink: 0; padding: 0 12px 6px; font-size: 10.5px; color: #64748b; }

/* The list: scrolls, and the scrollbar is clearly visible (the global one is only 4px and almost transparent) */
.dest-list-wrap {
  flex: 1; min-height: 0; overflow-y: auto; padding: 8px 6px 8px 8px;
  scrollbar-width: thin; scrollbar-color: #94a3b8 #eef2f7;
}
@supports not (scrollbar-width: thin) {
  .dest-list-wrap::-webkit-scrollbar { width: 10px; }
  .dest-list-wrap::-webkit-scrollbar-track { background: #eef2f7; border-radius: 5px; }
  .dest-list-wrap::-webkit-scrollbar-thumb { background: #94a3b8; border-radius: 5px; }
  .dest-list-wrap::-webkit-scrollbar-thumb:hover { background: #64748b; }
}

.dest-empty { padding: 18px 8px; text-align: center; font-size: 12px; color: #64748b; line-height: 1.5; }
.dest-empty-btn { display: block; margin: 8px auto 0; padding: 4px 12px; font: inherit; font-size: 11.5px; color: #0369a1; background: #f0f9ff; border: 1px solid #bae6fd; border-radius: 6px; cursor: pointer; }
</style>
