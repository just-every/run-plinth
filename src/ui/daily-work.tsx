import { useEffect, useState } from 'react'
import type { Schedule } from '../plinth/model'
import type { Language } from '../plinth/person-language'
import type { TodoView } from '../plinth/todo-model'
import { nextDate, wallClock } from '../plinth/time-zone'
import type { JobProps } from './job'
import { Action, api, Badge } from './shared'
import { ProgressForm, type Forecast } from './daily-progress'
import { dailyWorkCopy, spanishContactRoles } from './daily-work-copy'
import { logging } from './authority'

/** SCH-005: today's assigned work and a rolling look-ahead with the site, contacts, current sheet, prerequisites, materials due and the worker's own checklist items. */
export function DailyWork({ job, role, mutate, language }: JobProps & { language: Language }) {
 const [rows, setRows] = useState<TodoView[]>([]), [email, setEmail] = useState(''), [checklistError, setChecklistError] = useState('')
 const [forecast, setForecast] = useState<Forecast | null>(), [forecastError, setForecastError] = useState('')
 const copy = dailyWorkCopy[language]
 useEffect(() => {
  let current = true
  Promise.all([api(`/jobs/${job.id}/todos?mine=true`), api('/auth/session')]).then(([r, session]) => {
   if (current) { setRows(r.todos); setEmail(session.operator.email.toLowerCase()); setChecklistError('') }
  }).catch(e => { if (current) { setRows([]); setChecklistError(e.message || dailyWorkCopy.en.checklistError) } })
  api(`/jobs/${job.id}/forecast`).then(planned => {
   if (current) { setForecast(planned.forecast); setForecastError('') }
  }).catch(e => { if (current) { setForecast(null); setForecastError(e.message || dailyWorkCopy.en.forecastError) } })
  return () => { current = false }
 }, [job.id, job.version])
 const zone = job.time_zone ?? 'UTC'
 const dayOf = (value: string) => wallClock(Date.parse(value), zone).date
 const nowAt = Date.now(), today = wallClock(nowAt, zone).date
 const tomorrow = nextDate(today), horizon = nextDate(today, 7)
 const locale = language === 'es' ? 'es-US' : 'en-US'
 const timeFormat = new Intl.DateTimeFormat(locale, { timeZone: zone, dateStyle: 'medium', timeStyle: 'short' })
 const localTime = (value: string) => timeFormat.format(new Date(value))
 // Date-only values are calendar dates. UTC keeps a promised delivery on its recorded day.
 const calendarFormat = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', dateStyle: 'long' })
 const calendarDay = (value: string) => calendarFormat.format(new Date(value + 'T00:00:00Z'))
 const numberFormat = new Intl.NumberFormat(locale, { useGrouping: false })
 const tasks = job.schedules.filter(s => s.status === 'booked' && !s.milestone).sort((a, b) => a.start.localeCompare(b.start))
 const actualOf = (id: string) => job.schedule_actuals?.findLast(a => a.task_id === id)
 const state = (task: Schedule) => { const a = actualOf(task.id); return a?.actual_finish ? 'finished' : a ? 'started' : 'notStarted' }
 const now = tasks.filter(s => dayOf(s.start) <= today && dayOf(s.end) >= today && state(s) !== 'finished'), ahead = tasks.filter(s => dayOf(s.start) > today && dayOf(s.start) <= horizon), next = tasks.filter(s => dayOf(s.start) === tomorrow)
 const prerequisites = (task: Schedule) => [
  ...(task.predecessors ?? []).flatMap(p => {
   const s = job.schedules.find(s => s.id === p.id)
   return s ? [copy.waiting(s.description, copy.taskStatus[state(s)].toLocaleLowerCase(locale))] : []
  }),
  ...(job.schedule_constraints ?? []).filter(c => c.task_ids.includes(task.id)).map(c => `${copy.constraintKind[c.kind]}: ${c.title} (${copy.constraintStatus[c.events.at(-1)?.action ?? 'requested']})`),
 ]
 const assigned = rows.map(t => ({ ...t, items: t.items.filter(i => i.assignee.email === email && !i.completed) })).filter(t => t.items.length)
 const materials = job.materials_due ?? job.orders.filter(o => o.status === 'issued').map(o => ({ id: o.id, supplier: o.supplier, description: o.description, promised_on: o.promised_on ?? null, received: o.receipts.length > 0 }))
 const canRecord = logging(role)
 const contactRole = (role: string) => language === 'es' ? (spanishContactRoles[role] ?? role) : role
 const task = (s: Schedule, progress: boolean) => {
  const waits = prerequisites(s)
  return <article className="record" key={s.id}><div className="record-head"><h4>{s.description}</h4><Badge status={dailyWorkCopy.en.taskStatus[state(s)]}>{copy.taskStatus[state(s)]}</Badge></div><p>{s.trade} · {localTime(s.start)} – {localTime(s.end)}</p>
   {waits.length > 0 && <ul className="muted">{waits.map(p => <li key={p}>{p}</li>)}</ul>}
   {progress && canRecord && <ProgressForm task={s} actual={actualOf(s.id)} mutate={mutate} onForecast={result => { setForecast(result); setForecastError('') }} language={language} zone={zone} />}
  </article>
 }
 return <div className="split" lang={language}><section className="card"><h2>{copy.jobDay}</h2><p><time dateTime={today}>{calendarDay(today)}</time> · {zone} · {job.name} · {job.address}</p>
  {job.site_contacts && job.site_contacts.length > 0 && <><h3>{copy.contacts}</h3><ul className="rows">{job.site_contacts.map(c => <li className="row" key={c.email}><div className="row-main"><strong>{c.name}</strong><span className="muted">{contactRole(c.role)} · <a href={`mailto:${c.email}`}>{c.email}</a></span></div></li>)}</ul></>}
  <h3>{copy.checklist}</h3>{checklistError && <p role="alert">{language === 'es' ? copy.checklistError : checklistError}</p>}{email && !assigned.length && !checklistError && <p>{copy.noItems}</p>}
  {assigned.map(t => <article className="record" key={t.id}><h4><a href={`/app?job=${job.id}&tab=To-dos#todo-${t.id}`}>{t.title}</a></h4>
   {t.due_at && <p>{copy.due(localTime(t.due_at))} · {Date.parse(t.due_at) < nowAt ? copy.overdue : copy.open}</p>}
   <ul className="rows">{t.items.map(i => <li className="row" key={i.id}><div className="row-main"><span>{i.title}</span><Action className="secondary" language={language} action={() => mutate(`/todos/${t.id}/complete`, { expected_revision: t.revision, operation_id: crypto.randomUUID(), item_id: i.id })}>{copy.markDone(i.title)}</Action></div></li>)}</ul></article>)}
  <h3>{copy.work}</h3>{now.length ? now.map(s => task(s, true)) : <p>{copy.noWork}</p>}
  {forecastError && <p role="alert">{language === 'es' ? copy.forecastError : forecastError}</p>}
  {forecast && <p className="notice" role="status">{copy.forecast(forecast.completion_after ? localTime(forecast.completion_after) : copy.noFinish, forecast.completion_before && forecast.completion_before !== forecast.completion_after ? localTime(forecast.completion_before) : null)}</p>}
  <h3>{copy.tomorrow}</h3>{next.length ? next.map(s => task(s, false)) : <p>{copy.noTomorrow}</p>}
  <h3>{copy.lookAhead}</h3>{ahead.length ? ahead.map(s => task(s, false)) : <p>{copy.noUpcoming}</p>}
  <h3>{copy.materials}</h3>{materials.length ? <ul className="rows">{materials.map(m => <li className="row" key={m.id}><div className="row-main"><strong>{m.supplier}</strong><span>{m.description}</span><span className="muted">{m.received ? copy.received : m.promised_on ? copy.promised(calendarDay(m.promised_on)) : copy.noPromise}</span></div></li>)}</ul> : <p>{copy.noOrders}</p>}
 </section><aside className="card side"><h2>{copy.drawings}</h2><p><a href={`/app?job=${job.id}&tab=Plans`}>{copy.plans}</a></p><h3>{copy.originals}</h3><p>{copy.originalNotice}</p>
  {(job.takeoff ?? []).map(s => { const r = s.revisions.at(-1); return r && <p key={s.id}>{s.name} · {copy.drawingRevision(numberFormat.format(r.revision), numberFormat.format(r.page))}<br/><a href={`/api/plinth/jobs/${job.id}/takeoff-files/${r.document.id}`}>{copy.download}</a></p> })}
  {!job.takeoff?.length && <p>{copy.noDrawings}</p>}<p>{copy.holds}</p></aside></div>
}
