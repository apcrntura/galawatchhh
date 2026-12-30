// Turns a destination row + live count rows into everything the dashboard shows.
export const LEVEL_COLOR = { high: '#c0362c', med: '#b86e00', low: '#1f7a45' }
export const INACTIVE_COLOR = '#94a3b8'   // gray pin for a live camera that is offline or in maintenance
// The camera script sends a heartbeat every 5 seconds. No heartbeat for this long = OFFLINE.
export const FRESH_MS = 30000

// One physical camera -> what the panel shows for it.
// state: maintenance (admin switch, always wins) / online (script running + recent heartbeat) / offline.
// Counts are shown only while online; offline or maintenance shows 0 (the history stays in the database).
function deriveFeed(f, cameras, settings, now) {
  const cam = cameras.find(c => c.id === f.camera_ref)
  const ts = f.updated_at ? new Date(f.updated_at).getTime() : NaN
  const fresh = Number.isFinite(ts) && now - ts < FRESH_MS
  const state = cam?.status === 'Maintenance' ? 'maintenance' : (fresh && f.is_online) ? 'online' : 'offline'
  const on = state === 'online'
  const inside = on ? (f.current_inside || 0) : 0
  const cap = on && f.capacity ? Math.min(100, Math.round((inside / f.capacity) * 100)) : 0
  const level = cap > settings.high ? 'high' : cap > settings.medium ? 'med' : 'low'
  return {
    id: f.id, name: cam?.name || f.id, kind: f.kind, countMode: f.count_mode, state,
    inside, peopleIn: on ? (f.session_in || 0) : 0, peopleOut: on ? (f.session_out || 0) : 0,
    capacity: f.capacity || null, cap, color: on ? LEVEL_COLOR[level] : INACTIVE_COLOR,
    updatedAt: f.updated_at || null
  }
}

export function derive(d, row, settings, trend, cameras, now, feeds = []) {
  const live = !!d.is_live
  const myFeeds = live ? feeds.filter(f => f.destination_id === d.id) : []
  const useFeeds = myFeeds.length > 0     // new multi-camera mode; otherwise the single camera_counts row is used as before
  let visitors, cap, peopleIn = null, peopleOut = null, updatedAt = null
  let cameraList = []

  const cams = cameras.filter(c => c.destination_id === d.id)
  let camState = null, camOnline, camTotal

  if (live && useFeeds) {
    cameraList = myFeeds.map(f => deriveFeed(f, cameras, settings, now))
      .sort((a, b) => (a.kind === 'entrance' ? 0 : 1) - (b.kind === 'entrance' ? 0 : 1) || a.name.localeCompare(b.name))
    const on = cameraList.filter(c => c.state === 'online')
    visitors = on.reduce((s, c) => s + c.inside, 0)
    peopleIn = on.reduce((s, c) => s + c.peopleIn, 0)
    peopleOut = on.reduce((s, c) => s + c.peopleOut, 0)
    const stamps = cameraList.map(c => (c.updatedAt ? new Date(c.updatedAt).getTime() : NaN)).filter(Number.isFinite)
    updatedAt = stamps.length ? new Date(Math.max(...stamps)).toISOString() : null
    cap = d.capacity ? Math.min(100, Math.round((visitors / d.capacity) * 100)) : 0
    camOnline = on.length
    camTotal = cameraList.length
    camState = on.length ? 'online' : cameraList.every(c => c.state === 'maintenance') ? 'maintenance' : 'offline'
  } else if (live) {
    visitors = row?.current_inside ?? 0
    // The dashboard shows this camera session's IN/OUT (starts at 0, resets when the camera goes offline).
    // The full-day totals stay in people_in / people_out for the history and reports.
    peopleIn = row?.session_in ?? row?.people_in ?? 0
    peopleOut = row?.session_out ?? row?.people_out ?? 0
    updatedAt = row?.updated_at ?? null
    cap = d.capacity ? Math.min(100, Math.round((visitors / d.capacity) * 100)) : 0
    // Automatic status: maintenance (admin, always wins) / online (script running AND recent heartbeat) / offline
    const ts = updatedAt ? new Date(updatedAt).getTime() : NaN
    const fresh = Number.isFinite(ts) && now - ts < FRESH_MS
    const inMaintenance = cams.some(c => c.status === 'Maintenance')
    camState = inMaintenance ? 'maintenance' : (fresh && row?.is_online !== false) ? 'online' : 'offline'
    camTotal = Math.max(cams.length, 1)
    camOnline = camState === 'online' ? 1 : 0
  } else {
    visitors = d.sample_visitors || 0
    cap = d.sample_cap || 0
    camTotal = cams.length
    camOnline = cams.filter(c => c.status === 'Active').length
  }

  // A location with no working camera cannot raise a crowd warning (its last count is stale)
  const overLimit = live && d.alert_at != null ? visitors >= d.alert_at : cap > settings.high
  const high = live ? (camState === 'online' && overLimit) : overLimit
  // Counts are shown only while a camera is online. Otherwise 0.
  // (Today's totals are NOT deleted from the database; they come back when the camera reconnects.)
  if (live && camState !== 'online') { visitors = 0; peopleIn = 0; peopleOut = 0; cap = 0 }
  const level = high ? 'high' : cap > settings.medium ? 'med' : 'low'

  let note, tone
  if (live) {
    if (!useFeeds && !row) { note = 'Waiting for live camera data.'; tone = 'info' }
    else if (camState === 'maintenance') {
      note = useFeeds ? 'All cameras here are under maintenance. Live counting is paused.'
                      : 'This camera is under maintenance. Live counting is paused.'
      tone = 'info'
    } else if (camState === 'offline') {
      note = useFeeds ? 'All cameras are OFFLINE. Live counts will show again when one reconnects.'
                      : 'Camera is OFFLINE. Live counts will show again when it reconnects.'
      tone = 'info'
    } else if (useFeeds) {
      const busiest = [...cameraList].filter(c => c.state === 'online').sort((a, b) => b.inside - a.inside)[0]
      const where = busiest && busiest.inside > 0 ? ` Busiest: ${busiest.name} (${busiest.inside}).` : ''
      const partial = camOnline < camTotal ? ` ${camOnline} of ${camTotal} cameras online.` : ''
      if (high) {
        note = `Overcrowding alert: ${visitors} people in view across the cameras (limit ${d.alert_at}).${where}${partial}`
        tone = 'warn'
      } else {
        note = `Live: ${visitors} people in view across ${camOnline} camera${camOnline === 1 ? '' : 's'}.${where}${partial}`
        tone = 'info'
      }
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
    peopleIn, peopleOut, updatedAt, camTotal, camOnline, camState, note, tone, cameraList,
    trend: live ? (trend?.values || [null, null, null, null, null, null, null]) : (d.sample_trend || [0, 0, 0, 0, 0, 0, 0]),
    trendLabels: live ? (trend?.labels || null) : null
  }
}
