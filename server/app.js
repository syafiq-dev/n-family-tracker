// The whole API. Runs on the Pi (server.js) and on Vercel (api/index.js) unchanged.
import { Hono } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { createClient } from '@libsql/client'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

const PASSWORD = process.env.FAMILY_PASSWORD || ''
const SECRET = process.env.SESSION_SECRET || 'family:' + PASSWORD // set SESSION_SECRET to log everyone out
const NAMES = (process.env.FAMILY_NAMES || 'Me,Wife').split(',').map(s => s.trim()).slice(0, 2)
const CATEGORIES = ['baby', 'family', 'friends', 'work']
// display names for the categories, kept in .env so personal names stay out of the public repo
const LABELS = Object.fromEntries((process.env.FAMILY_LABELS || '').split(',').map((l, i) => [CATEGORIES[i], l.trim()]).filter(([k, l]) => k && l))
const DAY = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^\d{2}:\d{2}$/
const SESSION_DAYS = 90

// Pi: a local SQLite file. Vercel: Turso (DATABASE_URL=libsql://..., DATABASE_AUTH_TOKEN=...).
const DB_URL = process.env.DATABASE_URL || 'file:data/family.db'
if (DB_URL.startsWith('file:')) mkdirSync(dirname(DB_URL.slice(5)), { recursive: true })
export const db = createClient({
  url: DB_URL,
  authToken: process.env.DATABASE_AUTH_TOKEN,
})

let ready
const migrate = () => (ready ??= db.batch([
  `CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, title TEXT NOT NULL, day TEXT NOT NULL, time TEXT,
     category TEXT NOT NULL, note TEXT, by INTEGER NOT NULL, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE INDEX IF NOT EXISTS events_day ON events(day)`,
  `CREATE TABLE IF NOT EXISTS tasks (id INTEGER PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL,
     done_at TEXT, done_by INTEGER, by INTEGER NOT NULL, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS work (id INTEGER PRIMARY KEY, owner INTEGER NOT NULL, title TEXT NOT NULL, note TEXT,
     status TEXT NOT NULL DEFAULT 'todo', due TEXT, by INTEGER NOT NULL,
     created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS checks (task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
     day TEXT NOT NULL, by INTEGER NOT NULL, PRIMARY KEY (task_id, day))`,
], 'write').then(async () => { // v2: optional due date on one-time tasks
  const cols = (await db.execute('PRAGMA table_info(tasks)')).rows.map(r => r.name)
  if (!cols.includes('due')) await db.execute('ALTER TABLE tasks ADD COLUMN due TEXT')
  if (!cols.includes('repeat')) await db.execute('ALTER TABLE tasks ADD COLUMN repeat TEXT') // v3: routines; NULL = every day
  const ecols = (await db.execute('PRAGMA table_info(events)')).rows.map(r => r.name)
  if (!ecols.includes('end')) await db.execute('ALTER TABLE events ADD COLUMN "end" TEXT') // v4: optional end time
  if (!ecols.includes('yearly')) await db.execute('ALTER TABLE events ADD COLUMN yearly INTEGER NOT NULL DEFAULT 0') // v5: birthdays etc.
}).catch(e => { ready = null; throw e }))

const sign = v => createHmac('sha256', SECRET).update(v).digest('hex')
const token = user => { const p = `${user}.${Date.now() + SESSION_DAYS * 864e5}`; return `${p}.${sign(p)}` }
function whoIs(c) {
  const [user, exp, sig] = (getCookie(c, 'fam') || '').split('.')
  if (!sig || !['0', '1'].includes(user) || +exp < Date.now()) return null
  const good = Buffer.from(sign(`${user}.${exp}`)), got = Buffer.from(sig)
  return good.length === got.length && timingSafeEqual(good, got) ? +user : null
}
const sameText = (a, b) => { a = Buffer.from(a); b = Buffer.from(b); return a.length === b.length && timingSafeEqual(a, b) }
const text = (v, max) => typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null
const rows = r => r.rows.map(x => ({ ...x }))

export const app = new Hono().basePath('/api')

