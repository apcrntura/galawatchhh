<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useData } from '../stores/data'
import { useAuth } from '../stores/auth'
import { cameraInsights, overviewInsights, STRIP_FROM, STRIP_TO, SLOT, clock } from '../lib/insights'

const emit = defineEmits(['close'])
const data = useData()
const auth = useAuth()

const d = computed(() => data.selected)
const cams = computed(() => d.value?.cameraList || [])
const pick = ref('all')                       // 'all' or a camera id
const closeBtn = ref(null)
let timer = null

const store = computed(() => data.insightData)
const ready = computed(() => !!d.value && store.value.destId === d.value.id)
const results = computed(() => {
  const out = {}
  if (!ready.value) return out
  for (const c of cams.value) {
    out[c.id] = cameraInsights({ now: data.now, cam: c, buckets: store.value.buckets, events: store.value.events, reviews: store.value.reviews })
  }
  return out
})
const overview = computed(() => (ready.value ? overviewInsights({ cams: cams.value, results: results.value }) : []))
const cam = computed(() => cams.value.find(c => c.id === pick.value) || null)
const res = computed(() => (cam.value ? results.value[cam.value.id] : null))

async function refresh() { if (d.value) await data.loadInsights(d.value.id) }
onMounted(() => {
  refresh()
  timer = setInterval(refresh, 30000)
  window.addEventListener('keydown', onKey)
  nextTick(() => closeBtn.value?.focus())
})
onBeforeUnmount(() => { clearInterval(timer); window.removeEventListener('keydown', onKey) })
watch(() => data.selectedId, () => { pick.value = 'all'; refresh() })
function onKey(e) { if (e.key === 'Escape' && !editing.value) emit('close') }

const updatedAt = computed(() => (store.value.loadedAt ? new Date(store.value.loadedAt).toLocaleTimeString('en-US', { timeZone: 'Asia/Manila' }) : ''))
const KIND = { entrance: 'Entrance', hallway: 'Hallway', room: 'Room' }
const STATE = { online: 'Online', offline: 'Offline', maintenance: 'Maintenance' }

function navLine(c) {
  if (c.state !== 'online') return STATE[c.state]
  return c.inside + (c.inside === 1 ? ' person in view' : ' people in view')
}
function peakText(r) { return r?.today.peak ? clock(r.today.peak.start) : '–' }

// ---------------------------------------------------------------- the day chart
const W = 720, H = 210, L = 34, R = 10, T = 22, B = 28
const plotW = W - L - R, plotH = H - T - B
const xOf = (m) => L + ((m - STRIP_FROM) / (STRIP_TO - STRIP_FROM)) * plotW
const chart = computed(() => {
  const r = res.value
  if (!r) return null
  const vals = r.strip.flatMap(s => [s.passes || 0, s.usual || 0])
  const m = Math.max(4, ...vals)
  const step = m <= 8 ? 2 : m <= 20 ? 5 : m <= 50 ? 10 : 20
  const top = Math.ceil(m / step) * step
  const y = (v) => T + (1 - v / top) * plotH
  const bw = plotW / r.strip.length
  const bars = r.strip.filter(s => s.passes != null && s.passes > 0).map(s => ({
    x: xOf(s.start) + 1, y: y(s.passes), w: Math.max(1, bw - 2), h: T + plotH - y(s.passes), k: s.start
  }))
  let path = ''
  let pen = false
  for (const s of r.strip) {
    if (s.usual == null) { pen = false; continue }
    const x0 = xOf(s.start), x1 = xOf(s.start + SLOT)
    path += `${pen ? 'L' : 'M'}${x0.toFixed(1)} ${y(s.usual).toFixed(1)}L${x1.toFixed(1)} ${y(s.usual).toFixed(1)}`
    pen = true
  }
  const bands = r.events.filter(e => e.end > STRIP_FROM && e.start < STRIP_TO).map(e => {
    const x0 = xOf(Math.max(e.start, STRIP_FROM)), x1 = xOf(Math.min(e.end, STRIP_TO))
    const room = Math.floor((x1 - x0 - 8) / 6.2)
    return { id: e.id, x: x0, w: x1 - x0, label: room < 4 ? '' : e.title.length > room ? e.title.slice(0, room - 1) + '…' : e.title, quiet: e.expect === 'quieter' }
  })
  const grid = [0, top / 2, top].map(v => ({ v: Math.round(v * 10) / 10, y: y(v) }))
  const hours = []
  for (let h = STRIP_FROM / 60; h <= STRIP_TO / 60; h += 2) hours.push({ x: xOf(h * 60), label: clock(h * 60).replace(':00 ', ' ') })
  const now = r.nowMin >= STRIP_FROM && r.nowMin <= STRIP_TO ? xOf(r.nowMin) : null
  const any = r.strip.some(s => (s.passes || 0) > 0)
  return { bars, path, bands, grid, hours, now, any, hasUsual: r.strip.some(s => s.usual != null), bottom: T + plotH }
})

