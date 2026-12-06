<script setup>
import { ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { useData } from '../stores/data'

const data = useData()
const open = ref(false)
const close = () => { open.value = false }
onMounted(() => document.addEventListener('click', close))
onBeforeUnmount(() => document.removeEventListener('click', close))

function toggle() {
  open.value = !open.value
  if (open.value) data.markAlertsSeen()
}
// A new alert arriving while the list is open counts as seen straight away
watch(() => data.alerts, () => { if (open.value) data.markAlertsSeen() })

function pick(id) { data.selectedId = id; open.value = false }
const name = (id) => data.destinations.find(d => d.id === id)?.name || id
const when = (t) => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
</script>

<template>
  <div class="alerts-wrap">
    <button class="tb-btn" type="button" :aria-expanded="open" @click.stop="toggle">
      Alerts<span v-if="data.unseenAlerts" class="tb-count" :aria-label="data.unseenAlerts + ' new alerts'">{{ data.unseenAlerts > 9 ? '9+' : data.unseenAlerts }}</span>
    </button>
    <div class="alerts-panel" :class="{ open }" @click.stop>
      <div class="alerts-head">Overcrowding Alerts</div>
      <div class="alerts-list">
        <div v-if="!data.highs.length" class="alerts-empty">No active overcrowding alerts.</div>
        <div v-for="d in data.highs" :key="d.id" class="alert-row" @click="pick(d.id)">
          <div class="alert-row-top">
            <div class="alert-row-name">{{ d.name }}</div>
            <div class="alert-row-cap">{{ d.cap }}%</div>
          </div>
          <div class="alert-row-msg">{{ d.note }}</div>
        </div>
        <div v-if="data.alerts.length" class="alert-log">
          <div class="alert-log-head">Alert log</div>
          <div v-for="a in data.alerts.slice(0, 5)" :key="a.id" class="log-row">
            <div>
              {{ name(a.destination_id) }}: {{ a.people_inside }} people
              <small>{{ when(a.triggered_at) }} · {{ a.status }}</small>
            </div>
            <button v-if="a.status === 'Unacknowledged'" class="mini-btn" @click="data.acknowledge(a.id)">Acknowledge</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.tb-btn { position: relative; height: 34px; padding: 0 14px; border-radius: 6px; border: 1px solid #3a4d7d; background: transparent; color: #E8ECF5; font: 600 12.5px 'Segoe UI', system-ui, sans-serif; cursor: pointer; }
.tb-btn:hover { background: rgba(255, 255, 255, .08); }
.tb-btn:focus-visible { outline: 2px solid #C9A84C; outline-offset: 2px; }
.tb-count { position: absolute; top: -6px; right: -6px; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: #dc2626; color: #fff; font: 700 10.5px 'Segoe UI', system-ui, sans-serif; display: flex; align-items: center; justify-content: center; }
</style>
