// End-to-end check of the API against a throwaway database: node test/selftest.mjs
import assert from 'node:assert/strict'
import { rmSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'

const dir = mkdtempSync(tmpdir() + '/family-')
process.env.DATABASE_URL = `file:${dir}/t.db`
process.env.FAMILY_PASSWORD = 'pw'
process.env.FAMILY_NAMES = 'A,B'
process.env.FAMILY_LABELS = 'Kid,,Pals'
const { app } = await import('../server/app.js')

let cookie = ''
async function call(method, path, body) {
  const r = await app.request('/api' + path, { method, headers: { cookie, ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) })
  const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0]
  return { status: r.status, data: await r.json() }
}

assert.deepEqual((await call('GET', '/names')).data, ['A', 'B'])
assert.equal((await call('GET', '/events?from=2026-12-01&to=2026-12-31')).status, 401)
assert.equal((await call('POST', '/login', { user: 1, password: 'nope' })).status, 401)
assert.equal((await call('POST', '/login', { user: 1, password: 'pw' })).status, 200)
assert.deepEqual((await call('GET', '/me')).data, { me: 1, names: ['A', 'B'], labels: { baby: 'Kid', friends: 'Pals' } })

// forged cookie is rejected
const real = cookie; cookie = real.replace(/^fam=1/, 'fam=0')
assert.equal((await call('GET', '/me')).status, 401); cookie = real

// events
assert.equal((await call('POST', '/events', { title: 'x', day: '2026-12-25', category: 'work' })).status, 400)
const ev = (await call('POST', '/events', { title: 'Baby check-up', day: '2026-12-25', time: '10:30', category: 'baby' })).data
assert.equal(ev.by, 1)
await call('POST', '/events', { title: 'Wedding', day: '2026-12-24', category: 'family' })
let list = (await call('GET', '/events?from=2026-12-01&to=2026-12-31')).data
assert.deepEqual(list.map(e => e.title), ['Wedding', 'Baby check-up'])
assert.equal((await call('PUT', `/events/${ev.id}`, { ...ev, title: 'Check-up', category: 'baby' })).data.title, 'Check-up')
await call('DELETE', `/events/${ev.id}`)
assert.equal((await call('GET', '/events?from=2026-12-01&to=2026-12-31')).data.length, 1)

// daily task: ticked only for that day
const d = (await call('POST', '/tasks', { title: 'Wash bottles', kind: 'daily' })).data
await call('POST', `/tasks/${d.id}/toggle`, { day: '2026-12-20', done: true })
const t20 = (await call('GET', '/tasks?day=2026-12-20')).data.find(t => t.id === d.id)
const t21 = (await call('GET', '/tasks?day=2026-12-21')).data.find(t => t.id === d.id)
assert.equal(t20.checked_by, 1); assert.equal(t21.checked_by, null)

// one-time task: done for good, hidden after a week
const o = (await call('POST', '/tasks', { title: 'Wash bed cover', kind: 'once' })).data
await call('POST', `/tasks/${o.id}/toggle`, { day: '2026-12-20', done: true })
assert.equal((await call('GET', '/tasks?day=2026-12-22')).data.find(t => t.id === o.id).done_at, '2026-12-20')
assert.equal((await call('GET', '/tasks?day=2027-01-10')).data.find(t => t.id === o.id), undefined)
await call('POST', `/tasks/${o.id}/toggle`, { done: false })
assert.equal((await call('GET', '/tasks?day=2027-01-10')).data.find(t => t.id === o.id).done_at, null)

// shopping item: bought stays listed for a month, then can be re-added
const sh = (await call('POST', '/tasks', { title: 'Fresh milk', kind: 'shop' })).data
await call('POST', `/tasks/${sh.id}/toggle`, { day: '2026-12-20', done: true })
assert.equal((await call('GET', '/tasks?day=2027-01-10')).data.find(t => t.id === sh.id).done_at, '2026-12-20')
assert.equal((await call('GET', '/tasks?day=2027-02-10')).data.find(t => t.id === sh.id), undefined)

// due dates: only on to-dos, editable, validated
const due = (await call('POST', '/tasks', { title: 'Renew road tax', kind: 'once', due: '2026-12-31' })).data
assert.equal(due.due, '2026-12-31')
assert.equal((await call('POST', '/tasks', { title: 'x', kind: 'once', due: 'soon' })).status, 400)
assert.equal((await call('POST', '/tasks', { title: 'Milk', kind: 'shop', due: '2026-12-31' })).data.due, null)
assert.equal((await call('PUT', `/tasks/${due.id}`, { title: 'Road tax', due: null })).data.due, null)
assert.equal((await call('PUT', `/tasks/${due.id}`, { title: 'Road tax', due: '2027-01-05' })).data.title, 'Road tax')

// routines: repeat saved and validated, defaults to daily
assert.equal(d.repeat, 'daily')
const wk = (await call('POST', '/tasks', { title: 'Laundry', kind: 'daily', repeat: 'weekly:0,3' })).data
assert.equal(wk.repeat, 'weekly:0,3')
assert.equal((await call('POST', '/tasks', { title: 'x', kind: 'daily', repeat: 'weekly:9' })).status, 400)
assert.equal((await call('PUT', `/tasks/${wk.id}`, { title: 'Laundry', repeat: 'monthly:31' })).data.repeat, 'monthly:31')
assert.equal((await call('POST', '/tasks', { title: 'Eggs', kind: 'shop', repeat: 'daily' })).data.repeat, null)

await call('DELETE', `/tasks/${d.id}`)
assert.equal((await call('GET', '/tasks?day=2026-12-20')).data.some(t => t.id === d.id), false)

// work cards: per person, status moves, validation
const w = (await call('POST', '/work', { owner: 0, title: 'Prepare slides', due: '2026-12-22' })).data
assert.equal(w.status, 'todo'); assert.equal(w.by, 1)
assert.equal((await call('POST', '/work', { owner: 5, title: 'x' })).status, 400)
assert.equal((await call('PUT', `/work/${w.id}`, { ...w, status: 'doing' })).data.status, 'doing')
assert.equal((await call('PUT', `/work/${w.id}`, { ...w, status: 'blocked' })).status, 400)
assert.equal((await call('GET', '/work?owner=0')).data.length, 1)
assert.equal((await call('GET', '/work?owner=1')).data.length, 0)
await call('DELETE', `/work/${w.id}`)
assert.equal((await call('GET', '/work?owner=0')).data.length, 0)

rmSync(dir, { recursive: true, force: true })
console.log('selftest ok')