// ---------------------------------------------------------------- admin answers
const isAdmin = computed(() => auth.isAdmin)
const editing = ref(null)          // id of the item whose reason is being written
const draft = ref('')
const saving = ref(false)
const draftOk = computed(() => draft.value.trim().length >= 2 && draft.value.trim().length <= 160)

function base(it) { return { destId: d.value.id, feed_id: cam.value.id, day: it.reason.day, slot_start: it.reason.slot_start, slot_end: it.reason.slot_end, event_id: it.reason.event_id } }
async function run(fn) { saving.value = true; try { return await fn() } finally { saving.value = false } }
const confirm = (it) => run(() => data.saveReview({ ...base(it), reason: it.reason.label, status: 'confirmed' }))
const reject = (it) => run(() => data.saveReview({ ...base(it), reason: it.reason.label || 'Not the reason', status: 'rejected' }))
const undo = (it) => run(() => data.clearReview(base(it)))
function write(it) { editing.value = it.id; draft.value = it.reason.status === 'confirmed' ? it.reason.label : '' }
async function saveDraft(it) {
  if (!draftOk.value) return
  const ok = await run(() => data.saveReview({ ...base(it), reason: draft.value.trim(), status: 'confirmed' }))
  if (ok) editing.value = null
}
const REASON_TEXT = {
  suggested: 'Suggested from the schedule. An admin has not confirmed it yet.',
  unexplained: 'No reason is recorded for this yet.',
  confirmed: 'Confirmed by an admin.',
  rejected: 'An admin marked this as not the reason.'
}
</script>

