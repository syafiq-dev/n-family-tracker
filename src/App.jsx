import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, LoginNeeded, ymd, parseDay, addDays, CATS } from './api.js'

const Icon = ({ d }) => <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>
const I = {
  cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  tasks: 'M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2',
  plus: 'M12 5v14M5 12h14',
  left: 'M15 6l-6 6 6 6', right: 'M9 6l6 6-6 6',
  check: 'M5 12l5 5 9-10', x: 'M6 6l12 12M18 6L6 18', out: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
}
const WD = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']
const fmtTime = t => new Date(`1970-01-01T${t}`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) // phone's own 12h/24h setting
const fmtDay = s => parseDay(s).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
const Av = ({ who, names, sm }) => <span className={`av u${who}${sm ? ' sm' : ''}`} title={names[who]}>{(names[who] || '?')[0]}</span>

export default function App() {
  const [me, setMe] = useState(undefined) // undefined = loading, null = logged out
  const [names, setNames] = useState(['', ''])
  const [tab, setTab] = useState('cal')
  const [sheet, setSheet] = useState(null) // event being added/edited
  const [err, setErr] = useState('')
  const [tick, setTick] = useState(0) // bump to reload

  const run = useCallback(async fn => {
    try { setErr(''); return await fn() } catch (e) {
      if (e instanceof LoginNeeded) setMe(null); else setErr(e.message)
    }
  }, [])

  useEffect(() => { run(async () => { const r = await api('/me'); setNames(r.names); setMe(r.me) }) }, [run])
  useEffect(() => { if (me === null) api('/names').then(setNames).catch(() => {}) }, [me])

  if (me === undefined) return null
  if (me === null) return <Login names={names} onIn={who => { setMe(who); setTick(t => t + 1) }} />

  const reload = () => setTick(t => t + 1)
  return <>
    <header><div className="bar">
      <span className="brand">FAMILY<span className="rdot" /></span>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <Av who={me} names={names} />
        <button className="pill round" aria-label="Log out" onClick={() => run(async () => { await api('/logout', { method: 'POST' }); setMe(null) })}><Icon d={I.out} /></button>
      </div>
    </div></header>
    <main>
      {err && <p className="err" role="alert">{err}</p>}
      {tab === 'cal'
        ? <Calendar run={run} names={names} tick={tick} onOpen={setSheet} />
        : <Tasks run={run} names={names} tick={tick} />}
    </main>
    <nav className="bottom">
      <button aria-current={tab === 'cal' ? 'page' : undefined} onClick={() => setTab('cal')}><Icon d={I.cal} /><span className="cap">Calendar</span></button>
      <button className="plus" aria-label="Add event" onClick={() => setSheet({ day: ymd(new Date()), category: 'family' })}><Icon d={I.plus} /></button>
      <button aria-current={tab === 'tasks' ? 'page' : undefined} onClick={() => setTab('tasks')}><Icon d={I.tasks} /><span className="cap">Tasks</span></button>
    </nav>
    {sheet && <EventSheet ev={sheet} run={run} onClose={() => setSheet(null)} onSaved={() => { setSheet(null); setTab('cal'); reload() }} />}
  </>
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

function Calendar({ run, names, tick, onOpen }) {
  const today = ymd(new Date())
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const [sel, setSel] = useState(today)
  const [filter, setFilter] = useState(null)
  const [events, setEvents] = useState([])
  const [upcoming, setUpcoming] = useState([])
  const swipe = useRef(0) // swipe the month grid left/right to change month

  // 6 weeks starting on the Monday on or before the 1st
  const days = useMemo(() => {
    const start = addDays(month, -((month.getDay() + 6) % 7))
    return Array.from({ length: 42 }, (_, i) => addDays(start, i))
  }, [month])
  const from = ymd(days[0]), to = ymd(days[41])

  useEffect(() => {
    run(async () => {
      const [m, u] = await Promise.all([
        api(`/events?from=${from}&to=${to}`),
        api(`/events?from=${today}&to=${ymd(addDays(new Date(), 60))}`),
      ])
      setEvents(m); setUpcoming(u)
    })
  }, [from, to, today, tick, run])

  const shown = filter ? events.filter(e => e.category === filter) : events
  const byDay = useMemo(() => Object.groupBy ? Object.groupBy(shown, e => e.day) : shown.reduce((a, e) => ((a[e.day] ??= []).push(e), a), {}), [shown])
  const selEvents = byDay[sel] || []
  const soon = (filter ? upcoming.filter(e => e.category === filter) : upcoming).filter(e => e.day !== sel).slice(0, 8)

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
        const k = ymd(d), evs = byDay[k] || []
        return <button key={k} className={`day${d.getMonth() !== month.getMonth() ? ' out' : ''}${k === today ? ' today' : ''}`}
          aria-pressed={k === sel} aria-label={`${fmtDay(k)}, ${evs.length} events`} onClick={() => setSel(k)}>
          <span className="n">{d.getDate()}</span>
          <span className="dots">{[...new Set(evs.map(e => e.category))].map(c => <span key={c} className="cdot" style={{ background: CATS[c].color }} />)}</span>
        </button>
      })}
    </div>
    <section className="sec">
      <h2 className="cap"><span>{sel === today ? 'Today' : fmtDay(sel)}</span>
        <button className="pill cap" onClick={() => onOpen({ day: sel, category: filter || 'family' })}>+ Add</button></h2>
      <div className="list">
        {selEvents.length ? selEvents.map(e => <EventRow key={e.id} e={e} names={names} onOpen={onOpen} />) : <p className="empty">Nothing planned.</p>}
      </div>
    </section>
    {soon.length > 0 && <section className="sec">
      <h2 className="cap"><span>Coming up</span><span className="dim">60 days</span></h2>
      <div className="list">{soon.map(e => <EventRow key={e.id} e={e} names={names} onOpen={onOpen} showDay />)}</div>
    </section>}
  </>
}

