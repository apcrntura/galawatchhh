<script setup>
import { ref, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { useData } from '../stores/data'
import DestinationList from '../components/DestinationList.vue'
import DetailsPanel from '../components/DetailsPanel.vue'
import MapPanel from '../components/MapPanel.vue'
import AppIcon from '../components/AppIcon.vue'

const data = useData()
const map = ref(null)
const route = useRoute()
// Side panels on wide screens, sheets on small ones
const listOpen = ref(window.matchMedia('(min-width: 901px)').matches)
const detailsOpen = ref(window.matchMedia('(min-width: 1181px)').matches)
const narrow = () => window.matchMedia('(max-width: 900px)').matches

onMounted(() => {
  if (route.query.focus) { detailsOpen.value = true; listOpen.value = !narrow(); map.value?.focusSelected() }
})

function picked() {
  map.value?.focusSelected()
  detailsOpen.value = true
  if (narrow()) listOpen.value = false
}
function toggle(which) {
  const target = which === 'list' ? listOpen : detailsOpen
  target.value = !target.value
  if (target.value && narrow()) (which === 'list' ? detailsOpen : listOpen).value = false
}
function showAll() { map.value?.fitAll() }
</script>

<template>
  <div class="mapview">
    <h1 class="sr">Destination Map</h1>
    <aside v-show="listOpen" class="side left" aria-label="Destinations">
      <button type="button" class="sheet-close" aria-label="Close destinations" @click="listOpen = false"><AppIcon name="close" /></button>
      <DestinationList @pick="picked" />
    </aside>

    <div class="stage">
      <MapPanel ref="map" @pick="picked" />
      <div class="tools">
        <button type="button" class="btn small" :aria-pressed="listOpen" @click="toggle('list')">Destinations</button>
        <button type="button" class="btn small" :aria-pressed="detailsOpen" @click="toggle('details')">Details</button>
        <button type="button" class="btn small" @click="showAll">Show all</button>
      </div>
      <div class="key" aria-label="Map key">
        <span><i class="pin-dot low">L</i>Low (to {{ data.settings.medium }}%)</span>
        <span><i class="pin-dot med">M</i>Medium (to {{ data.settings.high }}%)</span>
        <span><i class="pin-dot high">H</i>High</span>
        <span><i class="pin-dot">–</i>No live data</span>
        <span><i class="pin-dot sample">S</i>Sample</span>
      </div>
    </div>

    <aside v-show="detailsOpen" class="side right" aria-label="Destination details">
      <button type="button" class="sheet-close" aria-label="Close details" @click="detailsOpen = false"><AppIcon name="close" /></button>
      <DetailsPanel />
    </aside>
  </div>
</template>

<style scoped>
.mapview { height: 100%; display: flex; position: relative; overflow: hidden; }
.sr { position: absolute; left: -9999px; }
.side { position: relative; display: flex; flex-direction: column; min-height: 0; background: #fff; flex-shrink: 0; }
.left { width: 270px; border-right: 1px solid var(--line); }
.right { width: 330px; border-left: 1px solid var(--line); }
.stage { flex: 1; min-width: 0; position: relative; }
.tools { position: absolute; top: 10px; left: 10px; right: 56px; z-index: 5; display: flex; gap: 6px; flex-wrap: wrap; }
.tools .btn { box-shadow: 0 1px 4px rgba(13, 27, 62, .2); }
.tools .btn[aria-pressed=true] { background: var(--navy); border-color: var(--navy); color: #fff; }
.key { position: absolute; left: 10px; bottom: 24px; z-index: 5; display: flex; flex-wrap: wrap; gap: 4px 12px; max-width: calc(100% - 20px); background: #fff; border: 1px solid var(--line); border-radius: var(--radius); padding: 6px 10px; font-size: 11.5px; color: var(--t2); }
.key span { display: inline-flex; align-items: center; gap: 5px; }
.key .pin-dot { width: 17px; height: 17px; font-size: 9px; font-style: normal; box-shadow: none; }
.sheet-close { position: absolute; top: 6px; right: 6px; z-index: 2; width: 36px; height: 36px; border: 0; background: transparent; color: var(--t2); cursor: pointer; display: none; align-items: center; justify-content: center; }
@media (max-width: 1180px) {
  .right { position: absolute; top: 0; bottom: 0; right: 0; z-index: 10; box-shadow: -8px 0 24px rgba(13, 27, 62, .18); width: min(340px, 100%); }
  .sheet-close { display: flex; }
}
@media (max-width: 900px) {
  .side.left, .side.right { position: absolute; left: 0; right: 0; bottom: 0; top: auto; width: auto; height: 62%; z-index: 10; border: 0; border-radius: 12px 12px 0 0; box-shadow: 0 -8px 24px rgba(13, 27, 62, .22); }
  .key { font-size: 11px; }
}
@media (max-height: 500px) and (max-width: 950px) {
  .side.left, .side.right { top: 0; height: auto; width: min(320px, 70%); right: auto; border-radius: 0; }
  .side.right { left: auto; right: 0; }
  .key { display: none; }
}
@media (prefers-reduced-motion: no-preference) and (max-width: 900px) {
  .side { animation: up .18s ease-out; }
  @keyframes up { from { transform: translateY(24px); opacity: 0; } }
}
</style>