<template>
  <Teleport to="body">
    <div class="ins-back" @click.self="emit('close')">
      <div class="ins-sheet" role="dialog" aria-modal="true" aria-labelledby="ins-title">
        <header class="ins-head">
          <div>
            <h2 id="ins-title" class="ins-title">Camera insights</h2>
            <p class="ins-sub">{{ d?.name }}<span v-if="updatedAt"> &middot; refreshed {{ updatedAt }}</span></p>
          </div>
          <button ref="closeBtn" type="button" class="ins-x" aria-label="Close insights" @click="emit('close')">
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
          </button>
        </header>

        <div class="ins-body">
          <nav class="ins-nav" aria-label="Cameras">
            <button type="button" class="ins-tab" :class="{ on: pick === 'all' }" @click="pick = 'all'">
              <span class="ins-tab-name"><span class="mk gap"></span>All cameras</span>
              <span class="ins-tab-sub">{{ d?.camOnline }} of {{ d?.camTotal }} online</span>
            </button>
            <button v-for="c in cams" :key="c.id" type="button" class="ins-tab" :class="{ on: pick === c.id }" @click="pick = c.id">
              <span class="ins-tab-name"><span class="mk" :class="c.state"></span>{{ c.name }}</span>
              <span class="ins-tab-sub">{{ navLine(c) }}</span>
            </button>
          </nav>

          <div class="ins-main">
            <p v-if="store.error" class="ins-error">{{ store.error }}</p>
            <p v-else-if="!ready" class="ins-wait">Loading what the cameras have recorded&hellip;</p>

            <!-- all cameras -->
            <template v-else-if="pick === 'all'">
              <h3 class="ins-h">{{ d.name }}</h3>
              <ul class="ins-list">
                <li v-for="it in overview" :key="it.id" class="ins-item">
                  <span class="tone" :class="it.tone"></span>
                  <div><p class="ins-it-t">{{ it.title }}</p><p v-if="it.text" class="ins-it-x">{{ it.text }}</p></div>
                </li>
              </ul>
              <table class="ins-table">
                <thead><tr><th>Camera</th><th>Status</th><th class="num">In view</th><th class="num">Counted today</th><th>Busiest 15 minutes</th></tr></thead>
                <tbody>
                  <tr v-for="c in cams" :key="c.id" class="clickable" tabindex="0" @click="pick = c.id" @keydown.enter="pick = c.id">
                    <td>{{ c.name }}<span class="muted"> {{ KIND[c.kind] || c.kind }}</span></td>
                    <td><span class="mk" :class="c.state"></span>{{ STATE[c.state] }}</td>
                    <td class="num">{{ c.state === 'online' ? c.inside : '–' }}</td>
                    <td class="num">{{ results[c.id]?.today.total ?? 0 }}</td>
                    <td>{{ peakText(results[c.id]) }}</td>
                  </tr>
                </tbody>
              </table>
            </template>

            <!-- one camera -->
            <template v-else-if="cam && res && chart">
              <div class="ins-camhead">
                <h3 class="ins-h">{{ cam.name }}</h3>
                <p class="ins-meta"><span class="mk" :class="cam.state"></span>{{ STATE[cam.state] }}<span class="muted"> &middot; {{ KIND[cam.kind] || cam.kind }}</span></p>
              </div>

              <figure class="ins-fig">
                <figcaption class="ins-cap">People passing this camera, every 15 minutes today</figcaption>
                <svg class="ins-svg" :viewBox="'0 0 ' + W + ' ' + H" role="img" aria-label="People passing each 15 minutes today compared with a usual day, with scheduled events shaded">
                  <g v-for="g in chart.grid" :key="g.v">
                    <line :x1="L" :x2="W - R" :y1="g.y" :y2="g.y" class="grid" />
                    <text :x="L - 6" :y="g.y + 3.5" text-anchor="end" class="axis">{{ g.v }}</text>
                  </g>
                  <g v-for="b in chart.bands" :key="b.id">
                    <rect :x="b.x" :y="T" :width="b.w" :height="chart.bottom - T" class="band" :class="{ quiet: b.quiet }" />
                    <text v-if="b.label" :x="b.x + 5" :y="T + 11" class="band-t">{{ b.label }}</text>
                  </g>
                  <rect v-for="b in chart.bars" :key="b.k" :x="b.x" :y="b.y" :width="b.w" :height="b.h" class="bar" />
                  <path v-if="chart.path" :d="chart.path" class="usual" />
                  <g v-for="h in chart.hours" :key="h.x">
                    <line :x1="h.x" :x2="h.x" :y1="chart.bottom" :y2="chart.bottom + 4" class="grid" />
                    <text :x="h.x" :y="H - 8" text-anchor="middle" class="axis">{{ h.label }}</text>
                  </g>
                  <g v-if="chart.now !== null">
                    <line :x1="chart.now" :x2="chart.now" :y1="T - 6" :y2="chart.bottom" class="nowline" />
                    <text :x="chart.now" :y="T - 9" text-anchor="middle" class="now-t">now</text>
                  </g>
                  <text v-if="!chart.any" :x="L + plotW / 2" :y="T + plotH / 2" text-anchor="middle" class="empty-t">No counts recorded yet today</text>
                </svg>
                <p class="ins-key">
                  <span class="key-i"><span class="k bar"></span>Today</span>
                  <span v-if="chart.hasUsual" class="key-i"><span class="k usual"></span>Usual for this time</span>
                  <span v-if="chart.bands.length" class="key-i"><span class="k band"></span>Scheduled</span>
                </p>
              </figure>

              <ul class="ins-list">
                <li v-for="it in res.items" :key="it.id" class="ins-item">
                  <span class="tone" :class="it.tone"></span>
                  <div class="ins-it-body">
                    <p class="ins-it-t">{{ it.title }}</p>
                    <p v-if="it.text" class="ins-it-x">{{ it.text }}</p>

                    <template v-if="it.reason">
                      <p class="ins-rs" :class="it.reason.status">{{ REASON_TEXT[it.reason.status] }}</p>
                      <div v-if="isAdmin && editing !== it.id" class="ins-acts">
                        <template v-if="it.reason.status === 'suggested'">
                          <button type="button" class="ins-btn primary" :disabled="saving" @click="confirm(it)">Confirm this reason</button>
                          <button type="button" class="ins-btn" :disabled="saving" @click="reject(it)">Not the reason</button>
                          <button type="button" class="ins-btn" :disabled="saving" @click="write(it)">Write another</button>
                        </template>
                        <template v-else-if="it.reason.status === 'unexplained'">
                          <button type="button" class="ins-btn primary" :disabled="saving" @click="write(it)">Add the reason</button>
                        </template>
                        <template v-else>
                          <button type="button" class="ins-btn" :disabled="saving" @click="write(it)">{{ it.reason.status === 'confirmed' ? 'Change' : 'Add the reason' }}</button>
                          <button type="button" class="ins-btn" :disabled="saving" @click="undo(it)">Undo</button>
                        </template>
                      </div>
                      <form v-if="isAdmin && editing === it.id" class="ins-form" @submit.prevent="saveDraft(it)">
                        <label class="ins-lbl" :for="'why-' + it.id">What is the reason?</label>
                        <input :id="'why-' + it.id" v-model="draft" class="ins-input" type="text" maxlength="160" placeholder="For example: class suspension announced at 11 AM" autocomplete="off">
                        <div class="ins-acts">
                          <button type="submit" class="ins-btn primary" :disabled="!draftOk || saving">Save reason</button>
                          <button type="button" class="ins-btn" @click="editing = null">Cancel</button>
                        </div>
                      </form>
                    </template>
                  </div>
                </li>
              </ul>
            </template>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.ins-back {
  --ink: #0d1b3e; --t2: #4d5873; --t3: #7a859c; --rule: #e3e6ee; --wash: #f5f6f9;
  --ok: #1f7a45; --warn: #a8650b; --bad: #b4281f; --off: #8791a8; --gold: #c9a84c;
  position: fixed; inset: 0; z-index: 2000; display: flex; align-items: center; justify-content: center;
  padding: 24px; background: rgba(13, 27, 62, .5);
  font-family: 'Segoe UI', system-ui, sans-serif; color: var(--ink); font-variant-numeric: tabular-nums;
}
.ins-sheet { width: min(1000px, 100%); height: min(700px, 100%); background: #fff; border-radius: 4px; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 24px 60px rgba(13, 27, 62, .35); }
.ins-head { display: flex; justify-content: space-between; align-items: flex-start; padding: 18px 22px 14px; border-bottom: 1px solid var(--rule); flex-shrink: 0; }
.ins-title { font-size: 18px; font-weight: 600; }
.ins-sub { font-size: 12.5px; color: var(--t3); margin-top: 2px; }
.ins-x { width: 32px; height: 32px; border: 1px solid var(--rule); background: #fff; border-radius: 4px; color: var(--t2); cursor: pointer; display: flex; align-items: center; justify-content: center; }
.ins-x:hover { background: var(--wash); color: var(--ink); }
.ins-x:focus-visible, .ins-tab:focus-visible, .ins-btn:focus-visible, .ins-input:focus-visible, .clickable:focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }

.ins-body { flex: 1; min-height: 0; display: grid; grid-template-columns: 236px 1fr; }
.ins-nav { border-right: 1px solid var(--rule); overflow-y: auto; padding: 8px 0; background: #fbfbfd; }
.ins-tab { display: flex; flex-direction: column; gap: 2px; width: 100%; text-align: left; padding: 10px 18px; border: 0; background: transparent; cursor: pointer; font: inherit; color: var(--ink); }
.ins-tab:hover { background: var(--wash); }
.ins-tab.on { background: #fff; box-shadow: inset 0 1px 0 var(--rule), inset 0 -1px 0 var(--rule); }
.ins-tab-name { font-size: 13.5px; font-weight: 600; display: flex; align-items: center; gap: 8px; }
.ins-tab-sub { font-size: 12px; color: var(--t3); }
.ins-tab .mk { flex: none; }
.ins-tab-sub { padding-left: 17px; }
.mk.gap { visibility: hidden; }

.ins-main { overflow: auto; padding: 20px 26px 28px; min-width: 0; }
.ins-error { font-size: 13px; color: var(--bad); line-height: 1.6; max-width: 56ch; }
.ins-wait { font-size: 13px; color: var(--t3); }
.ins-h { font-size: 17px; font-weight: 600; }
.ins-camhead { display: flex; align-items: baseline; gap: 14px; flex-wrap: wrap; }
.ins-meta { font-size: 12.5px; color: var(--t2); display: flex; align-items: center; gap: 7px; }
.muted { color: var(--t3); }
td .muted { display: block; font-size: 12px; }

.mk { width: 9px; height: 9px; border-radius: 2px; display: inline-block; flex: none; background: var(--off); margin-right: 7px; vertical-align: baseline; }
.ins-tab .mk { margin-right: 0; }
.mk.online { background: var(--ok); }
.mk.maintenance { background: var(--warn); }
.mk.offline { background: transparent; box-shadow: inset 0 0 0 1.5px var(--off); }

.ins-fig { margin: 16px 0 6px; }
.ins-cap { font-size: 12.5px; color: var(--t2); margin-bottom: 6px; }
.ins-svg { width: 100%; height: auto; display: block; min-width: 520px; }
.grid { stroke: var(--rule); stroke-width: 1; }
.axis { font-size: 10.5px; fill: var(--t3); }
.band { fill: rgba(201, 168, 76, .2); }
.band.quiet { fill: rgba(135, 145, 168, .16); }
.band-t { font-size: 10.5px; fill: #7a5c10; font-weight: 600; }
.bar { fill: #26407a; }
.usual { fill: none; stroke: var(--ink); stroke-width: 1.5; stroke-dasharray: 3 2; }
.nowline { stroke: var(--bad); stroke-width: 1.2; }
.now-t { font-size: 10.5px; fill: var(--bad); font-weight: 600; }
.empty-t { font-size: 12.5px; fill: var(--t3); }
.ins-key { display: flex; gap: 8px 18px; align-items: center; flex-wrap: wrap; font-size: 12px; color: var(--t2); margin-top: 6px; }
.ins-key .key-i { display: inline-flex; align-items: center; gap: 6px; }
.ins-key .k { width: 14px; height: 9px; display: inline-block; }
.ins-key .k.bar { background: #26407a; }
.ins-key .k.usual { height: 0; border-top: 1.5px dashed var(--ink); }
.ins-key .k.band { background: rgba(201, 168, 76, .35); }

.ins-list { list-style: none; margin-top: 12px; }
.ins-item { display: grid; grid-template-columns: 10px 1fr; gap: 12px; padding: 14px 0; border-top: 1px solid var(--rule); }
.ins-item:first-child { border-top: 0; }
.tone { width: 9px; height: 9px; border-radius: 2px; margin-top: 5px; background: var(--ink); }
.tone.watch { background: var(--warn); }
.tone.good { background: var(--ok); }
.tone.muted { background: var(--off); }
.ins-it-t { font-size: 14.5px; font-weight: 600; line-height: 1.4; }
.ins-it-x { font-size: 13.5px; color: var(--t2); line-height: 1.6; margin-top: 3px; max-width: 70ch; }
.ins-rs { font-size: 12.5px; color: var(--t3); margin-top: 8px; }
.ins-rs.confirmed { color: var(--ok); }
.ins-rs.suggested, .ins-rs.unexplained { color: var(--warn); }
.ins-acts { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 10px; }
.ins-btn { font: 600 12.5px 'Segoe UI', system-ui, sans-serif; padding: 7px 12px; border: 1px solid #c4cad8; background: #fff; color: var(--ink); border-radius: 4px; cursor: pointer; }
.ins-btn:hover:not(:disabled) { background: var(--wash); }
.ins-btn.primary { background: var(--ink); border-color: var(--ink); color: #fff; }
.ins-btn.primary:hover:not(:disabled) { background: #16295a; }
.ins-btn:disabled { opacity: .55; cursor: default; }
.ins-form { margin-top: 10px; max-width: 460px; }
.ins-lbl { display: block; font-size: 12px; color: var(--t2); margin-bottom: 4px; }
.ins-input { width: 100%; padding: 8px 10px; font: inherit; font-size: 13.5px; border: 1px solid #c4cad8; border-radius: 4px; color: var(--ink); }

.ins-table { width: 100%; border-collapse: collapse; margin-top: 18px; font-size: 13px; }
.ins-table th { text-align: left; font-weight: 600; font-size: 12px; color: var(--t3); padding: 8px 10px; border-bottom: 1px solid var(--ink); }
.ins-table td { padding: 11px 10px; border-bottom: 1px solid var(--rule); }
.ins-table .num { text-align: right; }
.ins-table .clickable { cursor: pointer; }
.ins-table .clickable:hover { background: var(--wash); }

@media (max-width: 760px) {
  .ins-back { padding: 0; }
  .ins-sheet { height: 100%; border-radius: 0; }
  .ins-body { grid-template-columns: 1fr; grid-template-rows: auto 1fr; }
  .ins-nav { display: flex; overflow-x: auto; border-right: 0; border-bottom: 1px solid var(--rule); padding: 0; }
  .ins-tab { width: auto; flex: none; }
  .ins-main { padding: 16px; }
}
@media (prefers-reduced-motion: no-preference) {
  .ins-sheet { animation: ins-in .16s ease-out; }
  @keyframes ins-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
}
</style>
