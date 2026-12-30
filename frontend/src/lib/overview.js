// What the screens may say about a destination. Plain functions, no Vue, so they can be tested alone.
// Rule: only camera data counts as monitoring data. Sample figures are labelled and never totalled.

export const LEVEL_LABEL = { high: 'High', med: 'Medium', low: 'Low' }
const STATE_LABEL = { offline: 'Offline', maintenance: 'Maintenance', waiting: 'No data yet', sample: 'Sample' }

export function reading(d) {
  if (!d.live) return { state: 'sample', level: null, pct: null, people: null, label: STATE_LABEL.sample }
  if (d.camState !== 'online') {
    const state = d.updatedAt ? d.camState : d.camState === 'maintenance' ? 'maintenance' : 'waiting'
    return { state, level: null, pct: null, people: null, label: STATE_LABEL[state] }
  }
  const pct = d.capacity ? d.cap : null
  const level = pct == null && !d.high ? null : d.level
  return { state: 'online', level, pct, people: d.visitors, label: level ? LEVEL_LABEL[level] : 'No capacity set' }
}

export function summarize(items) {
  const live = items.filter(d => d.live)
  const reporting = live.filter(d => d.camState === 'online')
  const sum = (list, key) => list.reduce((s, d) => s + (d[key] || 0), 0)
  return {
    total: items.length,
    monitored: live.length,
    reporting: reporting.length,
    sample: items.length - live.length,
    people: reporting.length ? sum(reporting, 'visitors') : null,   // null = unknown, never 0
    high: reporting.length ? reporting.filter(d => d.high).length : null,
    camsOnline: sum(live, 'camOnline'),
    camsTotal: sum(live, 'camTotal')
  }
}

// Reporting destinations first (busiest first), then silent cameras, then sample entries by name.
export function rank(items) {
  const group = d => (!d.live ? 2 : d.camState === 'online' ? 0 : 1)
  return [...items].sort((a, b) =>
    group(a) - group(b) ||
    (group(a) === 0 ? Number(b.high) - Number(a.high) || b.cap - a.cap : 0) ||
    a.name.localeCompare(b.name))
}

// Problems an officer should look at, most urgent first.
export function attention(items, alerts) {
  const out = []
  for (const d of items.filter(x => x.live)) {
    if (d.high) out.push({ id: 'high-' + d.id, rank: 0, tone: 'high', destId: d.id, to: '/map', title: `${d.name} is overcrowded`, text: `${d.visitors} people in view` })
    if (d.camOnline < d.camTotal) {
      const down = d.camTotal - d.camOnline
      out.push({ id: 'cam-' + d.id, rank: d.camOnline ? 2 : 1, tone: 'off', destId: d.id, to: '/cameras', title: `${d.name}: ${down} of ${d.camTotal} camera${d.camTotal === 1 ? '' : 's'} not reporting`, text: d.camOnline ? 'Counts cover the online cameras only' : 'No live count for this destination' })
    }
  }
  const open = alerts.filter(a => a.status === 'Unacknowledged').length
  if (open) out.push({ id: 'ack', rank: 1, tone: 'med', to: '/alerts', title: `${open} alert${open === 1 ? '' : 's'} waiting for acknowledgement`, text: 'Open Alerts to review' })
  return out.sort((a, b) => a.rank - b.rank)
}

export const addDays = (day, n) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

// One entry per day from (end - days + 1) to end. A day without a record stays null, not zero.
export function series(rows, destId, end, days) {
  const by = {}
  for (const r of rows) if (r.destination_id === destId) by[r.day] = r
  return Array.from({ length: days }, (_, i) => {
    const day = addDays(end, i - days + 1)
    const r = by[day]
    return { day, peak: r ? r.peak_inside ?? 0 : null, entered: r ? r.total_in ?? 0 : null }
  })
}

export function periodStats(list) {
  const got = list.filter(x => x.peak != null)
  if (!got.length) return { days: 0, avgPeak: null, maxPeak: null }
  return { days: got.length, avgPeak: Math.round(got.reduce((s, x) => s + x.peak, 0) / got.length), maxPeak: Math.max(...got.map(x => x.peak)) }
}
