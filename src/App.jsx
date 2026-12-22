import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, LoginNeeded, ymd, parseDay, addDays, CATS } from './api.js'

const Icon = ({ d }) => <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>
const I = {
  cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  tasks: 'M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2',
  plus: 'M12 5v14M5 12h14',
  left: 'M15 6l-6 6 6 6', right: 'M9 6l6 6-6 6',
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  check: 'M5 12l5 5 9-10', x: 'M6 6l12 12M18 6L6 18', out: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
}
const WD = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']
const fmtTime = t => new Date(`1970-01-01T${t}`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) // phone's own 12h/24h setting
const fmtDay = s => parseDay(s).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
// routines: 'daily' | 'weekly:1,3' (getDay numbers, 0 = Sunday) | 'monthly:15' (31 = last day of short months)
const WEEK = [[1, 'M'], [2, 'T'], [3, 'W'], [4, 'T'], [5, 'F'], [6, 'S'], [0, 'S']]
const WNAME = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
function repeatsOn(repeat = 'daily', day) {
  const d = parseDay(day), [type, arg] = repeat.split(':')
  if (type === 'weekly') return arg.split(',').map(Number).includes(d.getDay())
  if (type === 'monthly') return d.getDate() === Math.min(+arg, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())
  return true
}
function repeatLabel(repeat = 'daily') {
  const [type, arg] = repeat.split(':')
  if (type === 'weekly') { const ds = arg.split(',').map(Number); return ds.length === 7 ? 'Every day' : 'Every ' + WEEK.filter(([n]) => ds.includes(n)).map(([n]) => WNAME[n]).join(', ') }
  if (type === 'monthly') return `Monthly on the ${arg}${['st', 'nd', 'rd'][((+arg + 90) % 100 - 10) % 10 - 1] || 'th'}`
  return 'Every day'
}

function RepeatPicker({ value, onChange }) {
  const [type, arg = ''] = value.split(':')
  const days = type === 'weekly' ? arg.split(',').map(Number) : []
  const toggleDay = n => { const next = days.includes(n) ? days.filter(x => x !== n) : [...days, n]; onChange(next.length ? 'weekly:' + next.sort().join(',') : 'daily') }
  return <div className="repeat">
    <span className="cap dim">Repeat</span>
    <div className="seg" role="radiogroup" aria-label="Repeat">
      {[['daily', 'Every day'], ['weekly', 'Some days'], ['monthly', 'Monthly']].map(([k, l]) => <button type="button" key={k} role="radio" aria-checked={type === k}
        onClick={() => onChange(k === 'weekly' ? `weekly:${new Date().getDay()}` : k === 'monthly' ? `monthly:${new Date().getDate()}` : 'daily')}>{l}</button>)}
    </div>
    {type === 'weekly' && <div className="days" role="group" aria-label="Days">
      {WEEK.map(([n, l]) => <button type="button" key={n} aria-pressed={days.includes(n)} aria-label={WNAME[n]} onClick={() => toggleDay(n)}>{l}</button>)}
    </div>}
    {type === 'monthly' && <label className="due-in"><span className="dim">Day of the month</span>
      <input type="number" inputMode="numeric" min="1" max="31" value={arg} onChange={e => { const v = Math.max(1, Math.min(31, +e.target.value || 1)); onChange('monthly:' + v) }} /></label>}
  </div>
}

// shortcut: mutates the shared CATS labels once after login; fine while labels only change on restart
const applyLabels = (labels = {}) => Object.entries(labels).forEach(([k, l]) => { if (CATS[k]) CATS[k].label = l })
const Av = ({ who, names, sm }) => <span className={`av u${who}${sm ? ' sm' : ''}`} title={names[who]}>{(names[who] || '?')[0]}</span>

