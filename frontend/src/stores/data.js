import { defineStore } from 'pinia'
import { supabase } from '../lib/supabase'
import { derive } from '../lib/derive'
import { addDays } from '../lib/overview'
import { today } from '../lib/format'

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' })

export const useData = defineStore('data', {
  state: () => ({
    destinations: [], cameras: [], feeds: [], counts: {}, trends: {}, alerts: [],
    settings: { medium: 40, high: 70 },
    selectedId: null, todaySeen: today(), endDate: today(), rangeDays: 7, now: Date.now(), clockOffset: 0,
    toast: '', toastTimer: null, warning: '', warningTimer: null, loaded: false, error: '',
    liveError: '', alertsError: '', lastSync: 0,
    history: { rows: [], end: '', days: 0, loading: false, error: '' },
    alertsSeenAt: Number((() => { try { return localStorage.getItem('gw-alerts-seen') } catch { return 0 } })()) || 0,
    insightData: { destId: null, buckets: [], events: [], reviews: [], loadedAt: 0, error: '' },
    channel: null, pollTimer: null, tickTimer: null, trendTimer: null, clockTimer: null
  }),
  getters: {
    items(s) {
      return s.destinations.map(d => derive(d, s.counts[d.id], s.settings, s.trends[d.id], s.cameras, s.now, s.feeds))
    },
    selected() { return this.items.find(i => i.id === this.selectedId) || null },
    highs() { return this.items.filter(i => i.live && i.high) },
    // Alerts the person has not looked at yet: newer than the last time the alerts list was opened
    unseenAlerts(s) {
      return s.alerts.filter(a => a.status === 'Unacknowledged' && new Date(a.triggered_at).getTime() > s.alertsSeenAt).length
    }
  },
  actions: {
    // Called when the alerts list is opened: everything up to the newest alert counts as seen
    markAlertsSeen() {
      const newest = Math.max(0, ...this.alerts.map(a => new Date(a.triggered_at).getTime() || 0))
      if (newest <= this.alertsSeenAt) return
      this.alertsSeenAt = newest
      try { localStorage.setItem('gw-alerts-seen', String(newest)) } catch { /* private window: badge just resets on reload */ }
    },
    showToast(msg) {
      this.toast = msg
      clearTimeout(this.toastTimer)
      this.toastTimer = setTimeout(() => { this.toast = '' }, 3500)
    },
    showWarning(msg) {
      this.warning = msg
      clearTimeout(this.warningTimer)
      this.warningTimer = setTimeout(() => { this.warning = '' }, 3000)
    },
    // Ask the database server for the time, so ONLINE/OFFLINE does not depend on this device's clock.
    // If the server_now() function is not installed yet, the browser clock is used as before.
    async syncClock() {
      const t0 = Date.now()
      const { data, error } = await supabase.rpc('server_now')
      if (error || !data) return
      const t1 = Date.now()
      const server = new Date(data).getTime()
      if (!Number.isFinite(server)) return
      this.clockOffset = server - (t0 + t1) / 2
      this.now = Date.now() + this.clockOffset
    },
    async load() {
      this.error = ''
      await this.syncClock()
      const [d, c, s] = await Promise.all([
        supabase.from('destinations').select('*').order('name'),
        supabase.from('cameras').select('*'),
        supabase.from('app_settings').select('*').eq('id', 1).maybeSingle()
      ])
      if (d.error) { this.error = 'Could not load destinations: ' + d.error.message; return }
      this.destinations = d.data
      this.cameras = c.data || []
      if (s.data) this.settings = { medium: s.data.medium, high: s.data.high }
      await Promise.all([this.loadCounts(), this.loadFeeds(), this.loadAlerts(), ...d.data.filter(x => x.is_live).map(x => this.loadTrend(x.id))])
      if (!this.selectedId) this.selectedId = (d.data.find(x => x.is_live) || d.data[0])?.id || null
      this.loaded = true
    },
    async loadCounts() {
      const { data, error } = await supabase.from('camera_counts').select('*')
      if (error) { console.warn('camera_counts:', error.message); this.liveError = 'Live counts could not be refreshed.'; return }
      this.liveError = ''
      this.lastSync = Date.now()
      const map = {}
      data.forEach(r => { map[r.destination_id] = r })
      this.counts = map
    },
    // One row per physical camera (the live numbers of each camera)
    async loadFeeds() {
      const { data, error } = await supabase.from('camera_feeds').select('*')
      if (error) { console.warn('camera_feeds:', error.message); return }   // table missing = old single-camera mode
      this.feeds = data || []
    },
    // Maintenance is set by the admin, so re-read it regularly
    async loadCameras() {
      const { data, error } = await supabase.from('cameras').select('*')
      if (!error && data) this.cameras = data
    },
    async loadAlerts() {
      const { data, error } = await supabase.from('alerts').select('*').order('triggered_at', { ascending: false }).limit(100)
      if (error) { this.alertsError = 'Alerts could not be loaded: ' + error.message; return }
      this.alertsError = ''
      this.alerts = data || []
    },
    // Highest number of people inside on each of the last 7 days
    async loadTrend(id) {
      const dates = [], labels = []
      for (let i = 6; i >= 0; i--) {
        const t = new Date(Date.now() - i * 86400000)
        dates.push(dayFmt.format(t))
        labels.push(t.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'Asia/Manila' }))
      }
      const { data, error } = await supabase.from('camera_daily_summary')
        .select('day,peak_inside').eq('destination_id', id).gte('day', dates[0])
      if (error) { console.warn('trend:', error.message); return }
      const by = {}
      data.forEach(r => { by[r.day] = r.peak_inside ?? 0 })
      this.trends = { ...this.trends, [id]: { values: dates.map(k => by[k] ?? null), labels } }
    },
    // Stored daily figures for the chosen date range, plus the range before it for comparison
    async loadHistory() {
      const end = this.endDate, days = this.rangeDays
      if (!end) return
      this.history = { ...this.history, loading: true, error: '' }
      const { data, error } = await supabase.from('camera_daily_summary')
        .select('destination_id,day,peak_inside,total_in')
        .gte('day', addDays(end, 1 - days * 2)).lte('day', end)
      if (end !== this.endDate || days !== this.rangeDays) return   // a newer request is on its way
      this.history = { rows: data || [], end, days, loading: false, error: error ? 'History could not be loaded: ' + error.message : '' }
    },
    // Everything the Insights screen needs for one location: 15-minute totals of the last 14 days,
    // the schedule, and the admin's answers. Needs sql/09_insights.sql.
    async loadInsights(destId) {
      const from = new Date(Date.now() - 14 * 86400000).toISOString()
      const to = new Date(Date.now() + 3600000).toISOString()
      const since = dayFmt.format(new Date(Date.now() - 14 * 86400000))
      const [b, e, r] = await Promise.all([
        supabase.rpc('feed_buckets', { p_dest: destId, p_from: from, p_to: to }),
        supabase.from('schedule_events').select('*').eq('destination_id', destId),
        supabase.from('insight_reviews').select('*').gte('day', since)
      ])
      const err = b.error || e.error || r.error
      this.insightData = {
        destId, buckets: b.data || [], events: e.data || [], reviews: r.data || [], loadedAt: Date.now(),
        error: err ? (/does not exist|schema cache/i.test(err.message) ? 'Insights are not set up yet. Run sql/09_insights.sql in Supabase.' : err.message) : ''
      }
    },
    // Admin: confirm / reject a suggested reason, or write their own for a busy period
    async saveReview(rv) {
      const row = {
        feed_id: rv.feed_id, day: rv.day, slot_start: rv.slot_start, slot_end: rv.slot_end,
        event_id: rv.event_id || null, reason: rv.reason, status: rv.status, reviewed_at: new Date().toISOString()
      }
      const { error } = await supabase.from('insight_reviews').upsert(row, { onConflict: 'feed_id,day,slot_start' })
      if (error) { this.showToast('Could not save: ' + error.message); return false }
      await this.loadInsights(rv.destId)
      return true
    },
    async clearReview(rv) {
      const { error } = await supabase.from('insight_reviews').delete().eq('feed_id', rv.feed_id).eq('day', rv.day).eq('slot_start', rv.slot_start)
      if (error) { this.showToast('Could not undo: ' + error.message); return false }
      await this.loadInsights(rv.destId)
      return true
    },
    async acknowledge(id) {
      const { error } = await supabase.rpc('acknowledge_alert', { p_id: id })
      if (error) { this.showToast('Could not acknowledge: ' + error.message); return }
      await this.loadAlerts()
    },
    subscribe() {
      this.unsubscribe()
      this.channel = supabase.channel('galawatch-live')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'camera_counts' }, p => {
          if (p.new?.destination_id) this.counts = { ...this.counts, [p.new.destination_id]: p.new }
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'camera_feeds' }, p => {
          if (p.eventType === 'DELETE') { this.feeds = this.feeds.filter(f => f.id !== p.old?.id); return }
          if (!p.new?.id) return
          const i = this.feeds.findIndex(f => f.id === p.new.id)
          this.feeds = i < 0 ? [...this.feeds, p.new] : this.feeds.map((f, k) => (k === i ? p.new : f))
        })
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'alerts' }, p => {
          const d = this.destinations.find(x => x.id === p.new.destination_id)
          this.showWarning(`OVERCROWDING WARNING: ${d?.name || p.new.destination_id} has ${p.new.people_inside} people inside`)
          this.loadAlerts()
        })
        .subscribe(status => console.log('Realtime status:', status))
      // Backup refresh in case Realtime is unavailable; also keeps the camera online status current
      this.pollTimer = setInterval(() => { this.loadCounts(); this.loadFeeds(); this.loadAlerts(); this.loadCameras() }, 10000)
      this.tickTimer = setInterval(() => {
        this.now = Date.now() + this.clockOffset
        const t = today()     // move to the new day at midnight unless an older date was chosen
        if (t !== this.todaySeen) { if (this.endDate === this.todaySeen) this.endDate = t; this.todaySeen = t }
      }, 5000)
      this.clockTimer = setInterval(() => this.syncClock(), 300000)
      this.trendTimer = setInterval(() => {
        this.destinations.filter(x => x.is_live).forEach(x => this.loadTrend(x.id))
        if (this.history.end) this.loadHistory()
      }, 60000)
    },
    unsubscribe() {
      if (this.channel) { supabase.removeChannel(this.channel); this.channel = null }
      clearInterval(this.pollTimer); clearInterval(this.tickTimer); clearInterval(this.trendTimer); clearInterval(this.clockTimer)
    }
  }
})