const EventRow = ({ e, names, onOpen, showDay }) => <button className="row" onClick={() => onOpen(e)}>
  <span className="bar-l" style={{ background: CATS[e.category].color }} />
  <span className="grow">
    <span className="t">{e.title}</span>
    <span className="sub">
      {showDay && <span>{fmtDay(e.day)}</span>}
      <span>{e.time ? fmtTime(e.time) : 'All day'}</span>
      <span>{CATS[e.category].label}</span>
      {e.note && <span>· {e.note.length > 40 ? e.note.slice(0, 40) + '…' : e.note}</span>}
    </span>
  </span>
  <Av who={e.by} names={names} sm />
</button>

function EventSheet({ ev, run, onClose, onSaved }) {
  const [f, setF] = useState({ title: '', time: '', note: '', ...ev, time: ev.time || '', note: ev.note || '' })
  const set = k => e => setF({ ...f, [k]: e.target.value })
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [onClose])
  const save = e => { e.preventDefault(); run(async () => {
    const body = { title: f.title, day: f.day, time: f.time || null, category: f.category, note: f.note || null }
    await api(ev.id ? `/events/${ev.id}` : '/events', { method: ev.id ? 'PUT' : 'POST', body }); onSaved()
  }) }
  const del = () => confirm(`Delete "${ev.title}"?`) && run(async () => { await api(`/events/${ev.id}`, { method: 'DELETE' }); onSaved() })

  return <div className="scrim" onClick={e => e.target === e.currentTarget && onClose()}>
    <form className="sheet" role="dialog" aria-modal="true" aria-label={ev.id ? 'Edit event' : 'New event'} onSubmit={save}>
      <div className="bar" style={{ width: '100%' }}><span className="cap">{ev.id ? 'Edit event' : 'New event'}</span>
        <button type="button" className="x" aria-label="Close" onClick={onClose}><Icon d={I.x} /></button></div>
      <label><span className="cap dim">What</span><input value={f.title} onChange={set('title')} maxLength={200} placeholder="Baby check-up, Aiman's wedding…" autoFocus required /></label>
      <div className="seg" role="radiogroup" aria-label="Category">
        {Object.entries(CATS).map(([k, c]) => <button type="button" key={k} role="radio" aria-checked={f.category === k} onClick={() => setF({ ...f, category: k })}>
          <span className="cdot" style={{ background: c.color }} />{c.label}</button>)}
      </div>
      <div className="two">
        <label><span className="cap dim">Date</span><input type="date" value={f.day} onChange={set('day')} required /></label>
        <label><span className="cap dim">Time (optional)</span><input type="time" value={f.time} onChange={set('time')} /></label>
      </div>
      <label><span className="cap dim">Note</span><textarea rows={2} value={f.note} onChange={set('note')} maxLength={2000} placeholder="Place, what to bring…" /></label>
      <div className="acts">
        {ev.id && <button type="button" className="pill danger" onClick={del} style={{ marginRight: 'auto' }}>Delete</button>}
        <button type="button" className="pill" onClick={onClose}>Cancel</button>
        <button className="pill solid">Save</button>
      </div>
    </form>
  </div>
}

