<script setup>
import { computed, defineAsyncComponent } from 'vue'
import { useRouter } from 'vue-router'
import { useData } from '../stores/data'
import { summarize, rank, attention, reading } from '../lib/overview'
import { num, stamp } from '../lib/format'
import LevelTag from '../components/LevelTag.vue'
import HistoryPanel from '../components/HistoryPanel.vue'
const MapPanel = defineAsyncComponent(() => import('../components/MapPanel.vue'))

const data = useData()
const router = useRouter()
const s = computed(() => summarize(data.items))
const rows = computed(() => rank(data.items))
const issues = computed(() => attention(data.items, data.alerts))
const recent = computed(() => data.alerts.slice(0, 4))
const name = id => data.destinations.find(d => d.id === id)?.name || id

function open(destId, to = '/map') {
  if (destId) data.selectedId = destId
  router.push(to === '/map' && destId ? { path: to, query: { focus: '1' } } : to)
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>Overview</h1>
        <p>Live camera data from {{ s.reporting }} of {{ s.monitored }} monitored destination{{ s.monitored === 1 ? '' : 's' }}<template v-if="s.sample">. {{ s.sample }} others have sample figures only and are not counted.</template></p>
      </div>
    </div>

    <section class="stats" aria-label="Current situation">
      <router-link class="stat" to="/cameras">
        <span class="stat-l">People in view now</span>
        <span class="stat-v">{{ num(s.people) }}</span>
        <span class="stat-s">{{ s.people == null ? 'No camera is reporting' : 'Across online cameras' }}</span>
      </router-link>
      <router-link class="stat" to="/map">
        <span class="stat-l">High-congestion destinations</span>
        <span class="stat-v" :class="{ high: s.high > 0 }">{{ num(s.high) }}</span>
        <span class="stat-s">{{ s.high == null ? 'Unknown without live data' : 'Of ' + s.reporting + ' reporting' }}</span>
      </router-link>
      <router-link class="stat" to="/cameras">
        <span class="stat-l">Cameras online</span>
        <span class="stat-v">{{ s.camsOnline }} <small>of {{ s.camsTotal }}</small></span>
        <span class="stat-s">{{ s.camsTotal - s.camsOnline }} offline or in maintenance</span>
      </router-link>
      <router-link class="stat" to="/alerts">
        <span class="stat-l">Unacknowledged alerts</span>
        <span class="stat-v">{{ data.alertsError ? '—' : data.alerts.filter(a => a.status === 'Unacknowledged').length }}</span>
        <span class="stat-s">{{ data.alertsError ? 'Alerts unavailable' : 'Among the latest 100' }}</span>
      </router-link>
    </section>

    <section class="panel">
      <div class="panel-head"><h2>Needs attention</h2></div>
      <ul v-if="issues.length" class="list">
        <li v-for="i in issues" :key="i.id">
          <span class="dot" :class="i.tone" aria-hidden="true"></span>
          <span class="grow"><b>{{ i.title }}</b><small>{{ i.text }}</small></span>
          <button type="button" class="btn small" @click="open(i.destId, i.to)">View</button>
        </li>
      </ul>
      <p v-else class="empty">{{ s.reporting ? 'No problems in the live data right now.' : 'Nothing to report. No camera is sending data.' }}</p>
    </section>

    <div class="cols">
      <section class="panel">
        <div class="panel-head"><h2>Destination ranking</h2><router-link to="/map">Open map</router-link></div>
        <table class="table stack">
          <thead><tr><th>Destination</th><th>Congestion</th><th class="r">Load</th><th class="r">Cameras</th><th class="r">Last report</th></tr></thead>
          <tbody>
            <tr v-for="d in rows" :key="d.id">
              <td><button type="button" class="row-link" @click="open(d.id)">{{ d.name }}</button><span class="sub">{{ d.region }}</span></td>
              <td><LevelTag :d="d" /></td>
              <td class="r" data-l="Load">{{ reading(d).pct == null ? '—' : reading(d).pct + '%' }}</td>
              <td class="r" data-l="Cameras online">{{ d.live ? d.camOnline + ' of ' + d.camTotal : '—' }}</td>
              <td class="r" data-l="Last report">{{ d.live ? stamp(d.updatedAt) : '—' }}</td>
            </tr>
          </tbody>
        </table>
        <p v-if="!rows.length" class="empty">No destinations have been added yet.</p>
      </section>

      <div class="side">
        <section class="panel">
          <div class="panel-head"><h2>Recent alerts</h2><router-link to="/alerts">All alerts</router-link></div>
          <p v-if="data.alertsError" class="empty" role="alert">{{ data.alertsError }}</p>
          <ul v-else-if="recent.length" class="list">
            <li v-for="a in recent" :key="a.id">
              <span class="grow"><b>{{ name(a.destination_id) }}: {{ a.people_inside }} people</b><small>{{ stamp(a.triggered_at) }} · {{ a.status }}</small></span>
            </li>
          </ul>
          <p v-else class="empty">No alerts have been raised.</p>
        </section>
        <section class="panel">
          <div class="panel-head"><h2>Locations</h2><router-link to="/map">Full map</router-link></div>
          <MapPanel preview />
        </section>
      </div>
    </div>

    <HistoryPanel />
  </div>
</template>

<style scoped>
.side { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
</style>
