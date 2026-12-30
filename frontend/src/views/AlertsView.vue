<script setup>
import { ref, computed, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useData } from '../stores/data'
import { stamp } from '../lib/format'

const data = useData()
const router = useRouter()
const filter = ref('all')
const busy = ref(null)
// Alerts on screen count as seen
watch(() => data.alerts, () => data.markAlertsSeen(), { immediate: true })

const list = computed(() => data.alerts.filter(a => filter.value === 'all' || a.status === filter.value))
const name = id => data.destinations.find(d => d.id === id)?.name || id
const view = id => { data.selectedId = id; router.push('/map') }
async function ack(id) { busy.value = id; await data.acknowledge(id); busy.value = null }
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div><h1>Alerts</h1><p>Overcrowding alerts, newest first (latest 100).</p></div>
      <div class="seg" role="group" aria-label="Filter alerts">
        <button v-for="f in ['all', 'Unacknowledged', 'Acknowledged']" :key="f" type="button" :aria-pressed="filter === f" @click="filter = f">{{ f === 'all' ? 'All' : f }}</button>
      </div>
    </div>

    <section v-if="data.highs.length" class="panel">
      <div class="panel-head"><h2>Overcrowded now</h2></div>
      <ul class="list">
        <li v-for="d in data.highs" :key="d.id">
          <span class="dot high" aria-hidden="true"></span>
          <span class="grow"><b>{{ d.name }}: {{ d.visitors }} people</b><small>{{ d.note }}</small></span>
          <button type="button" class="btn small" @click="view(d.id)">View</button>
        </li>
      </ul>
    </section>

    <section class="panel">
      <div class="panel-head"><h2>Alert log</h2></div>
      <p v-if="data.alertsError" class="empty" role="alert">{{ data.alertsError }}</p>
      <ul v-else-if="list.length" class="list">
        <li v-for="a in list" :key="a.id">
          <span class="dot" :class="a.status === 'Unacknowledged' ? 'high' : 'off'" aria-hidden="true"></span>
          <span class="grow"><b>{{ name(a.destination_id) }}: {{ a.people_inside }} people<template v-if="a.limit_value"> (limit {{ a.limit_value }})</template></b><small>{{ stamp(a.triggered_at) }} · {{ a.status }}</small></span>
          <button v-if="a.status === 'Unacknowledged'" type="button" class="btn small" :disabled="busy === a.id" @click="ack(a.id)">Acknowledge</button>
        </li>
      </ul>
      <p v-else class="empty">{{ data.alerts.length ? 'No alerts match this filter.' : 'No alerts have been raised.' }}</p>
    </section>
  </div>
</template>