app.onError((e, c) => { console.error(e); return c.json({ error: 'server error' }, 500) })
app.use(async (c, next) => { await migrate(); await next() })

app.get('/names', c => c.json(NAMES))

app.post('/login', async c => {
  const { password, user } = await c.req.json().catch(() => ({}))
  if (!PASSWORD) return c.json({ error: 'FAMILY_PASSWORD is not set on the server' }, 500)
  if (![0, 1].includes(user) || typeof password !== 'string' || !sameText(password, PASSWORD)) {
    await new Promise(r => setTimeout(r, 1000)) // slows down guessing
    return c.json({ error: 'wrong password' }, 401)
  }
  setCookie(c, 'fam', token(user), { httpOnly: true, sameSite: 'Lax', path: '/', maxAge: SESSION_DAYS * 86400,
    secure: new URL(c.req.url).protocol === 'https:' || c.req.header('x-forwarded-proto') === 'https' })
  return c.json({ ok: true })
})

app.post('/logout', c => { deleteCookie(c, 'fam', { path: '/' }); return c.json({ ok: true }) })

// MCP connector for the Work board (own token auth, see mcp() at the bottom)
app.all('/mcp', c => mcp(c))

// everything below needs a login
app.use(async (c, next) => {
  const me = whoIs(c)
  if (me === null) return c.json({ error: 'login' }, 401)
  c.set('me', me)
  await next()
})

app.get('/me', c => c.json({ me: c.get('me'), names: NAMES, labels: LABELS }))

// ---- calendar ----
app.get('/events', async c => {
  const { from, to } = c.req.query()
  if (!DAY.test(from || '') || !DAY.test(to || '')) return c.json({ error: 'from/to must be YYYY-MM-DD' }, 400)
  const found = rows(await db.execute({ sql: 'SELECT * FROM events WHERE day BETWEEN ? AND ? OR (yearly = 1 AND day < ?)', args: [from, to, from] }))
  // a yearly event shows on the same date in every year of the range (from its first year on)
  const years = Array.from({ length: to.slice(0, 4) - from.slice(0, 4) + 1 }, (_, i) => +from.slice(0, 4) + i)
  // "first" keeps the real date, so editing a later year's copy doesn't move the event
  const all = found.flatMap(e => e.yearly ? years.map(y => ({ ...e, first: e.day, day: y + (e.day.endsWith('-02-29') && y % 4 ? '-02-28' : e.day.slice(4)) })).filter(x => x.day >= e.day) : [e])
  return c.json(all.filter(e => e.day >= from && e.day <= to).sort((a, b) => (a.day + (a.time || '')).localeCompare(b.day + (b.time || ''))))
})

function eventFrom(b) {
  const e = { title: text(b.title, 200), day: b.day, time: b.time || null, end: (b.time && b.end) || null, yearly: b.yearly ? 1 : 0, category: b.category, note: b.note ? text(b.note, 2000) : null }
  if (!e.title || !DAY.test(e.day || '') || (e.time && !TIME.test(e.time)) || !CATEGORIES.includes(e.category)) return null
  if (e.end && !(TIME.test(e.end) && e.end > e.time)) return null // end must be after start, same day
  return e
}

app.post('/events', async c => {
  const e = eventFrom(await c.req.json().catch(() => ({})))
  if (!e) return c.json({ error: 'need a title, a date and a category; end time must be after the start' }, 400)
  const r = await db.execute({ sql: 'INSERT INTO events (title, day, time, "end", yearly, category, note, by) VALUES (?,?,?,?,?,?,?,?) RETURNING *',
    args: [e.title, e.day, e.time, e.end, e.yearly, e.category, e.note, c.get('me')] })
  return c.json(rows(r)[0])
})

app.put('/events/:id', async c => {
  const e = eventFrom(await c.req.json().catch(() => ({})))
  if (!e) return c.json({ error: 'need a title, a date and a category; end time must be after the start' }, 400)
  const r = await db.execute({ sql: 'UPDATE events SET title=?, day=?, time=?, "end"=?, yearly=?, category=?, note=? WHERE id=? RETURNING *',
    args: [e.title, e.day, e.time, e.end, e.yearly, e.category, e.note, c.req.param('id')] })
  return r.rows.length ? c.json(rows(r)[0]) : c.json({ error: 'not found' }, 404)
})

