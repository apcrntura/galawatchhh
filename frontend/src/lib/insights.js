// Rule-based insights for each camera. Plain functions: no network, no Vue, so they can be tested alone.
//
// Where the facts come from:
//   buckets  15-minute totals per camera from the database (people passing, people in view)
//   events   the schedule an admin keeps (lunch break, dismissal, fiesta week...)
//   reviews  the admin's answer to "is this the reason?"
// A "reason" is always one of:
//   suggested   a scheduled event matches the busy time (waiting for an admin to confirm)
//   confirmed   an admin said yes
//   rejected    an admin said it is not the reason
//   unexplained a busy period that no schedule entry covers
// The program never claims a cause by itself: it only matches the clock to the schedule and shows the numbers.

export const SLOT = 15            // minutes per chart bar
export const MIN_DAYS = 2         // earlier days of the same kind needed before comparing with "usual"
export const BUSY_RATIO = 1.4     // at least 40% above usual = busier than usual
export const QUIET_RATIO = 0.6    // at most 60% of usual = quieter than usual
export const STRIP_FROM = 6 * 60  // chart runs 6:00 AM
export const STRIP_TO = 21 * 60   // to 9:00 PM
const MIN_USABLE_SAMPLES = 45     // a day counts as "recorded" with about 45 minutes of online data
const MIN_PEAK_PASSES = 6         // a busiest window needs this many people to be called busy

const fmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short'
})
const DOW = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }

// A moment in Manila time: { day: '2026-12-06', min: minutes since midnight, dow: 1 (Mon) to 7 (Sun) }
export function manila(ms) {
  const p = {}
  fmt.formatToParts(new Date(ms)).forEach(x => { p[x.type] = x.value })
  return { day: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute), dow: DOW[p.weekday] }
}
const dowOf = (day) => { const [y, m, d] = day.split('-').map(Number); const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); return w === 0 ? 7 : w }
const isWeekend = (dow) => dow >= 6
export const toMin = (t) => { const [h, m] = String(t).split(':'); return Number(h) * 60 + Number(m) }
export const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
export function clock(m) {
  const h = Math.floor(m / 60), mm = m % 60
  return `${h % 12 || 12}:${String(mm).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}
const people = (n) => `${n} ${n === 1 ? 'person' : 'people'}`
const r0 = (n) => Math.round(n)

// ---------------------------------------------------------------- data shaping
// buckets: [{ feed_id, bucket (ISO time), passes, avg_inside, peak_inside, samples }]
export function shapeBuckets(rows, feedId) {
  const byDay = new Map()
  for (const b of rows || []) {
    if (feedId && b.feed_id !== feedId) continue
    const t = manila(new Date(b.bucket).getTime())
    if (!byDay.has(t.day)) byDay.set(t.day, new Map())
    byDay.get(t.day).set(t.min - (t.min % SLOT), {
      passes: Number(b.passes) || 0, avg: Number(b.avg_inside) || 0,
      peak: Number(b.peak_inside) || 0, samples: Number(b.samples) || 0
    })
  }
  return byDay
}
const daySamples = (slots) => { let n = 0; slots.forEach(s => { n += s.samples }); return n }

// Earlier days of the same kind (weekday or weekend) that have enough recorded data
export function usualDays(byDay, today) {
  const out = []
  for (const [day, slots] of byDay) {
    if (day === today.day) continue
    if (isWeekend(dowOf(day)) !== isWeekend(today.dow)) continue
    if (daySamples(slots) >= MIN_USABLE_SAMPLES) out.push(day)
  }
  return out
}
function usualAt(byDay, days, slot) {
  const v = []
  for (const d of days) { const s = byDay.get(d)?.get(slot); if (s && s.samples >= 3) v.push(s.passes) }
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
}
const passesIn = (slots, from, to) => {
  let n = 0, c = 0
  for (let s = from - (from % SLOT); s < to; s += SLOT) { const x = slots?.get(s); if (x) { n += x.passes; c++ } }
  return { total: n, slots: c }
}

// Schedule entries that apply to this camera on this day
export function eventsFor(events, feedId, today) {
  return (events || []).filter(e =>
    (!e.feed_id || e.feed_id === feedId) &&
    (e.days || []).includes(today.dow) &&
    (!e.valid_from || today.day >= e.valid_from) &&
    (!e.valid_to || today.day <= e.valid_to)
  ).map(e => ({ id: e.id, title: e.title, kind: e.kind, expect: e.expect, note: e.note, start: toMin(e.start_time), end: toMin(e.end_time) }))
    .sort((a, b) => a.start - b.start)
}
const reviewFor = (reviews, feedId, day, start) =>
  (reviews || []).find(r => r.feed_id === feedId && r.day === day && toMin(r.slot_start) === start) || null

// ---------------------------------------------------------------- one camera
// cam: { id, name, kind, state ('online'|'offline'|'maintenance'), inside, updatedAt }
export function cameraInsights({ now, cam, buckets, events, reviews }) {
  const today = manila(now)
  const byDay = shapeBuckets(buckets, cam.id)
  const slots = byDay.get(today.day) || new Map()
  const days = usualDays(byDay, today)
  const dayEvents = eventsFor(events, cam.id, today)
  const items = []

  // ---- totals for today
  let total = 0, peakSlot = null, peakInsideAll = 0, peakInsideSlot = null
  slots.forEach((s, start) => {
    total += s.passes
    if (!peakSlot || s.passes > peakSlot.passes) peakSlot = { start, passes: s.passes }
    if (s.peak > peakInsideAll) { peakInsideAll = s.peak; peakInsideSlot = start }
  })
  const todayInfo = { total, peak: peakSlot && peakSlot.passes > 0 ? peakSlot : null, peakInside: peakInsideAll, peakInsideAt: peakInsideSlot }

  // ---- 1. state of the camera right now
  if (cam.state === 'maintenance') {
    items.push({ id: 'state', kind: 'state', tone: 'muted', title: 'Under maintenance', text: 'An admin paused this camera. Nothing is being counted.' })
  } else if (cam.state === 'offline') {
    const seen = cam.updatedAt ? ` Last report at ${clock(manila(new Date(cam.updatedAt).getTime()).min)}.` : ''
    items.push({ id: 'state', kind: 'state', tone: 'muted', title: 'Camera is offline', text: `No live counting right now.${seen}` + (total ? ` Before that, ${people(total)} were counted today.` : '') })
  } else {
    items.push({
      id: 'state', kind: 'state', tone: 'plain', title: `${people(cam.inside)} in view right now`,
      text: peakInsideAll > cam.inside ? `The most at one time today was ${peakInsideAll}, around ${clock(peakInsideSlot)}.` : ''
    })
  }

  // ---- 2. scheduled reasons (active now first, then earlier today)
  const cur = today.min - (today.min % SLOT)
  const reasonItems = []
  for (const ev of dayEvents) {
    const started = today.min >= ev.start
    if (!started) continue
    const active = today.min < ev.end
    const upTo = Math.min(today.min + 1, ev.end)
    const during = passesIn(slots, ev.start, upTo)
    const perSlot = during.slots ? during.total / during.slots : 0
    // what is usual for the same slots on earlier days
    let usualSum = 0, usualN = 0
    if (days.length >= MIN_DAYS) {
      for (let s = ev.start - (ev.start % SLOT); s < upTo; s += SLOT) { const u = usualAt(byDay, days, s); if (u != null) { usualSum += u; usualN++ } }
    }
    const usualPer = usualN ? usualSum / usualN : null
    if (!active && during.total < 3) continue            // an event nobody noticed is not worth a line
    const review = reviewFor(reviews, cam.id, today.day, ev.start)
    const window = `${clock(ev.start)} to ${clock(ev.end)}`
    let line = active
      ? `${ev.title} is on its schedule right now (${window}).`
      : `${ev.title} was scheduled from ${window}.`
    if (during.slots) line += ` About ${r0(perSlot)} ${perSlot < 1.5 ? 'person' : 'people'} passed every 15 minutes${usualPer != null ? `, usually ${r0(usualPer)}` : ''}.`
    if (ev.expect === 'busier' && usualPer != null && perSlot < usualPer * 0.9)
      line += ' Traffic is not higher than usual, so this may not explain it.'
    if (ev.expect === 'quieter' && usualPer != null && perSlot > usualPer * 1.1)
      line += ' Traffic is higher than expected for a quiet period.'
    reasonItems.push({
      id: `ev-${ev.id}`, kind: 'reason', active, tone: 'plain',
      title: review?.status === 'confirmed' ? `Reason confirmed: ${review.reason}`
           : review?.status === 'rejected' ? `Not the reason: ${ev.title}`
           : ev.expect === 'quieter' ? `Expected quiet: ${ev.title}` : `Likely reason: ${ev.title}`,
      text: line,
      reason: { status: review ? review.status : 'suggested', label: review ? review.reason : ev.title, day: today.day, slot_start: hhmm(ev.start), slot_end: hhmm(ev.end), event_id: ev.id, review_id: review?.id || null }
    })
    // ---- 2b. eased afterwards
    if (!active && today.min - ev.end <= 120) {
      const after = passesIn(slots, ev.end, cur)
      const dur = during.slots ? during.total / during.slots : 0
      const aft = after.slots ? after.total / after.slots : null
      if (dur >= 3 && aft != null) {
        if (aft <= dur * 0.5) reasonItems.push({ id: `eased-${ev.id}`, kind: 'trend', tone: 'good', title: `Eased after ${ev.title}`, text: `Traffic fell from about ${r0(dur)} to ${r0(aft)} people every 15 minutes after ${clock(ev.end)}.` })
        else if (aft >= dur * 0.9) reasonItems.push({ id: `still-${ev.id}`, kind: 'trend', tone: 'watch', title: `Still busy after ${ev.title}`, text: `About ${r0(aft)} people every 15 minutes since ${clock(ev.end)}, close to the ${r0(dur)} during it.` })
      }
    }
  }
  reasonItems.sort((a, b) => (b.active ? 1 : 0) - (a.active ? 1 : 0))
  items.push(...reasonItems)

  // ---- 3. a busy period nothing on the schedule explains
  if (todayInfo.peak && todayInfo.peak.passes >= MIN_PEAK_PASSES) {
    const p = todayInfo.peak
    const covered = dayEvents.some(e => e.expect === 'busier' && p.start >= e.start - SLOT && p.start < e.end)
    const usual = days.length >= MIN_DAYS ? usualAt(byDay, days, p.start) : null
    const regular = usual != null && p.passes < usual * BUSY_RATIO     // happens on most earlier days too
    const review = reviewFor(reviews, cam.id, today.day, p.start)
    const already = reasonItems.some(i => i.reason && i.reason.slot_start === hhmm(p.start))
    if (!already && (review || !covered)) {
      items.push({
        id: `peak-${p.start}`, kind: 'reason', tone: 'plain',
        title: review?.status === 'confirmed' ? `Reason confirmed: ${review.reason}`
             : review?.status === 'rejected' ? 'Busiest time has no confirmed reason'
             : 'Busy period with no scheduled reason',
        text: `${clock(p.start)} to ${clock(p.start + SLOT)} was the busiest 15 minutes today, with ${people(p.passes)} passing${usual != null ? ` (usually ${r0(usual)})` : ''}. No schedule entry covers it.${regular ? ' It repeats on earlier days, so it may belong on the schedule.' : ''}`,
        reason: { status: review ? review.status : 'unexplained', label: review ? review.reason : '', day: today.day, slot_start: hhmm(p.start), slot_end: hhmm(p.start + SLOT), event_id: null, review_id: review?.id || null }
      })
    }
  }

  // ---- 4. compared with a usual day (last three finished 15-minute slots)
  let usual = null
  if (cam.state === 'online' || slots.size) {
    const kind = isWeekend(today.dow) ? 'weekend' : 'weekday'
    if (days.length < MIN_DAYS) {
      items.push({ id: 'usual', kind: 'usual', tone: 'muted', title: 'Still learning what a usual day looks like', text: `${days.length} of ${MIN_DAYS} ${kind}s recorded so far. Comparisons start once there are ${MIN_DAYS}.` })
    } else {
      let actual = 0, base = 0, n = 0
      for (let s = cur - SLOT * 3; s < cur; s += SLOT) {
        const u = usualAt(byDay, days, s); const x = slots.get(s)
        if (u != null && x) { base += u; actual += x.passes; n++ }
      }
      if (n >= 2 && base >= 3) {
        const ratio = actual / base
        usual = { actual, base, ratio, days: days.length }
        const ref = `in the last ${n * SLOT} minutes, usually ${r0(base)} at this time (average of ${days.length} earlier ${kind}s)`
        if (ratio >= BUSY_RATIO) items.push({ id: 'usual', kind: 'usual', tone: 'watch', title: `Busier than usual: ${Math.round((ratio - 1) * 100)}% more`, text: `${people(actual)} passed ${ref}.` })
        else if (ratio <= QUIET_RATIO) items.push({ id: 'usual', kind: 'usual', tone: 'plain', title: `Quieter than usual: ${Math.round((1 - ratio) * 100)}% fewer`, text: `${people(actual)} passed ${ref}.` })
        else items.push({ id: 'usual', kind: 'usual', tone: 'plain', title: 'About as busy as usual', text: `${people(actual)} passed ${ref}.` })
      }
    }
  }

  // ---- 5. today so far
  if (total > 0) {
    items.push({
      id: 'today', kind: 'today', tone: 'plain', title: `${people(total)} counted today`,
      text: todayInfo.peak ? `Busiest 15 minutes: ${clock(todayInfo.peak.start)} to ${clock(todayInfo.peak.start + SLOT)} with ${people(todayInfo.peak.passes)}.` : ''
    })
  }

  // ---- chart data for the day strip
  const strip = []
  for (let s = STRIP_FROM; s < STRIP_TO; s += SLOT) {
    const x = slots.get(s)
    strip.push({ start: s, passes: s <= today.min ? (x ? x.passes : 0) : null, usual: days.length >= MIN_DAYS ? usualAt(byDay, days, s) : null })
  }
  return { items, strip, events: dayEvents, nowMin: today.min, today: todayInfo, usualDays: days.length, usual }
}

// ---------------------------------------------------------------- whole location
export function overviewInsights({ cams, results }) {
  const items = []
  const online = cams.filter(c => c.state === 'online')
  if (!online.length) {
    items.push({ id: 'all-off', tone: 'muted', title: 'No camera is online', text: 'Live counts return when a camera reconnects.' })
  } else {
    const now = [...online].sort((a, b) => b.inside - a.inside)[0]
    if (now.inside > 0) items.push({ id: 'busy-now', tone: 'plain', title: `Busiest right now: ${now.name}`, text: `${people(now.inside)} in view. ${online.length} of ${cams.length} cameras online.` })
    else items.push({ id: 'busy-now', tone: 'plain', title: 'Nobody in view right now', text: `${online.length} of ${cams.length} cameras online.` })
  }
  const byToday = cams.map(c => ({ c, t: results[c.id]?.today.total || 0 })).sort((a, b) => b.t - a.t)
  const sum = byToday.reduce((s, x) => s + x.t, 0)
  if (sum > 0) items.push({ id: 'busy-today', tone: 'plain', title: `${people(sum)} counted across all cameras today`, text: `Most at ${byToday[0].c.name} (${byToday[0].t}).` })
  const waiting = cams.reduce((s, c) => s + (results[c.id]?.items.filter(i => i.reason && (i.reason.status === 'suggested' || i.reason.status === 'unexplained')).length || 0), 0)
  if (waiting) items.push({ id: 'waiting', tone: 'watch', title: `${waiting} ${waiting === 1 ? 'reason is' : 'reasons are'} waiting for an admin`, text: 'Open each camera to confirm or correct the suggested reason.' })
  const watch = cams.flatMap(c => (results[c.id]?.items || []).filter(i => i.kind === 'usual' && i.tone === 'watch').map(i => `${c.name}: ${i.title.toLowerCase()}`))
  if (watch.length) items.push({ id: 'watch', tone: 'watch', title: 'Busier than usual', text: watch.join('. ') + '.' })
  return items
}
