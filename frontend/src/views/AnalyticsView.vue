<script setup>
import { computed } from 'vue'
import { useData } from '../stores/data'
import { series, periodStats, addDays } from '../lib/overview'
import { num } from '../lib/format'
import HistoryPanel from '../components/HistoryPanel.vue'

const data = useData()
const rows = computed(() => data.items.filter(d => d.live).map(d => {
  const h = data.history
  const get = end => periodStats(series(h.rows, d.id, end, h.days))
  if (!h.days) return { d, now: periodStats([]), before: periodStats([]) }
  return { d, now: get(h.end), before: get(addDays(h.end, -h.days)) }
}))
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div><h1>Analytics &amp; Reports</h1><p>Built from stored camera records.</p></div>
      <button class="btn gold" type="button" @click="$emit('export')">Export report</button>
    </div>

    <HistoryPanel />

    <section class="panel">
      <div class="panel-head"><h2>Destination and period comparison</h2></div>
      <table class="table stack">
        <thead><tr><th>Destination</th><th class="r">Days recorded</th><th class="r">Average daily peak</th><th class="r">Highest peak</th><th class="r">Previous period average</th></tr></thead>
        <tbody>
          <tr v-for="x in rows" :key="x.d.id">
            <td><b>{{ x.d.name }}</b><span class="sub">{{ x.d.region }}</span></td>
            <td class="r" data-l="Days recorded">{{ !data.history.days ? '…' : x.now.days + ' of ' + data.history.days }}</td>
            <td class="r" data-l="Average daily peak">{{ num(x.now.avgPeak) }}</td>
            <td class="r" data-l="Highest peak">{{ num(x.now.maxPeak) }}</td>
            <td class="r" data-l="Previous period average">{{ num(x.before.avgPeak) }}</td>
          </tr>
        </tbody>
      </table>
      <p v-if="!rows.length" class="empty">No destination has a live camera yet.</p>
    </section>
  </div>
</template>
