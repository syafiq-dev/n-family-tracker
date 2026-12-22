// End-to-end check of the API against a throwaway database: node test/selftest.mjs
import assert from 'node:assert/strict'
import { rmSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'

const dir = mkdtempSync(tmpdir() + '/family-')
process.env.DATABASE_URL = `file:${dir}/t.db`
process.env.FAMILY_PASSWORD = 'pw'
process.env.FAMILY_NAMES = 'A,B'
process.env.FAMILY_LABELS = 'Kid,,Pals'
process.env.WORK_API_TOKEN = 'tok'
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
assert.equal((await call('POST', '/events', { title: 'x', day: '2026-12-25', category: 'nope' })).status, 400)
const ev = (await call('POST', '/events', { title: 'Baby check-up', day: '2026-12-25', time: '10:30', category: 'baby' })).data
assert.equal(ev.by, 1)
await call('POST', '/events', { title: 'Wedding', day: '2026-12-24', category: 'family' })
let list = (await call('GET', '/events?from=2026-12-01&to=2026-12-31')).data
assert.deepEqual(list.map(e => e.title), ['Wedding', 'Baby check-up'])
assert.equal((await call('PUT', `/events/${ev.id}`, { ...ev, title: 'Check-up', category: 'baby' })).data.title, 'Check-up')
await call('DELETE', `/events/${ev.id}`)
assert.equal((await call('GET', '/events?from=2026-12-01&to=2026-12-31')).data.length, 1)

// yearly events repeat on the same date, from their first year on
const bd = (await call('POST', '/events', { title: 'Birthday', day: '2026-12-28', category: 'family', yearly: true })).data
assert.equal(bd.yearly, 1)
assert.deepEqual((await call('GET', '/events?from=2027-12-01&to=2028-01-10')).data.map(e => [e.title, e.day]), [['Birthday', '2027-12-28']])
assert.equal((await call('GET', '/events?from=2025-12-01&to=2025-12-31')).data.length, 0)
assert.equal((await call('GET', '/events?from=2026-12-01&to=2029-01-10')).data.filter(e => e.title === 'Birthday').length, 3) // middle year too
assert.equal((await call('GET', '/events?from=2027-12-01&to=2027-12-31')).data[0].first, '2026-12-28')
await call('DELETE', `/events/${bd.id}`)
const leap = (await call('POST', '/events', { title: 'Leap', day: '2028-02-29', category: 'family', yearly: true })).data
assert.equal((await call('GET', '/events?from=2029-02-01&to=2029-03-10')).data[0].day, '2029-02-28')
await call('DELETE', `/events/${leap.id}`)

// end time: optional, needs a start, must be after it
assert.equal((await call('POST', '/events', { title: 'Lunch', day: '2026-12-26', time: '12:00', end: '13:30', category: 'friends' })).data.end, '13:30')
assert.equal((await call('POST', '/events', { title: 'x', day: '2026-12-26', time: '12:00', end: '11:00', category: 'friends' })).status, 400)
assert.equal((await call('POST', '/events', { title: 'All day', day: '2026-12-26', end: '13:00', category: 'friends' })).data.end, null)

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

// MCP connector: token auth, tools scoped to owner 0
async function rpc(method, params, token = 'tok') {
  const r = await app.request('/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })
  return r.status === 200 ? (await r.json()).result : r.status
}
const tool = async (name, args) => { const r = await rpc('tools/call', { name, arguments: args }); return r.isError ? r : JSON.parse(r.content[0].text) }
assert.equal(await rpc('ping', {}, ''), 401)
assert.equal(await rpc('ping', {}, 'wrong'), 401)
assert.equal((await app.request('/api/mcp', { method: 'POST', headers: { authorization: 'Bearer tok', 'cf-connecting-ip': '1.2.3.4' }, body: '{}' })).status, 404)
assert.equal((await rpc('initialize', { protocolVersion: '2025-06-18' })).serverInfo.name, 'family-work')
assert.deepEqual((await rpc('tools/list')).tools.map(t => t.name), ['list_work_cards', 'create_work_card', 'update_work_card', 'delete_work_card'])
const mc = await tool('create_work_card', { title: 'From Claude', due: '2026-12-30' })
assert.equal(mc.owner, 0); assert.equal(mc.status, 'todo')
assert.equal((await tool('update_work_card', { id: mc.id, status: 'doing' })).status, 'doing')
assert.equal((await tool('update_work_card', { id: mc.id, due: '' })).due, null)
assert.equal((await tool('update_work_card', { id: mc.id, status: 'nope' })).isError, true)
const theirs = (await call('POST', '/work', { owner: 1, title: 'Wife card' })).data
assert.equal((await tool('update_work_card', { id: theirs.id, status: 'done' })).isError, true)
assert.equal((await tool('delete_work_card', { id: theirs.id })).isError, true)
assert.deepEqual((await tool('list_work_cards', {})).map(c => c.title), ['From Claude'])
assert.equal((await call('GET', '/work?owner=0')).data[0].title, 'From Claude')
await tool('delete_work_card', { id: mc.id })
assert.equal((await tool('list_work_cards', {})).length, 0)

rmSync(dir, { recursive: true, force: true })
console.log('selftest ok')
