<script setup>
import { ref, computed, onMounted } from 'vue'
import { supabase } from '../lib/supabase'

const emit = defineEmits(['say'])
const dests = ref([])
const feeds = ref([])
const cams = ref([])
const events = ref([])
const destId = ref('')

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const blank = () => ({ feed_id: '', title: '', kind: 'routine', start_time: '11:30', end_time: '12:30', days: [1, 2, 3, 4, 5], valid_from: '', valid_to: '', expect: 'busier', note: '' })
const form = ref(blank())
const saving = ref(false)

const liveDests = computed(() => dests.value.filter(d => d.is_live))
const camName = (f) => cams.value.find(c => c.id === f.camera_ref)?.name || f.id
const destFeeds = computed(() => feeds.value.filter(f => f.destination_id === destId.value))
const shown = computed(() => events.value.filter(e => e.destination_id === destId.value))
const feedLabel = (id) => (id ? camName(feeds.value.find(f => f.id === id) || { id }) : 'All cameras')
const daysText = (d) => (d.length === 7 ? 'Every day' : d.length === 5 && !d.includes(6) && !d.includes(7) ? 'Mon to Fri' : [...d].sort().map(n => DAY_NAMES[n - 1]).join(', '))
const hm = (t) => String(t).slice(0, 5)
const when = (e) => (e.valid_from || e.valid_to ? `${e.valid_from || 'start'} to ${e.valid_to || 'no end'}` : 'Always')

async function load() {
  const [d, f, c, e] = await Promise.all([
    supabase.from('destinations').select('id,name,is_live').order('name'),
    supabase.from('camera_feeds').select('id,destination_id,camera_ref'),
    supabase.from('cameras').select('id,name'),
    supabase.from('schedule_events').select('*').order('start_time')
  ])
  if (e.error) return emit('say', 'Could not load the schedule. Has sql/09_insights.sql been run? ' + e.error.message, false)
  dests.value = d.data || []; feeds.value = f.data || []; cams.value = c.data || []; events.value = e.data || []
  if (!destId.value) destId.value = (liveDests.value[0] || dests.value[0])?.id || ''
}
onMounted(load)

function toggleDay(n) {
  const s = new Set(form.value.days)
  s.has(n) ? s.delete(n) : s.add(n)
  form.value.days = [...s].sort()
}

async function add() {
  const f = form.value
  const title = f.title.trim()
  if (title.length < 2) return emit('say', 'Give the entry a name, for example Lunch break.', false)
  if (!f.days.length) return emit('say', 'Pick at least one day.', false)
  if (!(f.end_time > f.start_time)) return emit('say', 'The end time must be later than the start time.', false)
  if (f.valid_from && f.valid_to && f.valid_to < f.valid_from) return emit('say', 'The last date must not be before the first date.', false)
  saving.value = true
  const { error } = await supabase.from('schedule_events').insert({
    destination_id: destId.value, feed_id: f.feed_id || null, title, kind: f.kind,
    start_time: f.start_time, end_time: f.end_time, days: f.days,
    valid_from: f.valid_from || null, valid_to: f.valid_to || null, expect: f.expect, note: f.note.trim() || null
  })
  saving.value = false
  if (error) return emit('say', error.message, false)
  form.value = blank()
  emit('say', 'Added to the schedule.')
  load()
}

async function remove(e) {
  if (!confirm(`Delete "${e.title}" from the schedule?`)) return
  const { error } = await supabase.from('schedule_events').delete().eq('id', e.id)
  if (error) return emit('say', error.message, false)
  emit('say', 'Deleted.')
  load()
}
</script>