app.delete('/events/:id', async c => {
  await db.execute({ sql: 'DELETE FROM events WHERE id=?', args: [c.req.param('id')] })
  return c.json({ ok: true })
})

// ---- tasks ----
// "day" comes from the phone so the daily list resets at the family's local midnight, not the server's.
app.get('/tasks', async c => {
  const day = c.req.query('day')
  if (!DAY.test(day || '')) return c.json({ error: 'day must be YYYY-MM-DD' }, 400)
  const r = await db.execute({ sql: `SELECT t.*, ch.by AS checked_by FROM tasks t
      LEFT JOIN checks ch ON ch.task_id = t.id AND ch.day = ?
      WHERE t.kind = 'daily' OR t.done_at IS NULL
        OR t.done_at >= date(?, CASE t.kind WHEN 'shop' THEN '-30 days' ELSE '-7 days' END) -- bought items stay a month for one-tap re-adding
      ORDER BY t.done_at IS NOT NULL, t.done_at DESC, t.id`, args: [day, day] })
  return c.json(rows(r))
})

// routines repeat: 'daily', 'weekly:0,3' (0 = Sunday, like JS getDay) or 'monthly:15'
const REPEAT = /^(daily|weekly:[0-6](,[0-6]){0,6}|monthly:([1-9]|[12]\d|3[01]))$/
const repeatOf = b => b.kind !== 'daily' ? null : !b.repeat ? 'daily' : REPEAT.test(b.repeat) ? b.repeat : undefined
const dueOf = b => b.kind === 'once' && b.due ? (DAY.test(b.due) ? b.due : undefined) : null // undefined = bad date

app.post('/tasks', async c => {
  const b = await c.req.json().catch(() => ({}))
  const title = text(b.title, 200), due = dueOf(b), repeat = repeatOf(b)
  if (!title || !['daily', 'once', 'shop'].includes(b.kind) || due === undefined || repeat === undefined) return c.json({ error: 'need a title and a type' }, 400)
  const r = await db.execute({ sql: 'INSERT INTO tasks (title, kind, due, repeat, by) VALUES (?,?,?,?,?) RETURNING *', args: [title, b.kind, due, repeat, c.get('me')] })
  return c.json(rows(r)[0])
})

// rename, or change a to-do's due date / a routine's repeat
app.put('/tasks/:id', async c => {
  const b = await c.req.json().catch(() => ({}))
  const t = (await db.execute({ sql: 'SELECT kind FROM tasks WHERE id=?', args: [c.req.param('id')] })).rows[0]
  if (!t) return c.json({ error: 'not found' }, 404)
  const title = text(b.title, 200), due = dueOf({ ...b, kind: t.kind }), repeat = repeatOf({ ...b, kind: t.kind })
  if (!title || due === undefined || repeat === undefined) return c.json({ error: 'need a title' }, 400)
  const r = await db.execute({ sql: 'UPDATE tasks SET title=?, due=?, repeat=? WHERE id=? RETURNING *', args: [title, due, repeat, c.req.param('id')] })
  return c.json(rows(r)[0])
})

// tick or untick: daily tasks are ticked for one day, one-time tasks and shopping items for good
app.post('/tasks/:id/toggle', async c => {
  const { day, done } = await c.req.json().catch(() => ({}))
  const id = c.req.param('id'), me = c.get('me')
  const t = (await db.execute({ sql: 'SELECT kind FROM tasks WHERE id=?', args: [id] })).rows[0]
  if (!t) return c.json({ error: 'not found' }, 404)
  if (t.kind === 'daily') {
    if (!DAY.test(day || '')) return c.json({ error: 'day must be YYYY-MM-DD' }, 400)
    await db.execute(done
      ? { sql: 'INSERT OR IGNORE INTO checks (task_id, day, by) VALUES (?,?,?)', args: [id, day, me] }
      : { sql: 'DELETE FROM checks WHERE task_id=? AND day=?', args: [id, day] })
  } else {
    await db.execute(done
      ? { sql: 'UPDATE tasks SET done_at=?, done_by=? WHERE id=?', args: [DAY.test(day || '') ? day : new Date().toISOString().slice(0, 10), me, id] }
      : { sql: 'UPDATE tasks SET done_at=NULL, done_by=NULL WHERE id=?', args: [id] })
  }
  return c.json({ ok: true })
})

