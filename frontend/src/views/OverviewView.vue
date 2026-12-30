<script setup>
import { ref, computed, defineAsyncComponent, onMounted, onBeforeUnmount } from 'vue'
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
const recent = computed(() => data.alerts.slice(0, 5))
const open = computed(() => data.alerts.filter(a => a.status === 'Unacknowledged').length)
const sel = computed(() => data.selected)
const name = id => data.destinations.find(d => d.id === id)?.name || id

// Wide screens keep the map beside the columns. Smaller ones get a preview at the end.
const query = window.matchMedia('(min-width: 1101px)')
const wide = ref(query.matches)
const onWidth = e => { wide.value = e.matches }
onMounted(() => query.addEventListener('change', onWidth))
onBeforeUnmount(() => query.removeEventListener('change', onWidth))

const map = ref(null)
const toFullMap = () => router.push({ path: '/map', query: { focus: '1' } })
function show(id) {
  const same = data.selectedId === id
  data.selectedId = id
  if (!wide.value) toFullMap()
  else if (same) map.value?.focusSelected()   // a new selection moves the map by itself
}
function act(issue) {
  if (issue.destId) data.selectedId = issue.destId
  if (issue.to === '/map') show(issue.destId)
  else router.push(issue.to)
}
</script>

<template>
  <div class="ov">
    <header class="status">
      <h1>Overview</h1>
      <div class="kpis" aria-label="Current situation">
        <router-link to="/cameras" class="kpi">
          <b>{{ num(s.people) }}</b><span>People in view<small>{{ s.people == null ? 'No camera reporting' : s.reporting + ' of ' + s.monitored + ' destinations reporting' }}</small></span>
        </router-link>
        <router-link to="/map" class="kpi">
          <b :class="{ alarm: s.high > 0 }">{{ num(s.high) }}</b><span>High congestion<small>{{ s.high == null ? 'No live data' : 'Destinations now' }}</small></span>
        </router-link>
        <router-link to="/cameras" class="kpi">
          <b>{{ s.camsOnline }}<i>/{{ s.camsTotal }}</i></b><span>Cameras online<small>{{ s.camsTotal - s.camsOnline }} not reporting</small></span>
        </router-link>
        <router-link to="/alerts" class="kpi">
          <b :class="{ alarm: open > 0 && !data.alertsError }">{{ data.alertsError ? '—' : open }}</b><span>Open alerts<small>{{ data.alertsError ? 'Unavailable' : 'Unacknowledged' }}</small></span>
        </router-link>
      </div>
    </header>

    <div class="work">
      <div class="scroller" tabindex="0" role="region" aria-label="Monitoring details">
        <div class="col">
          <section>
            <h2>Needs attention</h2>
            <ul v-if="issues.length" class="rows">
              <li v-for="i in issues" :key="i.id">
                <button type="button" class="row issue" :class="i.tone" @click="act(i)">
                  <span><b>{{ i.title }}</b><small>{{ i.text }}</small></span>
                </button>
              </li>
            </ul>
            <p v-else class="quiet">{{ s.reporting ? 'No problems in the live data right now.' : 'No camera is sending data.' }}</p>
          </section>

          <section>
            <h2>Destinations by congestion</h2>
            <ul class="rows">
              <li v-for="d in rows" :key="d.id">
                <button type="button" class="row dest" :class="{ on: wide && d.id === data.selectedId }" @click="show(d.id)">
                  <span><b>{{ d.name }}</b><small>{{ d.region }}<template v-if="d.live">, {{ d.camOnline }} of {{ d.camTotal }} cameras</template></small></span>
                  <span class="end"><b v-if="reading(d).pct != null">{{ reading(d).pct }}%</b><LevelTag :d="d" /></span>
                </button>
              </li>
            </ul>
            <p v-if="!rows.length" class="quiet">No destinations have been added yet.</p>
            <p v-if="s.sample" class="foot">Sample destinations have no camera and are not counted in the figures above.</p>
          </section>
        </div>

        <div class="col">
          <HistoryPanel />
          <section>
            <h2>Recent alerts <router-link to="/alerts">All alerts</router-link></h2>
            <p v-if="data.alertsError" class="quiet" role="alert">{{ data.alertsError }}</p>
            <ul v-else-if="recent.length" class="rows">
              <li v-for="a in recent" :key="a.id" class="row">
                <span><b>{{ name(a.destination_id) }}: {{ a.people_inside }} people</b><small>{{ stamp(a.triggered_at) }}, {{ a.status.toLowerCase() }}</small></span>
              </li>
            </ul>
            <p v-else class="quiet">No alerts have been raised.</p>
          </section>
          <section v-if="!wide">
            <h2>Locations <router-link to="/map">Full map</router-link></h2>
            <MapPanel preview />
          </section>
        </div>
      </div>

      <aside v-if="wide" class="mapcol" aria-label="Destination map">
        <div class="mapfill"><MapPanel ref="map" /></div>
        <div v-if="sel" class="picked">
          <div class="picked-head"><span><b>{{ sel.name }}</b><small>{{ sel.region }}</small></span><LevelTag :d="sel" /></div>
          <dl v-if="sel.live">
            <div><dt>In view</dt><dd>{{ num(reading(sel).people) }}</dd></div>
            <div><dt>Load</dt><dd>{{ reading(sel).pct == null ? '—' : reading(sel).pct + '%' }}</dd></div>
            <div><dt>Cameras</dt><dd>{{ sel.camOnline }}/{{ sel.camTotal }}</dd></div>
          </dl>
          <p v-else class="quiet">No camera here yet, so there is no live reading.</p>
          <button type="button" class="btn small" @click="toFullMap">Open full details</button>
        </div>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.ov { height: 100%; display: flex; flex-direction: column; background: var(--surface); }

