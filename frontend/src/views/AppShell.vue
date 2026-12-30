<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuth } from '../stores/auth'
import { useData } from '../stores/data'
import { ROLES } from '../lib/supabase'
import { clockTime } from '../lib/format'
import AppIcon from '../components/AppIcon.vue'
import ReportModal from '../components/ReportModal.vue'

const auth = useAuth()
const data = useData()
const route = useRoute()
const router = useRouter()
const showReport = ref(false)
const menu = ref(false)
const logoOk = ref(true)

const NAV = [
  { to: '/', icon: 'overview', label: 'Overview', short: 'Overview' },
  { to: '/map', icon: 'map', label: 'Destination Map', short: 'Map' },
  { to: '/cameras', icon: 'camera', label: 'Camera Monitoring', short: 'Cameras' },
  { to: '/analytics', icon: 'analytics', label: 'Analytics & Reports', short: 'Analytics', more: true },
  { to: '/alerts', icon: 'alerts', label: 'Alerts', short: 'Alerts' }
]
const title = computed(() => route.meta.title)
watch(() => route.path, () => { menu.value = false; document.title = `${title.value} · GalaWatch` }, { immediate: true })

const onKey = e => { if (e.key === 'Escape') menu.value = false }

async function logout() {
  if (!window.confirm('Log out of GalaWatch?')) return
  const wasAdmin = auth.isAdmin
  data.unsubscribe()
  await auth.logout()
  router.replace(wasAdmin ? '/admin-login' : '/login')
}

async function start() { await data.load(); data.subscribe() }
onMounted(() => { window.addEventListener('keydown', onKey); start() })
onBeforeUnmount(() => { window.removeEventListener('keydown', onKey); data.unsubscribe() })
</script>

<template>
  <div class="shell">
    <a class="skip" href="#content">Skip to content</a>
    <header class="topbar">
      <router-link to="/" class="brand">
        <img v-if="logoOk" class="logo" src="/logo.png" alt="" @error="logoOk = false">
        <span>
          <span class="brand-title">GalaWatch</span>
          <span class="brand-sub">Tourist Traffic Monitoring · Department of Tourism</span>
        </span>
      </router-link>
      <div class="top-actions">
        <button v-if="route.path !== '/analytics'" class="btn gold desk" type="button" @click="showReport = true">Export report</button>
        <span class="who desk">{{ auth.profile?.full_name }}<small>{{ ROLES[auth.profile?.role] }}</small></span>
        <router-link v-if="auth.isAdmin" class="btn on-navy desk" to="/admin">Admin panel</router-link>
        <button class="btn on-navy desk" type="button" @click="logout">Log out</button>
        <router-link class="icon-link mob" to="/alerts" :aria-label="'Alerts, ' + data.unseenAlerts + ' new'">
          <AppIcon name="alerts" /><span v-if="data.unseenAlerts" class="count">{{ data.unseenAlerts > 9 ? '9+' : data.unseenAlerts }}</span>
        </router-link>
      </div>
    </header>

    <div class="shell-body">
      <nav class="sidenav" aria-label="Main">
        <router-link v-for="n in NAV" :key="n.to" :to="n.to" class="nav-link" exact-active-class="active">
          <AppIcon :name="n.icon" />
          <span class="nav-long">{{ n.label }}</span><span class="nav-short">{{ n.short }}</span>
          <span v-if="n.to === '/alerts' && data.unseenAlerts" class="count">{{ data.unseenAlerts > 9 ? '9+' : data.unseenAlerts }}</span>
        </router-link>
        <p class="sync">{{ data.lastSync ? 'Checked ' + clockTime(data.lastSync) : 'Connecting…' }}</p>
      </nav>

      <main id="content" class="content" tabindex="-1">
        <div v-if="data.error" class="banner" role="alert">{{ data.error }} <button class="btn small" type="button" @click="start">Try again</button></div>
        <div v-else-if="data.liveError" class="banner" role="alert">{{ data.liveError }} Figures on screen may be out of date.</div>
        <div v-if="!data.loaded && !data.error" class="page" aria-busy="true" aria-label="Loading">
          <div class="skeleton" style="height:96px"></div>
          <div class="skeleton" style="height:240px"></div>
          <div class="skeleton" style="height:180px"></div>
        </div>
        <router-view v-else-if="data.loaded" @export="showReport = true" />
      </main>
    </div>

    <nav class="tabbar" aria-label="Main">
      <router-link v-for="n in NAV.filter(x => !x.more)" :key="n.to" :to="n.to" class="tab-link" exact-active-class="active">
        <AppIcon :name="n.icon" /><span>{{ n.short }}</span>
      </router-link>
      <button type="button" class="tab-link" :class="{ active: menu || route.path === '/analytics' }" :aria-expanded="menu" @click="menu = !menu">
        <AppIcon name="more" /><span>More</span>
      </button>
    </nav>

    <div v-if="menu" class="menu-back" @click.self="menu = false">
      <div class="menu">
        <p class="menu-who">{{ auth.profile?.full_name }}<small>{{ ROLES[auth.profile?.role] }}</small></p>
        <router-link to="/analytics">Analytics &amp; Reports</router-link>
        <button type="button" @click="menu = false; showReport = true">Export report</button>
        <router-link v-if="auth.isAdmin" to="/admin">Admin panel</router-link>
        <button type="button" @click="logout">Log out</button>
      </div>
    </div>

    <div class="warning-banner" :class="{ show: !!data.warning }" role="alert">
      <div class="warning-title">WARNING</div>
      <div class="warning-text">{{ data.warning }}</div>
    </div>
    <div class="toast" :class="{ show: !!data.toast }" role="status">{{ data.toast }}</div>
    <ReportModal v-if="showReport" @close="showReport = false" />
  </div>
</template>