export default function App() {
  const [me, setMe] = useState(undefined) // undefined = loading, null = logged out
  const [names, setNames] = useState(['', ''])
  const [tab, setTab] = useState('home')
  const [mode, setMode] = useState(() => localStorage.getItem('fam-mode') || 'family')
  const switchMode = m => { setMode(m); localStorage.setItem('fam-mode', m) }
  const [err, setErr] = useState('')

  const run = useCallback(async fn => {
    try { setErr(''); return await fn() } catch (e) {
      if (e instanceof LoginNeeded) setMe(null); else setErr(e.message)
    }
  }, [])

  useEffect(() => { run(async () => { const r = await api('/me'); applyLabels(r.labels); setNames(r.names); setMe(r.me) }) }, [run])
  useEffect(() => { if (me === null) api('/names').then(setNames).catch(() => {}) }, [me])

  if (me === undefined) return null
  if (me === null) return <Login names={names} onIn={who => run(async () => { applyLabels((await api('/me')).labels); setMe(who) })} />

  return <>
    <header><div className="bar">
      <div className="modes" role="tablist" aria-label="Mode" data-mode={mode}>
        {['family', 'work'].map(m => <button key={m} role="tab" aria-selected={mode === m} className="brand" onClick={() => switchMode(m)}>
          {m.toUpperCase()}{mode === m && <span className="rdot" />}</button>)}
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <Av who={me} names={names} />
        <button className="pill round" aria-label="Log out" onClick={() => run(async () => { await api('/logout', { method: 'POST' }); setMe(null) })}><Icon d={I.out} /></button>
      </div>
    </div></header>
    <main key={mode} className={`slide-${mode}`}>
      {err && <p className="err" role="alert">{err}</p>}
      {mode === 'work' ? <Work run={run} names={names} me={me} />
        : tab === 'home' ? <Home run={run} names={names} /> : <Edit run={run} names={names} />}
    </main>
    {mode === 'family' && <nav className="bottom">
      <button aria-current={tab === 'home' ? 'page' : undefined} onClick={() => setTab('home')}><Icon d={I.home} /><span className="cap">Home</span></button>
      <button aria-current={tab === 'edit' ? 'page' : undefined} onClick={() => setTab('edit')}><Icon d={I.edit} /><span className="cap">Add / Edit</span></button>
    </nav>}
  </>
}

// tasks for "day", plus a tick handler shared by Home
function useTasks(run, day) {
  const [tasks, setTasks] = useState([])
  const load = useCallback(() => run(async () => setTasks(await api(`/tasks?day=${day}`))), [run, day])
  useEffect(() => { load() }, [load])
  const toggle = (t, done) => {
    setTasks(ts => ts.map(x => x.id !== t.id ? x : t.kind === 'daily' ? { ...x, checked_by: done ? -1 : null } : { ...x, done_at: done ? day : null }))
    run(async () => { await api(`/tasks/${t.id}/toggle`, { method: 'POST', body: { day, done } }); load() })
  }
  return { tasks, load, toggle }
}

