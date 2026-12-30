const TZ = 'Asia/Manila'
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date())
export const clockTime = t => new Date(t).toLocaleTimeString('en-US', { timeZone: TZ })
export const stamp = t => (t ? new Date(t).toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Never')
export const dayLabel = day => new Date(day + 'T00:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })
export const num = n => (n == null ? '—' : n.toLocaleString('en-US'))