app.delete('/tasks/:id', async c => {
  const id = c.req.param('id')
  await db.batch([{ sql: 'DELETE FROM checks WHERE task_id=?', args: [id] }, { sql: 'DELETE FROM tasks WHERE id=?', args: [id] }], 'write')
  return c.json({ ok: true })
})

// ---- work: a simple Jira-style card list per person ----
const STATUS = ['todo', 'doing', 'done']
function cardFrom(b) {
  const c = { title: text(b.title, 200), note: b.note ? text(b.note, 4000) : null, status: b.status || 'todo', due: b.due || null }
  if (!c.title || !STATUS.includes(c.status) || (c.due && !DAY.test(c.due))) return null
  return c
}

// done cards older than 14 days drop off the board
app.get('/work', async c => {
  const owner = c.req.query('owner')
  if (!['0', '1'].includes(owner)) return c.json({ error: 'owner must be 0 or 1' }, 400)
  return c.json(rows(await db.execute({ sql: `SELECT * FROM work WHERE owner = ? AND (status != 'done' OR updated >= datetime('now', '-14 days'))
    ORDER BY CASE status WHEN 'doing' THEN 0 WHEN 'todo' THEN 1 ELSE 2 END, due IS NULL, due, id DESC`, args: [owner] })))
})

app.post('/work', async c => {
  const b = await c.req.json().catch(() => ({}))
  const card = cardFrom(b)
  if (!card || ![0, 1].includes(b.owner)) return c.json({ error: 'need a title' }, 400)
  const r = await db.execute({ sql: 'INSERT INTO work (owner, title, note, status, due, by) VALUES (?,?,?,?,?,?) RETURNING *',
    args: [b.owner, card.title, card.note, card.status, card.due, c.get('me')] })
  return c.json(rows(r)[0])
})

app.put('/work/:id', async c => {
  const card = cardFrom(await c.req.json().catch(() => ({})))
  if (!card) return c.json({ error: 'need a title' }, 400)
  const r = await db.execute({ sql: "UPDATE work SET title=?, note=?, status=?, due=?, updated=datetime('now') WHERE id=? RETURNING *",
    args: [card.title, card.note, card.status, card.due, c.req.param('id')] })
  return r.rows.length ? c.json(rows(r)[0]) : c.json({ error: 'not found' }, 404)
})

app.delete('/work/:id', async c => {
  await db.execute({ sql: 'DELETE FROM work WHERE id=?', args: [c.req.param('id')] })
  return c.json({ ok: true })
})

// ---- MCP: lets Claude Code (or any MCP client) manage one person's Work cards ----
// Streamable HTTP, stateless JSON responses. Auth: "Authorization: Bearer $WORK_API_TOKEN".
const MCP_TOKEN = process.env.WORK_API_TOKEN || ''
const MCP_OWNER = process.env.WORK_API_OWNER === '1' ? 1 : 0
const cardShape = { title: { type: 'string' }, note: { type: 'string', description: 'Details, markdown ok' },
  status: { type: 'string', enum: STATUS }, due: { type: 'string', description: 'YYYY-MM-DD, or empty to clear' } }
