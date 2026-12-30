<script setup>
import { computed, ref } from 'vue'
import { useData } from '../stores/data'
import InsightsModal from './InsightsModal.vue'

const data = useData()
const d = computed(() => data.selected)
const showInsights = ref(false)
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
import { num, stamp } from '../lib/format'
import { reading as read } from '../lib/overview'
const KIND = { entrance: 'Entrance', hallway: 'Hallway', room: 'Room' }

// One line under the name: is the location being counted right now?
const status = computed(() => {
  const v = d.value
  if (!v) return null
  if (!v.live) return { cls: 'static', text: 'Sample figures, no camera here yet' }
  if (!v.updatedAt) return { cls: 'offline', text: 'Waiting for a camera to report' }
  if (v.camState === 'online') return { cls: 'online', text: 'Live, updated ' + stamp(v.updatedAt) + ' PH time' }
  const why = v.camState === 'maintenance' ? 'under maintenance' : 'offline'
  return { cls: v.camState, text: (v.cameraList.length > 1 ? 'Cameras ' : 'Camera ') + why + ', last report ' + stamp(v.updatedAt) }
})

// The big number and what it means
const reading = computed(() => {
  const v = d.value
  if (!v) return null
  if (!v.live) return { n: num(v.visitors), unit: 'visitors (sample)', sub: v.cap + '% of capacity (sample)', pct: null }
  const unit = v.cameraList.length ? 'people in view' : 'people inside'
  const r = read(v)
  if (r.state !== 'online') return { n: '—', unit: '', sub: 'No live count right now', off: true, pct: null }
  return { n: num(r.people), unit, sub: r.pct == null ? 'No capacity set for this destination' : r.pct + '% of capacity (' + v.capacity + ')', pct: r.pct }
})
const markLeft = computed(() => Math.min(100, Math.max(0, reading.value?.pct || 0)))

function camSub(c) {
  const k = KIND[c.kind] || c.kind
  if (c.state === 'maintenance') return k + ', under maintenance'
  if (c.state !== 'online') return k + ', offline'
  if (c.countMode === 'line') return `${k}, ${c.peopleIn} entered, ${c.peopleOut} exited`
  if (c.kind === 'hallway') return `${k}, ${c.peopleIn} passed`
  return `${k}, ${c.peopleIn} in, ${c.peopleOut} out`
}

// Daily peaks for the last 7 days as bars
const bars = computed(() => {
  const v = d.value
  if (!v) return []
  const vals = v.trend, labels = v.trendLabels || DAYS
  const mx = Math.max(...vals, 1)
  return vals.map((n, i) => ({ n, h: Math.max(n > 0 ? 3 : 0, Math.round((n / mx) * 64)), label: String(labels[i] || '').slice(0, 3), today: v.live && i === vals.length - 1 }))
})
</script>

