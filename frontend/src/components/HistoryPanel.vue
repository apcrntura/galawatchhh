<script setup>
import { ref, computed, watch } from 'vue'
import { useData } from '../stores/data'
import { series, periodStats, addDays } from '../lib/overview'
import { dayLabel, num, today } from '../lib/format'

const data = useData()
const live = computed(() => data.items.filter(d => d.live))
const destId = ref('')
watch(live, list => { if (!list.some(d => d.id === destId.value)) destId.value = list[0]?.id || '' }, { immediate: true })
watch(() => [data.endDate, data.rangeDays], () => data.loadHistory(), { immediate: true })

const ready = computed(() => data.history.days === data.rangeDays && data.history.end === data.endDate)
const current = computed(() => (ready.value ? series(data.history.rows, destId.value, data.endDate, data.rangeDays) : []))
const previous = computed(() => (ready.value ? series(data.history.rows, destId.value, addDays(data.endDate, -data.rangeDays), data.rangeDays) : []))
const now = computed(() => periodStats(current.value))
const before = computed(() => periodStats(previous.value))
const max = computed(() => Math.max(1, now.value.maxPeak || 0))
const change = computed(() => {
  if (now.value.avgPeak == null || !before.value.avgPeak) return 'No earlier period to compare'
  const p = Math.round((now.value.avgPeak / before.value.avgPeak - 1) * 100)
  return p === 0 ? 'Same as the period before' : `${Math.abs(p)}% ${p > 0 ? 'higher' : 'lower'} than the period before`
})
const showLabel = i => data.rangeDays <= 7 || i % 5 === 4
function setEnd(e) { data.endDate = e.target.value || today() }
</script>

<template>
  <section class="panel">
    <div class="panel-head hist-head">
      <h2>Visitor history <span class="note">· most people in view at one time, per day</span></h2>
      <div class="filters">
        <select v-if="live.length > 1" v-model="destId" class="input" aria-label="Destination">
          <option v-for="d in live" :key="d.id" :value="d.id">{{ d.name }}</option>
        </select>
        <input class="input" type="date" :value="data.endDate" :max="today()" aria-label="Period ending on" @change="setEnd">
        <div class="seg" role="group" aria-label="Monitoring period">
          <button v-for="n in [1, 7, 30]" :key="n" type="button" :aria-pressed="data.rangeDays === n" @click="data.rangeDays = n">{{ n === 1 ? 'Day' : n + ' days' }}</button>
        </div>
      </div>
    </div>
    <div class="panel-body">
      <p v-if="!live.length" class="empty">No destination has a live camera, so there is no history.</p>
      <p v-else-if="data.history.error" class="empty" role="alert">{{ data.history.error }}</p>
      <div v-else-if="!ready" class="skeleton" style="height:160px" aria-busy="true"></div>
      <p v-else-if="!now.days" class="empty">No camera data was recorded from {{ dayLabel(current[0].day) }} to {{ dayLabel(data.endDate) }}.</p>
      <template v-else>
        <div class="bars" role="img" :aria-label="'Daily peaks: ' + current.map(x => dayLabel(x.day) + ' ' + (x.peak ?? 'no data')).join(', ')">
          <div v-for="(x, i) in current" :key="x.day" class="col" :title="dayLabel(x.day) + ': ' + (x.peak == null ? 'no data' : x.peak + ' people')">
            <span v-if="data.rangeDays <= 7" class="val">{{ x.peak ?? 'No data' }}</span>
            <span class="bar" :class="{ none: x.peak == null }" :style="{ height: x.peak == null ? '2px' : Math.max(3, x.peak / max * 120) + 'px' }"></span>
            <span class="lbl">{{ showLabel(i) ? dayLabel(x.day) : '' }}</span>
          </div>
        </div>
        <p class="note">Average daily peak {{ num(now.avgPeak) }} · highest {{ num(now.maxPeak) }} · {{ now.days }} of {{ data.rangeDays }} days recorded · {{ change }}</p>
      </template>
    </div>
  </section>
</template>

<style scoped>
.hist-head { flex-wrap: wrap; }
.bars { display: flex; align-items: flex-end; gap: 4px; height: 164px; margin-bottom: 10px; }
.col { flex: 1; min-width: 0; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; }
.val { font-size: 11px; color: var(--t2); margin-bottom: 3px; white-space: nowrap; }
.bar { width: 100%; max-width: 44px; background: var(--navy-2); border-radius: 2px 2px 0 0; }
.bar.none { background: var(--line-2); }
.lbl { font-size: 11px; color: var(--t3); height: 16px; margin-top: 6px; white-space: nowrap; }
</style>