// ---------- Home: look and tick, nothing else ----------
function Home({ run, names }) {
  const today = ymd(new Date())
  const [day, setDay] = useState(today)
  // roll the routines over at midnight if the app stays open
  useEffect(() => { const t = setInterval(() => setDay(ymd(new Date())), 60000); return () => clearInterval(t) }, [])
  const { tasks, toggle } = useTasks(run, day)

  const daily = tasks.filter(t => t.kind === 'daily' && repeatsOn(t.repeat || 'daily', day))
  const todo = tasks.filter(t => t.kind === 'once' && !t.done_at).sort((a, b) => (a.due || '9') < (b.due || '9') ? -1 : 1)
  const doneTodo = tasks.filter(t => t.kind === 'once' && t.done_at)
  const toBuy = tasks.filter(t => t.kind === 'shop' && !t.done_at)
  // bought in the last 30 days, one chip per name, so milk can be re-added with one tap
  const bought = [...new Map(tasks.filter(t => t.kind === 'shop' && t.done_at && !toBuy.some(x => x.title.toLowerCase() === t.title.toLowerCase())).map(t => [t.title.toLowerCase(), t])).values()]
  const ticked = daily.filter(t => t.checked_by != null).length
  // shopping: "Milk x2 @JayaGrocer" is listed as "Milk x2" under JayaGrocer
  const store = t => t.title.match(/@(\S+)/)?.[1] || 'Other'
  const stores = [...new Set(toBuy.map(store))].sort()

  const Row = ({ t, done, who }) => <div className={`row${done ? ' done' : ''}`}>
    <button className="check" role="checkbox" aria-checked={done} aria-label={t.title} onClick={() => toggle(t, !done)}>{done && <Icon d={I.check} />}</button>
    <span className="grow"><span className="t">{t.title.replace(/\s*@\S+/, '')}</span>
      {(done && who >= 0 && who != null || (!done && t.due)) && <span className="sub">
        {done && who >= 0 && who != null && <span>done by {names[who]}</span>}
        {!done && t.due && <Due day={t.due} today={day} />}
      </span>}
    </span>
  </div>

  return <>
    <Calendar run={run} names={names} todos={todo.filter(t => t.due)} onTick={t => toggle(t, true)} />
    <section className="sec">
      <h2 className="cap"><span>Routines · {fmtDay(day)}</span><span className="dim">{ticked}/{daily.length}</span></h2>
      {daily.length > 0 && <div className="progress" aria-hidden="true"><div style={{ width: `${(ticked / daily.length) * 100}%` }} /></div>}
      <div className="list">
        {daily.map(t => <Row key={t.id} t={t} done={t.checked_by != null} who={t.checked_by} />)}
        {!daily.length && <p className="empty">No routines today.</p>}
      </div>
    </section>
    <section className="sec">
      <h2 className="cap"><span>To do</span><span className="dim">{todo.length} left</span></h2>
      <div className="list">
        {todo.map(t => <Row key={t.id} t={t} done={false} />)}
        {!todo.length && <p className="empty">All done.</p>}
      </div>
    </section>
    {doneTodo.length > 0 && <section className="sec">
      <h2 className="cap dim"><span>Done this week · tap to undo</span></h2>
      <div className="list">{doneTodo.map(t => <Row key={t.id} t={t} done who={t.done_by} />)}</div>
    </section>}
    <section className="sec">
      <h2 className="cap"><span>Shopping</span><span className="dim">{toBuy.length} to buy</span></h2>
      <div className="list">
        {stores.map(s => <Fragment key={s}>
          {stores.length > 1 && <span className="cap dim">{s}</span>}
          {toBuy.filter(t => store(t) === s).map(t => <Row key={t.id} t={t} done={false} />)}
        </Fragment>)}
        {!toBuy.length && <p className="empty">Nothing to buy.</p>}
      </div>
      {bought.length > 0 && <>
        <span className="cap dim">Bought recently · tap to add again</span>
        <div className="chips">{bought.map(t => <button key={t.id} className="pill" style={{color: '#62ff00', borderColor: '#aaa'}} onClick={() => toggle(t, false)}>✓ {t.title}</button>)}</div>
      </>}
    </section>
  </>
}

const Due = ({ day, today }) => <span className={day < today ? 'late' : ''}>{day < today ? 'Overdue · ' : 'Due '}{day === today ? 'today' : fmtDay(day)}</span>

