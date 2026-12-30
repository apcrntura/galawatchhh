<script setup>
import { ref, onMounted, onBeforeUnmount, watch } from 'vue'
import { useRouter } from 'vue-router'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useData } from '../stores/data'
import { reading } from '../lib/overview'

// preview = the small, still map on the Overview. Without it: the full interactive map.
const props = defineProps({ preview: Boolean })
const emit = defineEmits(['pick'])
const data = useData()
const router = useRouter()
const el = ref(null)
let map = null
let markers = {}
let observer = null

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const MARK = { high: 'H', med: 'M', low: 'L' }
const summary = d => {
  const r = reading(d)
  return r.pct == null ? r.label : `${r.label}, ${r.pct}% of capacity`
}

function drawPins() {
  if (!map) return
  const reopen = Object.keys(markers).find(id => markers[id].isPopupOpen())
  Object.values(markers).forEach(m => m.remove())
  markers = {}
  data.items.forEach(d => {
    const r = reading(d)
    const on = !props.preview && d.id === data.selectedId
    const html = `<span class="pin-dot ${r.level || r.state}${on ? ' on' : ''}"><b>${MARK[r.level] || (d.live ? '–' : 'S')}</b></span>`
    const m = L.marker([Number(d.lat), Number(d.lng)], {
      icon: L.divIcon({ className: 'pin', iconSize: [28, 28], iconAnchor: [14, 14], popupAnchor: [0, -14], html }),
      title: `${d.name}: ${summary(d)}`, zIndexOffset: on ? 1000 : d.live ? 500 : 0,
      interactive: !props.preview, keyboard: !props.preview
    }).addTo(map)
    if (!props.preview) {
      m.bindPopup(`<strong>${esc(d.name)}</strong><br>${esc(d.region)}<br>${esc(summary(d))}`, { autoPan: false })
      m.on('click', () => { data.selectedId = d.id; emit('pick', d.id) })
    }
    markers[d.id] = m
  })
  if (reopen && markers[reopen]) markers[reopen].openPopup()
}

function fitAll() {
  if (map && data.items.length) map.fitBounds(data.items.map(d => [Number(d.lat), Number(d.lng)]), props.preview
    ? { padding: [30, 30] }
    : { paddingTopLeft: [30, 70], paddingBottomRight: [30, 100] })
}
function focusSelected() {
  const d = data.selected
  if (d && map) map.flyTo([Number(d.lat), Number(d.lng)], d.live ? 17 : 12)
}
defineExpose({ fitAll, focusSelected })

onMounted(() => {
  const still = props.preview
  map = L.map(el.value, {
    zoomControl: false, dragging: !still, touchZoom: !still, scrollWheelZoom: !still,
    doubleClickZoom: !still, boxZoom: !still, keyboard: !still, tap: !still
  }).setView([12.8, 122], 5)
  if (!still) L.control.zoom({ position: 'topright' }).addTo(map)
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 18, attribution: '&copy; OpenStreetMap contributors'
  }).addTo(map)
  drawPins()
  fitAll()
  // keep the map correct when panels open, close or the device rotates
  observer = new ResizeObserver(() => map && map.invalidateSize())
  observer.observe(el.value)
})
onBeforeUnmount(() => { observer?.disconnect(); if (map) {
    map.stop()
    map._animatingZoom = false   // Leaflet otherwise finishes a zoom animation on the removed map and throws
    map.remove(); map = null
  } markers = {} })

watch(() => data.items.map(d => [d.id, d.name, d.lat, d.lng, d.cap, d.level, d.camState].join()).join('|'), drawPins)
watch(() => data.selectedId, () => { if (!props.preview) { drawPins(); focusSelected() } })
</script>

<template>
  <div class="map-box" :class="{ preview }">
    <div ref="el" class="map-el"></div>
    <button v-if="preview" type="button" class="map-cover" aria-label="Open the Destination Map" @click="router.push('/map')"></button>
  </div>
</template>

<style>
.map-box { position: relative; height: 100%; isolation: isolate; }
.map-box.preview { height: 240px; }
.map-el { position: absolute; inset: 0; background: #dde3ea; }
.map-cover { position: absolute; inset: 0; z-index: 1000; border: 0; background: transparent; cursor: pointer; }
.map-box.preview .leaflet-control-attribution { position: relative; z-index: 1001; font-size: 10px; }
.pin { background: none; border: 0; }
.pin-dot { display: flex; align-items: center; justify-content: center; width: 28px; height: 28px; border-radius: 50%; border: 2px solid #fff; box-shadow: 0 1px 5px rgba(13, 27, 62, .45); background: var(--off); color: #fff; font: 700 12px var(--font); }
.pin-dot.low { background: var(--low); }
.pin-dot.med { background: var(--med); }
.pin-dot.high { background: var(--high); }
.pin-dot.sample { background: #fff; color: var(--off); border: 2px dashed var(--off); }
.pin-dot.on { outline: 3px solid var(--gold); outline-offset: 1px; transform: scale(1.15); }
</style>