<template>
  <div class="dp">
    <header class="head">
      <h2 class="name">{{ d ? d.name : 'No destination selected' }}</h2>
      <p v-if="d" class="region">{{ d.region }}</p>
      <p v-if="status" class="status"><span class="mark" :class="status.cls"></span>{{ status.text }}</p>
    </header>

    <div class="scroll">
      <p v-if="!d" class="empty">Choose a destination from the list or the map to see how busy it is.</p>

      <template v-else>
        <button v-if="d.live && d.cameraList.length" type="button" class="open-ins" @click="showInsights = true">
          <span>Camera insights</span>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>

        <section class="blk">
          <h3 class="h">Right now</h3>
          <p class="read">
            <span class="read-n" :class="{ off: reading.off }">{{ reading.n }}</span>
            <span class="read-u">{{ reading.unit }}</span>
          </p>
          <p class="read-sub">{{ reading.sub }}</p>

          <div class="ruler" role="img" :aria-label="(reading.pct == null ? 'No current load. Medium above ' : 'Load ' + reading.pct + ' percent. Medium above ') + data.settings.medium + ', high above ' + data.settings.high">
            <div class="zones">
              <i class="z low" :style="{ width: data.settings.medium + '%' }"></i>
              <i class="z med" :style="{ width: (data.settings.high - data.settings.medium) + '%' }"></i>
              <i class="z high" :style="{ width: (100 - data.settings.high) + '%' }"></i>
            </div>
            <span v-if="reading.pct != null" class="pointer" :style="{ left: markLeft + '%' }"></span>
          </div>
          <div class="ticks">
            <span style="left:0">0</span>
            <span :style="{ left: data.settings.medium + '%' }">{{ data.settings.medium }}%</span>
            <span :style="{ left: data.settings.high + '%' }">{{ data.settings.high }}%</span>
          </div>

          <p class="note" :class="{ warn: d.live && d.tone === 'warn' }">{{ d.live ? d.note : 'This destination has no camera. The figure above is stored sample data.' }}</p>
        </section>

        <section v-if="d.live && d.cameraList.length" class="blk">
          <div class="h-row">
            <h3 class="h">Cameras <span class="h-aside">{{ d.camOnline }} of {{ d.camTotal }} online</span></h3>
            <span class="col-cap">in view</span>
          </div>
          <ul class="cams">
            <li v-for="c in d.cameraList" :key="c.id" class="cam">
              <span class="mark" :class="c.state"></span>
              <span class="cam-main">
                <span class="cam-name">{{ c.name }}</span>
                <span class="cam-sub">{{ camSub(c) }}</span>
              </span>
              <span class="cam-n" :class="{ off: c.state !== 'online' }">{{ c.state === 'online' ? c.inside : '–' }}</span>
            </li>
            <li class="cam total">
              <span class="mark spacer"></span>
              <span class="cam-main"><span class="cam-name">All cameras</span><span class="cam-sub">{{ d.camState === 'online' ? d.peopleIn + ' in, ' + d.peopleOut + ' out this session' : 'Not counting' }}</span></span>
              <span class="cam-n" :class="{ off: d.camState !== 'online' }">{{ d.camState === 'online' ? d.visitors : '–' }}</span>
            </li>
          </ul>
        </section>
        <section v-else-if="d.live" class="blk">
          <h3 class="h">Camera</h3>
          <p class="plain">{{ d.camState === 'online' ? d.peopleIn + ' in, ' + d.peopleOut + ' out this session' : 'Not counting right now' }}</p>
        </section>
        <section v-else-if="d.camTotal" class="blk">
          <h3 class="h">Cameras</h3>
          <p class="plain">{{ d.camOnline }} of {{ d.camTotal }} online</p>
        </section>

        <section class="blk">
          <h3 class="h">{{ d.live ? 'Busiest moment each day' : 'Visitors each day' }}</h3>
          <div class="bars" role="img" aria-label="Last seven days">
            <div v-for="(b, i) in bars" :key="i" class="bar-col" :title="b.label + ': ' + (b.n ?? 'no record')">
              <span class="bar-val">{{ b.n ?? '–' }}</span>
              <span class="bar-fill" :class="{ today: b.today }" :style="{ height: b.h + 'px' }"></span>
              <span class="bar-lbl">{{ b.label }}</span>
            </div>
          </div>
          <p class="foot">{{ d.live ? 'Most people inside at one time, last 7 days. A dash means no record.' : 'Sample figures for demonstration, not measurements.' }}</p>
        </section>
      </template>
    </div>

    <InsightsModal v-if="showInsights" @close="showInsights = false" />
  </div>
</template>

<style scoped>
.dp {
  --ink: #0d1b3e; --t2: #4d5873; --t3: #66718a; --rule: #e3e6ee; --wash: #f5f6f9;
  --ok: #1f7a45; --warn: #a8650b; --bad: #b4281f; --off: #8791a8; --gold: #c9a84c;
  flex: 1; min-height: 0; display: flex; flex-direction: column; background: #fff; color: var(--ink);
  font-variant-numeric: tabular-nums;
}
.head { padding: 16px 44px 14px 20px; border-bottom: 1px solid var(--rule); flex-shrink: 0; }
.name { font-size: 18px; font-weight: 600; line-height: 1.25; letter-spacing: -.005em; }
.region { font-size: 12.5px; color: var(--t3); margin-top: 2px; }
.status { display: flex; align-items: center; gap: 7px; font-size: 12px; color: var(--t2); margin-top: 10px; }
.scroll { flex: 1; overflow-y: auto; padding: 0 20px 24px; }
.empty { font-size: 13px; line-height: 1.6; color: var(--t3); padding-top: 24px; }

