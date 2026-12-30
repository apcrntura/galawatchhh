<script setup>
import { ref, computed } from 'vue'
import { useData } from '../stores/data'
import { stamp } from '../lib/format'
import InsightsModal from '../components/InsightsModal.vue'

const data = useData()
const filter = ref('all')
const insights = ref(false)
const KIND = { entrance: 'Entrance', hallway: 'Hallway', room: 'Room' }
const LABEL = { online: 'Online', offline: 'Offline', maintenance: 'Maintenance' }
const FILTERS = ['all', 'online', 'offline', 'maintenance']

const groups = computed(() => data.items.filter(d => d.live).map(d => {
  // Older single-camera setup: the destination itself carries the one reading
  const cams = d.cameraList.length ? d.cameraList : [{
    id: d.id, name: data.cameras.find(c => c.destination_id === d.id)?.name || 'Camera', kind: '',
    state: d.camState, inside: d.camState === 'online' ? d.visitors : 0, peopleIn: d.peopleIn, peopleOut: d.peopleOut, updatedAt: d.updatedAt
  }]
  return { d, cams, insights: !!d.cameraList.length }
}))
const all = computed(() => groups.value.flatMap(g => g.cams))
const count = f => (f === 'all' ? all.value.length : all.value.filter(c => c.state === f).length)
const shown = computed(() => groups.value
  .map(g => ({ ...g, cams: g.cams.filter(c => filter.value === 'all' || c.state === filter.value) }))
  .filter(g => g.cams.length))

function openInsights(id) { data.selectedId = id; insights.value = true }
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div><h1>Camera Monitoring</h1><p>Counts appear only while a camera is online.</p></div>
      <div class="seg" role="group" aria-label="Filter by status">
        <button v-for="f in FILTERS" :key="f" type="button" :aria-pressed="filter === f" @click="filter = f">{{ f === 'all' ? 'All' : LABEL[f] }} {{ count(f) }}</button>
      </div>
    </div>

    <section v-for="g in shown" :key="g.d.id" class="panel">
      <div class="panel-head">
        <h2>{{ g.d.name }} <span class="note">· {{ g.d.camOnline }} of {{ g.d.camTotal }} online</span></h2>
        <button v-if="g.insights" type="button" class="btn small" @click="openInsights(g.d.id)">Camera insights</button>
      </div>
      <table class="table stack">
        <thead><tr><th>Camera</th><th>Status</th><th class="r">People in view</th><th class="r">In / out this session</th><th class="r">Last report</th></tr></thead>
        <tbody>
          <tr v-for="c in g.cams" :key="c.id">
            <td><b>{{ c.name }}</b><span class="sub">{{ KIND[c.kind] || 'Camera' }} · {{ g.d.region }}</span></td>
            <td><span class="tag" :class="c.state">{{ LABEL[c.state] }}</span></td>
            <td class="r" data-l="People in view">{{ c.state === 'online' ? c.inside : '—' }}</td>
            <td class="r" data-l="In / out this session">{{ c.state === 'online' ? c.peopleIn + ' / ' + c.peopleOut : '—' }}</td>
            <td class="r" data-l="Last report">{{ stamp(c.updatedAt) }}</td>
          </tr>
        </tbody>
      </table>
    </section>

    <section v-if="!shown.length" class="panel">
      <p class="empty">{{ all.length ? 'No camera has this status.' : 'No live cameras are set up. An administrator can add them in the Admin panel.' }}</p>
    </section>

    <InsightsModal v-if="insights" @close="insights = false" />
  </div>
</template>