function Calendar({ run, names, todos, onTick }) {
  const today = ymd(new Date())
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const [sel, setSel] = useState(today)
  const [filter, setFilter] = useState(null)
  const [events, setEvents] = useState([])
  const [upcoming, setUpcoming] = useState([])
  const [hols, setHols] = useState([])
  useEffect(() => { fetch('/holidays-my.json').then(r => r.json()).then(setHols).catch(() => {}) }, [])
  const swipe = useRef(0) // swipe the month grid left/right to change month

  // 6 weeks starting on the Monday on or before the 1st
  const days = useMemo(() => {
    const start = addDays(month, -((month.getDay() + 6) % 7))
    return Array.from({ length: 42 }, (_, i) => addDays(start, i))
  }, [month])
  const from = ymd(days[0]), to = ymd(days[41]), soonTo = ymd(addDays(new Date(), 60))

  useEffect(() => {
    run(async () => {
      const [m, u] = await Promise.all([api(`/events?from=${from}&to=${to}`), api(`/events?from=${today}&to=${soonTo}`)])
      setEvents(m); setUpcoming(u)
    })
  }, [from, to, today, soonTo, run])

  const all = [...events, ...hols.filter(h => h.day >= from && h.day <= to)]
  const shown = filter ? all.filter(e => e.category === filter) : all
  const byDay = useMemo(() => shown.reduce((a, e) => ((a[e.day] ??= []).push(e), a), {}), [shown])
  const dueBy = useMemo(() => todos.reduce((a, t) => ((a[t.due] ??= []).push(t), a), {}), [todos])
  const overdue = todos.filter(t => t.due < today)
  // selected day: its events, then to-dos due that day (today also lists overdue ones)
  const selEvents = byDay[sel] || []
  const selDue = sel === today ? [...overdue, ...(dueBy[today] || [])] : dueBy[sel] || []
  const soon = [
    ...[...upcoming, ...hols.filter(h => h.day >= today && h.day <= soonTo)].filter(e => !filter || e.category === filter).map(e => ({ ...e, type: 'event' })),
    ...(filter ? [] : todos.filter(t => t.due > today && t.due <= soonTo).map(t => ({ ...t, day: t.due, type: 'due' }))),
  ].filter(x => x.day !== sel).sort((a, b) => a.day < b.day ? -1 : a.day > b.day ? 1 : (a.time || '') < (b.time || '') ? -1 : 1).slice(0, 8)

  return <>
    <div className="month">
      <button className="pill round" aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><Icon d={I.left} /></button>
      <button onClick={() => { const d = new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); setSel(today) }}>
        <h1>{month.toLocaleDateString(undefined, { month: 'short' }).toUpperCase()} {month.getFullYear()}</h1>
      </button>
      <button className="pill round" aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><Icon d={I.right} /></button>
    </div>
    <div className="chips">
      <button className="pill cap" aria-pressed={!filter} onClick={() => setFilter(null)}>All</button>
      {Object.entries(CATS).map(([k, c]) => <button key={k} className="pill cap" aria-pressed={filter === k} onClick={() => setFilter(filter === k ? null : k)}>
        <span className="cdot" style={{ background: c.color }} />{c.label}</button>)}
    </div>
    <div className="grid" onTouchStart={e => { swipe.current = e.touches[0].clientX }}
      onTouchEnd={e => { const dx = e.changedTouches[0].clientX - swipe.current; if (Math.abs(dx) > 60) setMonth(new Date(month.getFullYear(), month.getMonth() + (dx < 0 ? 1 : -1), 1)) }}>
      {WD.map(w => <span key={w} className="wd">{w}</span>)}
      {days.map(d => {
        const k = ymd(d), evs = byDay[k] || [], due = !filter && dueBy[k]
        return <button key={k} className={`day${d.getMonth() !== month.getMonth() ? ' out' : ''}${k === today ? ' today' : ''}`}
          aria-pressed={k === sel} aria-label={`${fmtDay(k)}, ${evs.length} events${due ? `, ${due.length} due` : ''}`} onClick={() => setSel(k)}>
          <span className="n">{d.getDate()}</span>
          <span className="dots">
            {[...new Set(evs.map(e => e.category))].map(c => <span key={c} className="cdot" style={{ background: CATS[c].color }} />)}
            {due && <span className="cdot due" />}
          </span>
        </button>
      })}
    </div>
    <p className="legend dim"><span className="cdot due" /> to-do due</p>
    <section className="sec">
      <h2 className="cap"><span>{sel === today ? 'Today' : fmtDay(sel)}</span></h2>
      <div className="list">
        {selEvents.map(e => <EventRow key={e.id} e={e} names={names} />)}
        {selDue.map(t => <DueRow key={t.id} t={t} today={today} onTick={onTick} />)}
        {!selEvents.length && !selDue.length && <p className="empty">Nothing planned.</p>}
      </div>
    </section>
    {soon.length > 0 && <section className="sec">
      <h2 className="cap"><span>Coming up</span><span className="dim">60 days</span></h2>
      <div className="list">{soon.map(x => x.type === 'event'
        ? <EventRow key={'e' + x.id} e={x} names={names} showDay />
        : <DueRow key={'t' + x.id} t={x} today={today} onTick={onTick} />)}</div>
    </section>}
  </>
}

const EventRow = ({ e, names, showDay, onOpen }) => {
  const Tag = onOpen ? 'button' : 'div'
  return <Tag className="row" onClick={onOpen && (() => onOpen(e))}>
    <span className="bar-l" style={{ background: CATS[e.category].color }} />
    <span className="grow">
      <span className="t">{e.title}</span>
      <span className="sub">
        {showDay && <span>{fmtDay(e.day)}</span>}
        <span>{e.time ? fmtTime(e.time) + (e.end ? `–${fmtTime(e.end)}` : '') : 'All day'}</span>
        <span>{CATS[e.category].label}</span>
        {e.yearly ? <span>↻ yearly</span> : null}
      </span>
      {e.note && <span className="note">{e.note}</span>}
    </span>
    {e.by != null && <Av who={e.by} names={names} sm />}
  </Tag>
}

const DueRow = ({ t, today, onTick }) => <div className="row">
  <span className="bar-l due" />
  <span className="grow"><span className="t">{t.title}</span><span className="sub"><Due day={t.due} today={today} /><span>To do</span></span></span>
  <button className="check" role="checkbox" aria-checked="false" aria-label={`Done: ${t.title}`} onClick={() => onTick(t)} />
