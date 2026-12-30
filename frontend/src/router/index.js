import { createRouter, createWebHistory } from 'vue-router'
import { useAuth } from '../stores/auth'
import LoginView from '../views/LoginView.vue'
import AppShell from '../views/AppShell.vue'
import OverviewView from '../views/OverviewView.vue'

const staff = { roles: ['tourism', 'lgu', 'admin'] }

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/login', component: LoginView, props: { kind: 'staff' }, meta: { guest: true } },
    { path: '/admin-login', component: LoginView, props: { kind: 'admin' }, meta: { guest: true } },
    {
      path: '/', component: AppShell, meta: staff,
      children: [
        { path: '', component: OverviewView, meta: { title: 'Overview' } },
        { path: 'map', component: () => import('../views/MapView.vue'), meta: { title: 'Destination Map' } },
        { path: 'cameras', component: () => import('../views/CamerasView.vue'), meta: { title: 'Camera Monitoring' } },
        { path: 'analytics', component: () => import('../views/AnalyticsView.vue'), meta: { title: 'Analytics & Reports' } },
        { path: 'alerts', component: () => import('../views/AlertsView.vue'), meta: { title: 'Alerts' } }
      ]
    },
    { path: '/admin', component: () => import('../views/AdminView.vue'), meta: { roles: ['admin'] } },
    { path: '/:pathMatch(.*)*', redirect: '/' }
  ]
})

router.beforeEach(async (to) => {
  const auth = useAuth()
  await auth.init()
  const p = auth.profile
  if (to.meta.guest) {
    if (p) return p.role === 'admin' ? '/admin' : '/'
    return true
  }
  if (!p) return to.path.startsWith('/admin') ? '/admin-login' : '/login'
  if (to.meta.roles && !to.meta.roles.includes(p.role)) return '/'
  return true
})

export default router