const TOOLS = [
  { name: 'list_work_cards', description: "List cards on the user's personal work board (To do / Doing / Done; done cards from the last 14 days).",
    inputSchema: { type: 'object', properties: { status: { type: 'string', enum: STATUS } } } },
  { name: 'create_work_card', description: 'Add a card to the work board. Status defaults to todo.',
    inputSchema: { type: 'object', properties: cardShape, required: ['title'] } },
  { name: 'update_work_card', description: 'Change a card: move it (status), rename it, edit the note or due date. Only the fields given change.',
    inputSchema: { type: 'object', properties: { id: { type: 'integer' }, ...cardShape }, required: ['id'] } },
  { name: 'delete_work_card', description: 'Delete a card for good.',
    inputSchema: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] } },
]

async function callTool(name, a = {}) {
  const own = async id => (await db.execute({ sql: 'SELECT * FROM work WHERE id=? AND owner=?', args: [id, MCP_OWNER] })).rows[0]
  if (name === 'list_work_cards') {
    const r = await db.execute({ sql: `SELECT id, title, note, status, due, updated FROM work WHERE owner = ? AND (status != 'done' OR updated >= datetime('now', '-14 days'))
      ${STATUS.includes(a.status) ? 'AND status = ?' : ''} ORDER BY CASE status WHEN 'doing' THEN 0 WHEN 'todo' THEN 1 ELSE 2 END, due IS NULL, due, id DESC`,
      args: STATUS.includes(a.status) ? [MCP_OWNER, a.status] : [MCP_OWNER] })
    return rows(r)
  }
  if (name === 'create_work_card') {
    const card = cardFrom(a)
    if (!card) throw new Error('need a title; status must be todo/doing/done; due must be YYYY-MM-DD')
    return rows(await db.execute({ sql: 'INSERT INTO work (owner, title, note, status, due, by) VALUES (?,?,?,?,?,?) RETURNING *',
      args: [MCP_OWNER, card.title, card.note, card.status, card.due, MCP_OWNER] }))[0]
  }
  if (name === 'update_work_card' || name === 'delete_work_card') {
    const old = await own(a.id)
    if (!old) throw new Error(`no card ${a.id} on this board`)
    if (name === 'delete_work_card') { await db.execute({ sql: 'DELETE FROM work WHERE id=?', args: [a.id] }); return { deleted: a.id } }
    const card = cardFrom({ ...old, ...a, due: a.due === '' ? null : a.due ?? old.due })
    if (!card) throw new Error('bad value: status must be todo/doing/done; due must be YYYY-MM-DD')
    return rows(await db.execute({ sql: "UPDATE work SET title=?, note=?, status=?, due=?, updated=datetime('now') WHERE id=? RETURNING *",
      args: [card.title, card.note, card.status, card.due, a.id] }))[0]
  }
  throw new Error(`unknown tool ${name}`)
}

async function mcp(c) {
  if (c.req.header('cf-connecting-ip')) return c.json({ error: 'not found' }, 404) // via Cloudflare tunnel = public: keep MCP Tailscale/LAN-only
  const auth = c.req.header('authorization') || ''
  if (!MCP_TOKEN || !sameText(auth, `Bearer ${MCP_TOKEN}`)) return c.json({ error: 'unauthorized' }, 401)
  if (c.req.method !== 'POST') return c.body(null, 405) // stateless: no server-sent stream
  const msg = await c.req.json().catch(() => null)
  if (!msg || Array.isArray(msg)) return c.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }, 400)
  if (msg.id === undefined) return c.body(null, 202) // notification
  const reply = result => c.json({ jsonrpc: '2.0', id: msg.id, result })
  switch (msg.method) {
    case 'initialize': return reply({ protocolVersion: msg.params?.protocolVersion || '2025-06-18',
      capabilities: { tools: {} }, serverInfo: { name: 'family-work', version: '1.0.0' },
      instructions: `Personal work board of ${NAMES[MCP_OWNER]}. Cards have status todo, doing or done.` })
    case 'ping': return reply({})
    case 'tools/list': return reply({ tools: TOOLS })
    case 'tools/call':
      try { return reply({ content: [{ type: 'text', text: JSON.stringify(await callTool(msg.params?.name, msg.params?.arguments)) }] }) }
      catch (e) { return reply({ content: [{ type: 'text', text: e.message }], isError: true }) }
    default: return c.json({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'method not found' } })
  }
}