/* status marker: a small square, hollow when nothing is being counted */
.mark { width: 9px; height: 9px; border-radius: 2px; flex: none; background: var(--off); }
.mark.online { background: var(--ok); }
.mark.maintenance { background: var(--warn); }
.mark.offline, .mark.static { background: transparent; box-shadow: inset 0 0 0 1.5px var(--off); }
.mark.spacer { visibility: hidden; }

.open-ins {
  display: flex; align-items: center; justify-content: space-between; width: 100%;
  margin-top: 16px; padding: 11px 14px; border: 0; border-radius: 4px; cursor: pointer;
  background: var(--ink); color: #fff; font: 600 13px 'Segoe UI', system-ui, sans-serif;
}
.open-ins svg { color: var(--gold); }
.open-ins:hover { background: #16295a; }
.open-ins:focus-visible, .cam:focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }

.blk { padding-top: 22px; }
.blk + .blk { margin-top: 22px; border-top: 1px solid var(--rule); }
.open-ins + .blk { margin-top: 0; }
.h { font-size: 12.5px; font-weight: 600; color: var(--t2); margin-bottom: 10px; }
.h-aside { font-weight: 400; color: var(--t3); margin-left: 6px; }
.h-row { display: flex; justify-content: space-between; align-items: baseline; }
.col-cap { font-size: 11.5px; color: var(--t3); margin-bottom: 10px; }

.read { display: flex; align-items: baseline; gap: 8px; }
.read-n { font-size: 40px; font-weight: 600; line-height: 1; letter-spacing: -.02em; }
.read-n.off { color: var(--off); }
.read-u { font-size: 13px; color: var(--t2); }
.read-sub { font-size: 12.5px; color: var(--t3); margin-top: 6px; }

/* the load ruler: the zones are your own medium / high thresholds */
.ruler { position: relative; margin-top: 16px; height: 10px; }
.zones { display: flex; height: 100%; border-radius: 2px; overflow: hidden; }
.z { display: block; height: 100%; }
.z.low { background: #cfe6d8; }
.z.med { background: #f0dcb6; }
.z.high { background: #efc4bf; }
.pointer { position: absolute; top: -4px; width: 3px; height: 18px; margin-left: -1.5px; background: var(--ink); border-radius: 1px; }
.ticks { position: relative; height: 16px; margin-top: 7px; font-size: 11px; color: var(--t3); }
.ticks span { position: absolute; transform: translateX(-50%); }
.ticks span:first-child { transform: none; }

.note { margin-top: 12px; font-size: 12.5px; line-height: 1.55; color: var(--t2); }
.note.warn { color: var(--bad); font-weight: 600; }

.cams { list-style: none; }
.cam { display: flex; align-items: center; gap: 10px; padding: 10px 0; border-top: 1px solid var(--rule); }
.cam:first-child { border-top: 0; padding-top: 2px; }
.cam-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.cam-name { font-size: 13.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cam-sub { font-size: 12px; color: var(--t3); margin-top: 1px; }
.cam-n { font-size: 20px; font-weight: 600; min-width: 28px; text-align: right; }
.cam-n.off { color: var(--off); font-weight: 400; }
.cam.total { border-top: 1px solid var(--ink); margin-top: 2px; }
.cam.total .cam-name { font-weight: 600; }
.plain { font-size: 13px; color: var(--t2); }

.bars { display: flex; gap: 7px; align-items: flex-end; height: 104px; }
.bar-col { flex: 1; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; min-width: 0; }
.bar-val { font-size: 11px; color: var(--t3); margin-bottom: 3px; }
.bar-fill { display: block; width: 100%; background: #c3cadb; border-radius: 1px 1px 0 0; }
.bar-fill.today { background: var(--ink); }
.bar-lbl { font-size: 11px; color: var(--t3); margin-top: 6px; }
.foot { font-size: 11.5px; color: var(--t3); margin-top: 8px; }
</style>
