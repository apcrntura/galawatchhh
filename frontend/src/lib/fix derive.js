// Turns a destination row + live count row into everything the dashboard shows.
export const LEVEL_COLOR = { high: '#dc2626', med: '#d97706', low: '#16a34a' }
export const INACTIVE_COLOR = '#94a3b8'   // gray pin for a live camera that is offline or in maintenance
// The camera script sends a heartbeat every 5 seconds. No heartbeat for this long = OFFLINE.
export const FRESH_MS = 30000

export function derive(d, row, settings, trend, cameras, now) {
  const live = !!d.is_live
  let visitors, cap, peopleIn = null, peopleOut = null, updatedAt = null

  if (live) {
    visitors = row?.current_inside ?? 0
    // The dashboard shows this camera session's IN/OUT (starts at 0, resets when the camera goes offline).
    // The full-day totals stay in people_in / people_out for the history and reports.
    // If the session columns do not exist yet, it falls back to the full-day totals.
    peopleIn = row?.session_in ?? row?.people_in ?? 0
    peopleOut = row?.session_out ?? row?.people_out ?? 0
    updatedAt = row?.updated_at ?? null
    cap = d.capacity ? Math.min(100, Math.round((visitors / d.capacity) * 100)) : 0
  } else {
    visitors = d.sample_visitors || 0
    cap = d.sample_cap || 0
  }

  const cams = cameras.filter(c => c.destination_id === d.id)
  // Automatic status for a live camera:
  //   maintenance = an admin switched it to Maintenance (manual, always wins)
  //   online      = the camera script said it is running AND its heartbeat is recent
  //   offline     = script stopped (Q / Ctrl+C), or no heartbeat (power cut, no internet, program closed)
  const ts = updatedAt ? new Date(updatedAt).getTime() : NaN
  const fresh = live && Number.isFinite(ts) && now - ts < FRESH_MS
  const inMaintenance = live && cams.some(c => c.status === 'Maintenance')
  const camState = !live ? null
    : inMaintenance ? 'maintenance'
    : (fresh && row?.is_online !== false) ? 'online' : 'offline'
  // A camera that is offline or in maintenance cannot raise a crowd warning (its last count is stale)
  const overLimit = live && d.alert_at != null ? visitors >= d.alert_at : cap > settings.high
  const high = live ? (camState === 'online' && overLimit) : overLimit
  // Counts are shown only while the camera is online. Offline or maintenance shows 0.
  // (Today's totals are NOT deleted from the database; they come back when the camera reconnects.)
  if (live && camState !== 'online') { visitors = 0; peopleIn = 0; peopleOut = 0; cap = 0 }
  const level = high ? 'high' : cap > settings.medium ? 'med' : 'low'
  const camTotal = live ? Math.max(cams.length, 1) : cams.length
  const camOnline = live ? (camState === 'online' ? 1 : 0) : cams.filter(c => c.status === 'Active').length

  let note, tone
  if (live) {
    if (!row) { note = 'Waiting for live camera data.'; tone = 'info' }
    else if (camState === 'maintenance') {
      note = 'This camera is under maintenance. Live counting is paused.'; tone = 'info'
    } else if (camState === 'offline') {
      note = 'Camera is OFFLINE. Live counts will show again when it reconnects.'
      tone = 'info'
    } else if (high) {
      note = `Overcrowding alert: ${visitors} people inside (limit ${d.alert_at}). IN: ${peopleIn} | OUT: ${peopleOut}`
      tone = 'warn'
    } else {
      note = `Live camera: ${visitors} people inside. IN: ${peopleIn} | OUT: ${peopleOut}`
      tone = 'info'
    }
  } else {
    note = d.sample_note
    tone = high ? 'warn' : level === 'med' ? 'info' : 'ok'
  }

  return {
    ...d, live, visitors, cap, level, high,
    color: live && camState !== 'online' ? INACTIVE_COLOR : LEVEL_COLOR[level],
    peopleIn, peopleOut, updatedAt, camTotal, camOnline, camState, note, tone,
    trend: live ? (trend?.values || [0, 0, 0, 0, 0, 0, 0]) : (d.sample_trend || [0, 0, 0, 0, 0, 0, 0]),
    trendLabels: live ? (trend?.labels || null) : null
  }
}