function Tasks({ run, names, tick }) {
  const [day, setDay] = useState(ymd(new Date()))
  const [tasks, setTasks] = useState([])
  const load = useCallback(() => run(async () => setTasks(await api(`/tasks?day=${day}`))), [run, day])
  useEffect(() => { load() }, [load, tick])
  // roll the daily list over at midnight if the app stays open
  useEffect(() => { const t = setInterval(() => setDay(ymd(new Date())), 60000); return () => clearInterval(t) }, [])

  const daily = tasks.filter(t => t.kind === 'daily')
  const once = tasks.filter(t => t.kind === 'once' && !t.done_at)
  const doneOnce = tasks.filter(t => t.kind === 'once' && t.done_at)
  const toBuy = tasks.filter(t => t.kind === 'shop' && !t.done_at)
  // bought in the last 30 days, one chip per name, so milk can be re-added with one tap
  const bought = [...new Map(tasks.filter(t => t.kind === 'shop' && t.done_at && !toBuy.some(x => x.title.toLowerCase() === t.title.toLowerCase())).map(t => [t.title.toLowerCase(), t])).values()]
  const ticked = daily.filter(t => t.checked_by != null).length

  const toggle = (t, done) => {
    setTasks(ts => ts.map(x => x.id !== t.id ? x : t.kind === 'daily' ? { ...x, checked_by: done ? -1 : null } : { ...x, done_at: done ? day : null }))
    run(async () => { await api(`/tasks/${t.id}/toggle`, { method: 'POST', body: { day, done } }); load() })
  }
  const add = kind => title => run(async () => { await api('/tasks', { method: 'POST', body: { kind, title } }); load() })
  const del = t => confirm(`Delete "${t.title}"?`) && run(async () => { await api(`/tasks/${t.id}`, { method: 'DELETE' }); load() })

  const Row = ({ t, done, who }) => <div className={`row${done ? ' done' : ''}`}>
    <button className="check" role="checkbox" aria-checked={done} aria-label={t.title} onClick={() => toggle(t, !done)}>{done && <Icon d={I.check} />}</button>
    <span className="grow"><span className="t">{t.title}</span>
      {done && who != null && who >= 0 && <span className="sub">done by {names[who]}{t.kind !== 'daily' ? ` · ${fmtDay(t.done_at)}` : ''}</span>}</span>
    <button className="x" aria-label={`Delete ${t.title}`} onClick={() => del(t)}><Icon d={I.x} /></button>
  </div>

  return <>
    <section className="sec">
      <h2 className="cap"><span>Daily · {fmtDay(day)}</span><span className="dim">{ticked}/{daily.length}</span></h2>
      {daily.length > 0 && <div className="progress" aria-hidden="true"><div style={{ width: `${(ticked / daily.length) * 100}%` }} /></div>}
      <div className="list">
        {daily.map(t => <Row key={t.id} t={t} done={t.checked_by != null} who={t.checked_by} />)}
        {!daily.length && <p className="empty">Things to do every day. Ticks reset at midnight.</p>}
      </div>
      <AddTask placeholder="Add daily task, e.g. wash bottles" onAdd={add('daily')} />
    </section>
    <section className="sec">
      <h2 className="cap"><span>Shopping</span><span className="dim">{toBuy.length} to buy</span></h2>
      <div className="list">
        {toBuy.map(t => <Row key={t.id} t={t} done={false} />)}
        {!toBuy.length && <p className="empty">Nothing to buy. Add chicken, broccoli, fresh milk…</p>}
      </div>
      <AddTask placeholder="Add to shopping list" onAdd={add('shop')} />
      {bought.length > 0 && <>
        <span className="cap dim">Bought recently · tap to add again</span>
        <div className="chips">{bought.map(t => <button key={t.id} className="pill" onClick={() => toggle(t, false)}>+ {t.title}</button>)}</div>
      </>}
    </section>
    <section className="sec">
      <h2 className="cap"><span>To do</span><span className="dim">{once.length} left</span></h2>
      <div className="list">
        {once.map(t => <Row key={t.id} t={t} done={false} />)}
        {!once.length && <p className="empty">One-time jobs, e.g. wash bed cover.</p>}
      </div>
      <AddTask placeholder="Add one-time task" onAdd={add('once')} />
    </section>
    {doneOnce.length > 0 && <section className="sec">
      <h2 className="cap dim"><span>Done this week</span></h2>
      <div className="list">{doneOnce.map(t => <Row key={t.id} t={t} done who={t.done_by} />)}</div>
    </section>}
  </>
}

function AddTask({ placeholder, onAdd }) {
  const [v, setV] = useState('')
  return <form className="add" onSubmit={e => { e.preventDefault(); if (v.trim()) { onAdd(v.trim()); setV('') } }}>
    <input value={v} onChange={e => setV(e.target.value)} placeholder={placeholder} maxLength={200} aria-label={placeholder} />
    <button className="pill" aria-label="Add" disabled={!v.trim()}><Icon d={I.plus} /></button>
  </form>
}