<template>
  <h2>Schedule</h2>
  <p class="help">
    List the busy and quiet times you know about: lunch break, class dismissal, enrollment week, fiesta.
    The Insights screen matches today's traffic to this list and suggests it as the reason. You confirm every suggestion.
  </p>

  <div class="card">
    <label class="field" style="max-width:320px">Location
      <select class="input" v-model="destId">
        <option v-for="d in dests" :key="d.id" :value="d.id">{{ d.name }}{{ d.is_live ? '' : ' (no camera)' }}</option>
      </select>
    </label>
  </div>

  <h3>Add an entry</h3>
  <form class="card" @submit.prevent="add">
    <div class="row">
      <label class="field">Name<input class="input" v-model="form.title" maxlength="80" placeholder="Lunch break" style="min-width:200px"></label>
      <label class="field">Camera
        <select class="input" v-model="form.feed_id">
          <option value="">All cameras</option>
          <option v-for="f in destFeeds" :key="f.id" :value="f.id">{{ camName(f) }}</option>
        </select>
      </label>
      <label class="field">Starts<input class="input" type="time" v-model="form.start_time"></label>
      <label class="field">Ends<input class="input" type="time" v-model="form.end_time"></label>
      <label class="field">Expect
        <select class="input" v-model="form.expect"><option value="busier">More people</option><option value="quieter">Fewer people</option></select>
      </label>
      <label class="field">Type
        <select class="input" v-model="form.kind"><option value="routine">Daily routine</option><option value="event">Event</option><option value="holiday">Holiday or break</option></select>
      </label>
    </div>
    <div class="row" style="margin-top:10px">
      <div class="field">Days
        <div class="days">
          <button v-for="(n, i) in DAY_NAMES" :key="n" type="button" class="day" :class="{ on: form.days.includes(i + 1) }" :aria-pressed="form.days.includes(i + 1)" @click="toggleDay(i + 1)">{{ n }}</button>
        </div>
      </div>
      <label class="field">Only from (optional)<input class="input" type="date" v-model="form.valid_from"></label>
      <label class="field">Until (optional)<input class="input" type="date" v-model="form.valid_to"></label>
      <label class="field" style="flex:1;min-width:200px">Note (optional)<input class="input" v-model="form.note" maxlength="300" placeholder="Students go to the cafeteria between classes"></label>
      <button class="btn gold" type="submit" :disabled="saving || !destId">Add to schedule</button>
    </div>
    <p class="help" style="margin-top:8px">For a one-time event, such as a fiesta week, choose the days and set the first and last date.</p>
  </form>

  <h3>Current schedule</h3>
  <table>
    <thead><tr><th>Name</th><th>Camera</th><th>Time</th><th>Days</th><th>Dates</th><th>Expect</th><th></th></tr></thead>
    <tbody>
      <tr v-for="e in shown" :key="e.id">
        <td><b>{{ e.title }}</b><div v-if="e.note" class="sub">{{ e.note }}</div></td>
        <td>{{ feedLabel(e.feed_id) }}</td>
        <td>{{ hm(e.start_time) }} to {{ hm(e.end_time) }}</td>
        <td>{{ daysText(e.days) }}</td>
        <td>{{ when(e) }}</td>
        <td>{{ e.expect === 'busier' ? 'More people' : 'Fewer people' }}</td>
        <td><button class="btn" type="button" @click="remove(e)">Delete</button></td>
      </tr>
      <tr v-if="!shown.length"><td colspan="7" style="color:#64748b">Nothing scheduled for this location yet.</td></tr>
    </tbody>
  </table>
</template>

<style scoped>
.help { font-size: 12.5px; color: #64748b; line-height: 1.6; max-width: 72ch; margin-bottom: 12px; }
.sub { font-size: 11.5px; color: #64748b; margin-top: 2px; }
.days { display: flex; gap: 4px; }
.day { font: 600 12px 'Segoe UI', system-ui, sans-serif; width: 40px; padding: 8px 0; border: 1px solid #cbd5e1; background: #fff; color: #475569; border-radius: 6px; cursor: pointer; }
.day.on { background: #0D1B3E; border-color: #0D1B3E; color: #C9A84C; }
</style>
