export class LoginNeeded extends Error {}

export async function api(path, { method = 'GET', body } = {}) {
  const r = await fetch('/api' + path, {
    method, credentials: 'same-origin',
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await r.json().catch(() => ({}))
  if (r.status === 401 && data.error === 'login') throw new LoginNeeded()
  if (!r.ok) throw new Error(data.error || `error ${r.status}`)
  return data
}

// dates as YYYY-MM-DD in the phone's own time zone
export const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const parseDay = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d) }
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)

// labels can be overridden per install with FAMILY_LABELS in .env (see App)
export const CATS = {
  baby: { label: 'Baby', color: '#ff50a2' },
  family: { label: 'Family', color: '#9bd719' },
  friends: { label: 'Friends', color: '#4360d4' },
  work: { label: 'Work', color: '#888' },
  holiday: { label: 'Holiday', color: '#ff3b30' }, // from public/holidays-my.json, not saved in the app
}
