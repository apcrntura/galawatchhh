<script setup>
import { computed } from 'vue'
import { useData } from '../stores/data'

const data = useData()
const d = computed(() => data.selected)
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const STATE = {
  online: { label: 'ONLINE', color: '#16a34a' },
  offline: { label: 'OFFLINE', color: '#dc2626' },
  maintenance: { label: 'UNDER MAINTENANCE', color: '#d97706' }
}
const stateInfo = computed(() => STATE[d.value?.camState] || null)
const clock = (t) => new Date(t).toLocaleTimeString('en-US', { timeZone: 'Asia/Manila' })

const subtitle = computed(() => {
  if (!d.value) return 'Click any location in the list'
  const v = d.value
  if (!v.live) return v.region + ' · Updated just now'
  if (!v.updatedAt) return v.region + ' · Waiting for camera'
  if (v.camState === 'online') return v.region + ' · Live, updated ' + clock(v.updatedAt) + ' (PH time)'
  const why = v.camState === 'maintenance' ? 'under maintenance' : 'offline'
  const who = v.cameraList.length > 1 ? 'Cameras ' : 'Camera '
  return v.region + ' · ' + who + why + ', last seen ' + clock(v.updatedAt) + ' (PH time)'
})

const chart = computed(() => {
  if (!d.value) return { pts: '', dots: [] }
  const vals = d.value.trend
  const labels = d.value.trendLabels || DAYS
  const mx = Math.max(...vals), mn = Math.min(...vals)
  const W = 232, H = 54, pad = 4
  const xy = vals.map((v, i) => ({
    x: pad + i * ((W - pad * 2) / 6),
    y: H - pad - ((v - mn) / (mx - mn || 1)) * (H - pad * 2),
    label: String(labels[i] || '').slice(0, 1)
  }))
  return { pts: xy.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '), dots: xy, H }
})
// Wording for one camera card. Hallway = people passing by, entrance with a line = entered / exited.
const KIND = { entrance: 'Entrance', hallway: 'Hallway', room: 'Room' }
const CSTATE = { online: ['ONLINE', '#16a34a'], offline: ['OFFLINE', '#dc2626'], maintenance: ['MAINTENANCE', '#d97706'] }
function labels(c) {
  if (c.countMode === 'line') return { a: 'Entered', b: 'Exited' }
  if (c.kind === 'hallway') return { a: 'Passed by', b: null }
  return { a: 'In', b: 'Out' }
}
const netInside = c => Math.max(0, c.peopleIn - c.peopleOut)
const toneClass = computed(() => ({ warn: 'alert-warn', info: 'alert-info', ok: 'alert-ok' }[d.value?.tone] || 'alert-ok'))
</script>

<template>
  <div class="right">
    <div class="rp-header">
      <div class="rp-name">{{ d ? d.name : 'Select a destination' }}</div>
      <div class="rp-sub">{{ subtitle }}</div>
    </div>
    <div class="rp-body">
      <div v-if="!d" class="rp-empty">
        <div class="rp-empty-text">Select a destination to view its congestion status, visitor trend, and alerts.</div>
      </div>
      <template v-else>
        <div class="big-stat">
          <div class="big-stat-v" :style="{ color: d.color }">{{ d.cap }}%</div>
          <div class="big-stat-l">Current capacity load</div>
          <div class="big-stat-sub">
            {{ Math.round(d.live ? d.visitors : d.visitors * data.periodMult).toLocaleString() }} {{ d.live ? 'people inside' : 'visitors' }}
          </div>
          <div v-if="d.live && d.cameraList.length" class="big-stat-l">
            Cameras: <b :style="{ color: stateInfo.color }">{{ d.camOnline }} of {{ d.camTotal }} online</b>
          </div>
          <div v-else-if="d.live && stateInfo" class="big-stat-l">Camera: <b :style="{ color: stateInfo.color }">{{ stateInfo.label }}</b></div>
          <div v-else class="big-stat-l">Cameras: {{ d.camOnline }} of {{ d.camTotal }} online</div>
        </div>

        <div class="sub-head">Visitor trend</div>
        <svg class="trend-svg" viewBox="0 0 240 68" height="68" xmlns="http://www.w3.org/2000/svg">
          <polyline :points="chart.pts" fill="none" :stroke="d.color" stroke-width="2" stroke-linejoin="round" opacity=".25" />
          <polyline :points="chart.pts" fill="none" :stroke="d.color" stroke-width="1.8" stroke-linejoin="round" stroke-dasharray="4,2" />
          <g v-for="(p, i) in chart.dots" :key="i">
            <circle :cx="p.x.toFixed(1)" :cy="p.y.toFixed(1)" r="3" :fill="d.color" stroke="#fff" stroke-width="1.5" />
            <text :x="p.x.toFixed(1)" :y="chart.H + 2" text-anchor="middle" font-size="8" fill="#94a3b8">{{ p.label }}</text>
          </g>
        </svg>
        <div v-if="d.live" class="rp-note">Daily peak people inside, last 7 days</div>

        <div class="alert-box" :class="toneClass">
          <strong>{{ d.tone === 'warn' ? 'Warning:' : 'Status:' }}</strong> {{ d.note }}
        </div>

        <template v-if="d.live">
          <div class="sub-head" style="margin-top:20px">{{ d.cameraList.length ? 'Total of all cameras (this session)' : 'Live camera count (this session)' }}</div>
          <div class="live-grid">
            <div class="live-cell"><div class="live-num">{{ d.visitors.toLocaleString() }}</div><div class="live-lbl">Inside now</div></div>
            <div class="live-cell"><div class="live-num" style="color:#16a34a">{{ (d.peopleIn ?? 0).toLocaleString() }}</div><div class="live-lbl">In</div></div>
            <div class="live-cell"><div class="live-num" style="color:#d97706">{{ (d.peopleOut ?? 0).toLocaleString() }}</div><div class="live-lbl">Out</div></div>
          </div>

          <template v-if="d.cameraList.length">
            <div class="sub-head" style="margin-top:20px">By camera</div>
            <div v-for="c in d.cameraList" :key="c.id" class="cam-card">
              <div class="cam-top">
                <span class="cam-dot" :style="{ background: CSTATE[c.state][1] }"></span>
                <span class="cam-name">{{ c.name }}</span>
                <span class="cam-kind">{{ KIND[c.kind] || c.kind }}</span>
                <span class="cam-state" :style="{ color: CSTATE[c.state][1] }">{{ CSTATE[c.state][0] }}</span>
              </div>
              <div class="cam-nums">
                <div><b class="cam-big">{{ c.inside }}</b><span>in view</span></div>
                <div><b style="color:#16a34a">{{ c.peopleIn }}</b><span>{{ labels(c).a }}</span></div>
                <div v-if="labels(c).b"><b style="color:#d97706">{{ c.peopleOut }}</b><span>{{ labels(c).b }}</span></div>
                <div v-if="c.countMode === 'line'"><b>{{ netInside(c) }}</b><span>est. inside</span></div>
              </div>
              <div v-if="c.capacity" class="cam-bar"><div :style="{ width: c.cap + '%', background: c.color }"></div></div>
            </div>
            <div class="rp-note">The location total adds up every online camera. A camera that is offline shows 0.</div>
          </template>
        </template>
      </template>
    </div>
  </div>
</template>

<style scoped>
.cam-card { border: 1px solid #e2e8f0; border-radius: 10px; padding: 8px 10px; margin-top: 8px; background: #fff; }
.cam-top { display: flex; align-items: center; gap: 6px; font-size: 12px; }
.cam-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
.cam-name { font-weight: 600; color: #1e293b; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cam-kind { font-size: 10px; color: #64748b; background: #f1f5f9; border-radius: 999px; padding: 1px 7px; }
.cam-state { font-size: 10px; font-weight: 700; }
.cam-nums { display: flex; gap: 14px; margin-top: 6px; }
.cam-nums > div { display: flex; flex-direction: column; font-size: 10px; color: #64748b; }
.cam-nums b { font-size: 17px; line-height: 1.2; color: #1e293b; }
.cam-bar { height: 4px; background: #e2e8f0; border-radius: 2px; margin-top: 6px; overflow: hidden; }
.cam-bar > div { height: 100%; border-radius: 2px; }
</style>