</div>

// ---------- Add / Edit ----------
const KINDS = [['event', 'Events'], ['daily', 'Routines'], ['once', 'To do'], ['shop', 'Shopping']]

function Edit({ run, names }) {
  const [kind, setKind] = useState('event')
  return <>
    <div className="seg four" role="tablist" aria-label="What to edit">
      {KINDS.map(([k, l]) => <button key={k} role="tab" aria-selected={kind === k} aria-checked={kind === k} onClick={() => setKind(k)}>{l}</button>)}
    </div>
    {kind === 'event' ? <EditEvents run={run} names={names} /> : <EditTasks key={kind} run={run} kind={kind} />}
  </>
}

function EditEvents({ run, names }) {
  const today = ymd(new Date())
  const [events, setEvents] = useState([])
  const [sheet, setSheet] = useState(null)
  const [past, setPast] = useState(false)
  const load = useCallback(() => run(async () => setEvents(await api(past
    ? `/events?from=${ymd(addDays(new Date(), -365))}&to=${ymd(addDays(new Date(), -1))}`
    : `/events?from=${today}&to=${ymd(addDays(new Date(), 730))}`))), [run, today, past])
  useEffect(() => { load() }, [load])
  const shown = past ? [...events].reverse() : events
  return <>
    <button className="pill solid big" onClick={() => setSheet({ day: today, category: 'family' })}><Icon d={I.plus} />New event</button>
    <section className="sec">
      <h2 className="cap"><span>{past ? 'Past events' : 'Upcoming'} · tap to edit</span>
        <button className="pill cap" onClick={() => setPast(!past)}>{past ? 'Upcoming' : 'Past'}</button></h2>
      <div className="list">
        {shown.map(e => <EventRow key={e.id} e={e} names={names} showDay onOpen={setSheet} />)}
        {!shown.length && <p className="empty">No events.</p>}
      </div>
    </section>
    {sheet && <EventSheet ev={sheet} run={run} onClose={() => setSheet(null)} onSaved={() => { setSheet(null); load() }} />}
  </>
}

function EditTasks({ run, kind }) {
  const today = ymd(new Date())
  const [all, setAll] = useState([]) // incl. recently done, so shopping remembers stores
  const tasks = all.filter(t => !t.done_at)
  const [sheet, setSheet] = useState(null)
  const load = useCallback(() => run(async () => setAll((await api(`/tasks?day=${today}`)).filter(t => t.kind === kind))), [run, today, kind])
  useEffect(() => { load() }, [load])
  // shopping: tap a store chip once, or let an item you bought before keep its store
  const storeOf = t => t.title.match(/@(\S+)/)?.[1]
  const plain = title => title.replace(/\s*@\S+/, '').replace(/\s+x\d+$/i, '').trim().toLowerCase()
  const stores = [...new Set(all.map(storeOf).filter(Boolean))].sort()
  const [picked, setPicked] = useState(() => localStorage.getItem('fam-store') || '')
  const store = stores.includes(picked) ? picked : ''
  const pick = s => { const v = store === s ? '' : s; setPicked(v); localStorage.setItem('fam-store', v) }
  const withStore = title => {
    if (kind !== 'shop' || title.includes('@')) return title
    const s = store || storeOf(all.find(t => storeOf(t) && plain(t.title) === plain(title)) || { title: '' })
    return s ? `${title} @${s}` : title
  }
  const add = (title, due, repeat) => run(async () => { await api('/tasks', { method: 'POST', body: { kind, title: withStore(title), due, repeat } }); load() })
  const del = t => confirm(`Delete "${t.title}"?`) && run(async () => { await api(`/tasks/${t.id}`, { method: 'DELETE' }); load() })
  const hint = { daily: 'Add routine, e.g. wash bottles', once: 'Add to-do, e.g. wash bed cover', shop: 'Add item, e.g. Milk x2 (@Store once)' }[kind]

  return <>
    <AddTask placeholder={hint} onAdd={add} withDue={kind === 'once'} withRepeat={kind === 'daily'} />
    {kind === 'shop' && stores.length > 0 && <div className="chips">
      {stores.map(s => <button key={s} className="pill" aria-pressed={store === s} onClick={() => pick(s)}>@{s}</button>)}
    </div>}
    <section className="sec">
      <h2 className="cap"><span>{tasks.length} items · tap to edit</span></h2>
      <div className="list">
        {tasks.map(t => <div key={t.id} className="row">
          <button className="grow edit-t" onClick={() => setSheet(t)}>
            <span className="t">{t.title}</span>
            {t.due && <span className="sub"><Due day={t.due} today={today} /></span>}
            {kind === 'daily' && <span className="sub">{repeatLabel(t.repeat || 'daily')}</span>}
          </button>
          <button className="x" aria-label={`Delete ${t.title}`} onClick={() => del(t)}><Icon d={I.x} /></button>
        </div>)}
        {!tasks.length && <p className="empty">Nothing here yet.</p>}
      </div>
    </section>
    {sheet && <TaskSheet t={sheet} run={run} onClose={() => setSheet(null)} onSaved={() => { setSheet(null); load() }} />}
  </>
}

