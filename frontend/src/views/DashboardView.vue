<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import { useAuth } from '../stores/auth'
import { useData } from '../stores/data'
import { ROLES } from '../lib/supabase'
import DestinationList from '../components/DestinationList.vue'
import MapPanel from '../components/MapPanel.vue'
import DetailsPanel from '../components/DetailsPanel.vue'
import AlertsMenu from '../components/AlertsMenu.vue'
import ReportModal from '../components/ReportModal.vue'

const auth = useAuth()
const data = useData()
const router = useRouter()

const dateIn = ref(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date()))
const period = ref('1')
const PERIOD_LABEL = { '1': 'Today', '6.2': 'This week', '24': 'This month' }
const showReport = ref(false)
const logoOk = ref(true)   // hides the logo cleanly if public/logo.png is missing

const filterText = computed(() => {
  const label = new Date(dateIn.value + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  return { label, period: PERIOD_LABEL[period.value] }
})
function onPeriod() { data.periodMult = parseFloat(period.value) }

async function logout() {
  const wasAdmin = auth.isAdmin
  data.unsubscribe()
  await auth.logout()
  router.replace(wasAdmin ? '/admin-login' : '/login')
}

onMounted(async () => { await data.load(); data.subscribe() })
onBeforeUnmount(() => data.unsubscribe())
</script>

<template>
  <header class="top">
    <div class="brand">
      <img v-if="logoOk" class="logo" src="/logo.png" alt="School logo" @error="logoOk = false">
      <div class="brand-text">
        <div class="brand-title">GalaWatch</div>
        <div class="brand-sub">Tourist Traffic Monitoring &middot; Department of Tourism</div>
      </div>
    </div>
    <div class="filters">
      <label class="field">Date<input type="date" v-model="dateIn"></label>
      <label class="field">Period
        <select v-model="period" @change="onPeriod">
          <option value="1">Today</option>
          <option value="6.2">This week</option>
          <option value="24">This month</option>
        </select>
      </label>
    </div>
    <div class="actions">
      <AlertsMenu />
      <router-link v-if="auth.isAdmin" class="tb primary" to="/admin">Admin panel</router-link>
      <button class="tb primary" type="button" @click="showReport = true">Export report</button>
      <span class="who">{{ auth.profile?.full_name }}<small>{{ ROLES[auth.profile?.role] }}</small></span>
      <button class="tb ghost" type="button" @click="logout">Log out</button>
    </div>
  </header>
  <div v-if="data.error" class="error-banner">{{ data.error }}</div>

  <div class="layout">
    <div class="left">
      <div class="panel-title">Congestion Level</div>
      <div class="legend">
        <div class="legend-item"><div class="dot" style="background:#16a34a"></div>Low</div>
        <div class="legend-item"><div class="dot" style="background:#d97706"></div>Medium</div>
        <div class="legend-item"><div class="dot" style="background:#dc2626"></div>High</div>
      </div>
      <div class="panel-title" style="padding-top:12px">Destinations</div>
      <DestinationList />
    </div>

    <div class="map-wrap">
      <MapPanel />
      <div class="filter-tag">Showing: <b>{{ filterText.label }}</b> &middot; <b>{{ filterText.period }}</b></div>
      <div class="map-legend">
        <div class="map-legend-title">Congestion</div>
        <div class="map-legend-item"><div class="map-legend-swatch" style="background:#16a34a"></div>Low (&lt;{{ data.settings.medium }}%)</div>
        <div class="map-legend-item"><div class="map-legend-swatch" style="background:#d97706"></div>Medium ({{ data.settings.medium }}-{{ data.settings.high }}%)</div>
        <div class="map-legend-item"><div class="map-legend-swatch" style="background:#dc2626"></div>High (&gt;{{ data.settings.high }}%)</div>
      </div>
      <div class="map-hint">Select a destination to view details</div>
    </div>

    <DetailsPanel />
  </div>

  <div class="warning-banner" :class="{ show: !!data.warning }">
    <div class="warning-title">WARNING</div>
    <div class="warning-text">{{ data.warning }}</div>
  </div>
  
  <div class="toast" :class="{ show: !!data.toast }">{{ data.toast }}</div>
  <ReportModal v-if="showReport" @close="showReport = false" />
</template>

<style scoped>
.top { background: #0D1B3E; padding: 10px 18px; display: flex; align-items: center; gap: 18px; flex-wrap: wrap; flex-shrink: 0; }
.brand { display: flex; align-items: center; gap: 12px; flex: 1; min-width: 220px; }
.logo { height: 38px; width: auto; max-width: 56px; object-fit: contain; flex-shrink: 0; }
.brand-title { font-size: 17px; font-weight: 700; color: #C9A84C; line-height: 1.15; }
.brand-sub { font-size: 10.5px; color: #93a0bd; margin-top: 2px; }
.filters { display: flex; gap: 10px; }
.field { display: flex; flex-direction: column; gap: 2px; font-size: 10.5px; color: #93a0bd; }
.field input, .field select { height: 30px; padding: 0 8px; border-radius: 6px; border: 1px solid #3a4d7d; background: #12244d; color: #E8ECF5; font: 12.5px 'Segoe UI', system-ui, sans-serif; color-scheme: dark; }
.actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.tb { height: 34px; padding: 0 14px; border-radius: 6px; font: 600 12.5px 'Segoe UI', system-ui, sans-serif; cursor: pointer; display: inline-flex; align-items: center; text-decoration: none; white-space: nowrap; }
.tb.primary { background: #C9A84C; color: #0D1B3E; border: 1px solid #C9A84C; }
.tb.primary:hover { background: #d6b95f; }
.tb.ghost { background: transparent; color: #E8ECF5; border: 1px solid #3a4d7d; }
.tb.ghost:hover { background: rgba(255, 255, 255, .08); }
.tb:focus-visible, .field input:focus-visible, .field select:focus-visible { outline: 2px solid #C9A84C; outline-offset: 2px; }
.who { display: flex; flex-direction: column; font-size: 12px; color: #E8ECF5; line-height: 1.25; text-align: right; }
.who small { font-size: 10.5px; color: #93a0bd; }
@media (max-width: 760px) { .brand { flex-basis: 100%; } .who { display: none; } }
</style>