.status { display: flex; align-items: stretch; border-bottom: 2px solid var(--navy); flex-shrink: 0; background: var(--surface); }
.status h1 { align-self: center; padding: 0 24px; font-size: 18px; }
.kpis { flex: 1; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); }
.kpi { display: flex; align-items: center; gap: 10px; padding: 12px 16px; border-left: 1px solid var(--line); color: inherit; text-decoration: none; }
.kpi:hover { background: var(--bg); }
.kpi b { font-size: 30px; line-height: 1; font-weight: 600; font-variant-numeric: tabular-nums; }
.kpi b i { font-style: normal; font-size: 17px; font-weight: 400; color: var(--t3); }
.kpi b.alarm { color: var(--high); }
.kpi span { font-size: 13px; font-weight: 600; line-height: 1.3; min-width: 0; }
.kpi small { display: block; font-weight: 400; font-size: 12px; color: var(--t3); }

.work { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) clamp(340px, 34%, 560px); }
.scroller { overflow-y: auto; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-content: start; }
.col { min-width: 0; min-height: 100%; }
.col + .col { border-left: 1px solid var(--line); }

section, .col :deep(.panel) { border: 0; border-radius: 0; border-bottom: 1px solid var(--line); padding-bottom: 8px; }
h2, .col :deep(.panel-head) { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; padding: 18px 20px 10px; border: 0; }
h2 { font-size: 14px; }
h2 a { font-size: 12.5px; font-weight: 600; }
.col :deep(.panel-head h2) { padding: 0; display: block; }
.col :deep(.panel-head) { display: flex; flex-direction: column; align-items: flex-start; }
.col :deep(.panel-body) { padding: 0 20px 12px; }

.rows { list-style: none; }
.rows li + li { border-top: 1px solid var(--line); }
.row { display: flex; justify-content: space-between; align-items: center; gap: 12px; width: 100%; min-height: 54px; padding: 9px 20px; text-align: left; border: 0; background: none; color: var(--ink); }
button.row { cursor: pointer; }
button.row:hover { background: var(--bg); }
.row b { display: block; font-size: 13px; }
.row small, .picked small { display: block; font-size: 12px; color: var(--t3); }
.row.issue { justify-content: flex-start; box-shadow: inset 3px 0 0 var(--off); }
.row.issue.high { box-shadow: inset 3px 0 0 var(--high); background: #fdf3f2; }
.row.issue.med { box-shadow: inset 3px 0 0 var(--med); }
.row.dest.on { background: #f7f3e6; box-shadow: inset 3px 0 0 var(--gold); }
.end { display: flex; flex-direction: column; align-items: flex-end; flex-shrink: 0; font-variant-numeric: tabular-nums; }
.quiet { padding: 6px 20px 14px; font-size: 13px; color: var(--t3); }
.foot { padding: 8px 20px; font-size: 12px; color: var(--t3); border-top: 1px solid var(--line); }

.mapcol { display: flex; flex-direction: column; min-height: 0; border-left: 1px solid var(--line-2); }
.mapfill { flex: 1; min-height: 220px; position: relative; }
.picked { border-top: 2px solid var(--navy); padding: 12px 16px; display: flex; flex-direction: column; gap: 10px; }
.picked-head { display: flex; justify-content: space-between; gap: 12px; }
.picked-head b { display: block; font-size: 15px; }
.picked dl { display: grid; grid-template-columns: repeat(3, 1fr); }
.picked dt { font-size: 12px; color: var(--t3); }
.picked dd { font-size: 20px; font-weight: 600; font-variant-numeric: tabular-nums; }
.picked .quiet { padding: 0; }
.picked .btn { align-self: flex-start; }

/* two columns do not fit: one column beside the map */
@media (max-width: 1340px) {
  .scroller { display: block; }
  .col { min-height: 0; }
  .col + .col { border-left: 0; }
  .status h1 { position: absolute; left: -9999px; }
  .kpi:first-child { border-left: 0; }
}
/* no room for a side map: the page scrolls and the figures stay at the top */
@media (max-width: 1100px) {
  .ov { height: auto; min-height: 100%; }
  .status { position: sticky; top: 0; z-index: 20; }
  .work { display: block; }
  .scroller { overflow: visible; }
}
@media (max-width: 700px) {
  .kpi { flex-direction: column; align-items: flex-start; gap: 4px; padding: 8px; }
  .kpi b { font-size: 22px; }
  .kpi span { font-size: 11px; }
  .kpi small { display: none; }
  .row, h2, .quiet, .foot, .col :deep(.panel-head) { padding-left: 14px; padding-right: 14px; }
}
@media (max-height: 500px) and (max-width: 950px) {
  .kpi { flex-direction: row; align-items: center; }
}
</style>