function TaskSheet({ t, run, onClose, onSaved }) {
  const [title, setTitle] = useState(t.title)
  const [due, setDue] = useState(t.due || '')
  const [repeat, setRepeat] = useState(t.repeat || 'daily')
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [onClose])
  const save = e => { e.preventDefault(); run(async () => { await api(`/tasks/${t.id}`, { method: 'PUT', body: { title, due: due || null, repeat } }); onSaved() }) }
  return <div className="scrim" onClick={e => e.target === e.currentTarget && onClose()}>
    <form className="sheet" role="dialog" aria-modal="true" aria-label="Edit item" onSubmit={save}>
      <div className="bar" style={{ width: '100%' }}><span className="cap">Edit</span>
        <button type="button" className="x" aria-label="Close" onClick={onClose}><Icon d={I.x} /></button></div>
      <label><span className="cap dim">What</span><input value={title} onChange={e => setTitle(e.target.value)} maxLength={200} required autoFocus /></label>
      {t.kind === 'once' && <label><span className="cap dim">Due date (optional)</span>
        <div className="two-btn"><DateInput value={due} onChange={setDue} />
          {due && <button type="button" className="pill" onClick={() => setDue('')}>Clear</button>}</div></label>}
      {t.kind === 'daily' && <RepeatPicker value={repeat} onChange={setRepeat} />}
      <div className="acts">
        <button type="button" className="pill" onClick={onClose}>Cancel</button>
        <button className="pill solid">Save</button>
      </div>
    </form>
  </div>
}

// ---------- Work: a simple Jira-style card list per person ----------
const STATUS = [['todo', 'To do'], ['doing', 'Doing'], ['done', 'Done']]
const NEXT = { todo: 'doing', doing: 'done', done: 'todo' }

function Work({ run, names, me }) {
  const today = ymd(new Date())
  const [owner, setOwner] = useState(me)
  const [cards, setCards] = useState([])
  const [sheet, setSheet] = useState(null)
  const load = useCallback(() => run(async () => setCards(await api(`/work?owner=${owner}`))), [run, owner])
  useEffect(() => { load() }, [load])
  const save = card => run(async () => { await api(`/work/${card.id}`, { method: 'PUT', body: card }); load() })
  const move = card => { setCards(cs => cs.map(c => c.id === card.id ? { ...c, status: NEXT[c.status] } : c)); save({ ...card, status: NEXT[card.status] }) }

  return <>
    <div className="seg two-p" role="radiogroup" aria-label="Whose board">
      {names.map((n, i) => <button key={i} role="radio" aria-checked={owner === i} onClick={() => setOwner(i)}><Av who={i} names={names} sm />{n}</button>)}
    </div>
    <button className="pill solid big" onClick={() => setSheet({ owner, status: 'todo' })}><Icon d={I.plus} />New card</button>
    {['doing', 'todo', 'done'].map(st => {
      const list = cards.filter(c => c.status === st)
      return <section key={st} className="sec">
        <h2 className="cap"><span><span className={`st st-${st}`} />{STATUS.find(x => x[0] === st)[1]}</span><span className="dim">{list.length}{st === 'done' ? ' · last 14 days' : ''}</span></h2>
        <div className="list">
          {list.map(c => <div key={c.id} className={`card${st === 'done' ? ' done' : ''}`}>
            <button className="grow edit-t" onClick={() => setSheet(c)}>
              <span className="t">{c.title}</span>
              {c.note && <span className="note">{c.note.length > 120 ? c.note.slice(0, 120) + '…' : c.note}</span>}
              {c.due && st !== 'done' && <span className="sub"><Due day={c.due} today={today} /></span>}
            </button>
            <button className={`pill cap st-btn st-${st}`} aria-label={`Move "${c.title}" to ${STATUS.find(x => x[0] === NEXT[st])[1]}`} onClick={() => move(c)}>
              {st === 'done' ? 'Reopen' : st === 'todo' ? 'Start →' : 'Done ✓'}
            </button>
          </div>)}
          {!list.length && <p className="empty">{st === 'doing' ? 'Nothing in progress.' : st === 'todo' ? 'No cards.' : 'Nothing done lately.'}</p>}
        </div>
      </section>
    })}
    {sheet && <WorkSheet card={sheet} run={run} onClose={() => setSheet(null)} onSaved={() => { setSheet(null); load() }} />}
  </>
}

function WorkSheet({ card, run, onClose, onSaved }) {
  const [f, setF] = useState({ title: '', note: '', due: '', ...card, note: card.note || '', due: card.due || '' })
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [onClose])
  const save = e => { e.preventDefault(); run(async () => {
    const body = { owner: f.owner, title: f.title, note: f.note || null, status: f.status, due: f.due || null }
    await api(card.id ? `/work/${card.id}` : '/work', { method: card.id ? 'PUT' : 'POST', body }); onSaved()
  }) }
  const del = () => confirm(`Delete "${card.title}"?`) && run(async () => { await api(`/work/${card.id}`, { method: 'DELETE' }); onSaved() })
  return <div className="scrim" onClick={e => e.target === e.currentTarget && onClose()}>
    <form className="sheet" role="dialog" aria-modal="true" aria-label={card.id ? 'Edit card' : 'New card'} onSubmit={save}>
      <div className="bar" style={{ width: '100%' }}><span className="cap">{card.id ? 'Edit card' : 'New card'}</span>
        <button type="button" className="x" aria-label="Close" onClick={onClose}><Icon d={I.x} /></button></div>
      <label><span className="cap dim">Title</span><input value={f.title} onChange={e => setF({ ...f, title: e.target.value })} maxLength={200} placeholder="Prepare slides for Monday" required autoFocus /></label>
      <div className="seg" role="radiogroup" aria-label="Status">
        {STATUS.map(([k, l]) => <button type="button" key={k} role="radio" aria-checked={f.status === k} onClick={() => setF({ ...f, status: k })}><span className={`st st-${k}`} />{l}</button>)}
      </div>
      <label><span className="cap dim">Due date (optional)</span>
        <div className="two-btn"><DateInput value={f.due} onChange={v => setF({ ...f, due: v })} />
          {f.due && <button type="button" className="pill" onClick={() => setF({ ...f, due: '' })}>Clear</button>}</div></label>
      <label><span className="cap dim">Notes</span><textarea rows={4} value={f.note} onChange={e => setF({ ...f, note: e.target.value })} maxLength={4000} placeholder="Details, links, who to ask…" /></label>
      <div className="acts">
        {card.id && <button type="button" className="pill danger" onClick={del} style={{ marginRight: 'auto' }}>Delete</button>}
        <button type="button" className="pill" onClick={onClose}>Cancel</button>
        <button className="pill solid">Save</button>
      </div>
    </form>
  </div>
}

function Login({ names, onIn }) {
  const [who, setWho] = useState(+(localStorage.getItem('fam-who') ?? 0))
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async e => {
    e.preventDefault(); setBusy(true); setErr('')
    try { await api('/login', { method: 'POST', body: { user: who, password: pw } }); localStorage.setItem('fam-who', who); onIn(who) }
    catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  return <div className="login"><form onSubmit={submit}>
    <span className="brand">FAMILY<span className="rdot" /></span>
    <div>
      <span className="cap dim" id="who-l">Who's this?</span>
      <div className="pick" role="radiogroup" aria-labelledby="who-l">
        {names.map((n, i) => <button type="button" key={i} role="radio" aria-checked={who === i} onClick={() => setWho(i)}>
          <Av who={i} names={names} /><span>{n}</span></button>)}
      </div>
    </div>
    <label><span className="cap dim">Password</span>
      <input className="line" type="password" autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} autoFocus /></label>
    <p className="err" role="alert">{err}</p>
    <button className="pill solid" disabled={busy || !pw}>{busy ? '…' : 'Enter'}</button>
  </form></div>
}

function EventSheet({ ev, run, onClose, onSaved }) {
  const [f, setF] = useState({ title: '', time: '', note: '', ...ev, day: ev.first || ev.day, time: ev.time || '', end: ev.end || '', yearly: !!ev.yearly, note: ev.note || '' })
  const set = k => e => setF({ ...f, [k]: e.target.value })
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [onClose])
  const save = e => { e.preventDefault(); run(async () => {
    const body = { title: f.title, day: f.day, time: f.time || null, end: (f.time && f.end) || null, yearly: f.yearly, category: f.category, note: f.note || null }
    await api(ev.id ? `/events/${ev.id}` : '/events', { method: ev.id ? 'PUT' : 'POST', body }); onSaved()
  }) }
  const del = () => confirm(`Delete "${ev.title}"?`) && run(async () => { await api(`/events/${ev.id}`, { method: 'DELETE' }); onSaved() })

  return <div className="scrim" onClick={e => e.target === e.currentTarget && onClose()}>
    <form className="sheet" role="dialog" aria-modal="true" aria-label={ev.id ? 'Edit event' : 'New event'} onSubmit={save}>
      <div className="bar" style={{ width: '100%' }}><span className="cap">{ev.id ? 'Edit event' : 'New event'}</span>
        <button type="button" className="x" aria-label="Close" onClick={onClose}><Icon d={I.x} /></button></div>
      <label><span className="cap dim">What</span><input value={f.title} onChange={set('title')} maxLength={200} placeholder="Baby check-up, Aiman's wedding…" autoFocus required /></label>
      <div className="seg four" role="radiogroup" aria-label="Category">
        {Object.entries(CATS).filter(([k]) => k !== 'holiday').map(([k, c]) => <button type="button" key={k} role="radio" aria-checked={f.category === k} onClick={() => setF({ ...f, category: k })}>
          <span className="cdot" style={{ background: c.color }} />{c.label}</button>)}
      </div>
      <label><span className="cap dim">Date</span><DateInput value={f.day} onChange={v => setF({ ...f, day: v })} required /></label>
      <div className="two">
        <label><span className="cap dim">Start time (optional)</span><input type="time" value={f.time} onChange={set('time')} /></label>
        {f.time && <label><span className="cap dim">End time (optional)</span><input type="time" value={f.end} min={f.time} onChange={set('end')} /></label>}
      </div>
      <button type="button" className="pill" aria-pressed={f.yearly} onClick={() => setF({ ...f, yearly: !f.yearly })}>↻ Every year</button>
      <label><span className="cap dim">Note</span><textarea rows={2} value={f.note} onChange={set('note')} maxLength={2000} placeholder="Place, what to bring…" /></label>
      <div className="acts">
        {ev.id && <button type="button" className="pill danger" onClick={del} style={{ marginRight: 'auto' }}>Delete</button>}
        <button type="button" className="pill" onClick={onClose}>Cancel</button>
        <button className="pill solid">Save</button>
      </div>
    </form>
  </div>
}

// native picker, but always shown as dd/mm/yyyy (the input's own format follows the phone's region)
function DateInput({ value, onChange, ...p }) {
  return <span className="date-in">
    <input type="date" value={value} onChange={e => onChange(e.target.value)} onClick={e => e.target.showPicker?.()} {...p} />
    <span aria-hidden="true" className={value ? '' : 'dim'}>{value ? value.split('-').reverse().join('/') : 'dd/mm/yyyy'}</span>
  </span>
}

function AddTask({ placeholder, onAdd, withDue, withRepeat }) {
  const [v, setV] = useState('')
  const [due, setDue] = useState('')
  const [repeat, setRepeat] = useState('daily')
  return <form className="add-wrap" onSubmit={e => { e.preventDefault(); if (v.trim()) { onAdd(v.trim(), due || null, withRepeat ? repeat : undefined); setV(''); setDue(''); setRepeat('daily') } }}>
    <div className="add">
      <input value={v} onChange={e => setV(e.target.value)} placeholder={placeholder} maxLength={200} aria-label={placeholder} />
      <button className="pill" aria-label="Add" disabled={!v.trim()}><Icon d={I.plus} /></button>
    </div>
    {withDue && <label className="due-in"><span className="cap dim">Due date (optional)</span><DateInput value={due} onChange={setDue} /></label>}
    {withRepeat && <RepeatPicker value={repeat} onChange={setRepeat} />}
  </form>
}
