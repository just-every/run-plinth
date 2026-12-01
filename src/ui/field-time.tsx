import { useEffect, useId, useState } from 'react'
import type { TimeRevision, TimeSheet } from '../plinth/field-time-model'
import type { JobProps } from './job'
import { Action, api, ApiError, Badge, cents, Field, FieldError, Form, money, ReadState } from './shared'

type SaveTime = (path: string, body: Record<string, unknown>) => Promise<unknown>

function ShiftForm({ codes, today, revision, save }: {
 codes: string[]; today: string; revision?: TimeRevision; save: (body: Record<string, unknown>) => Promise<unknown>
}) {
 const codeLabel = useId(), classificationLabel = useId()
 return <Form submit={revision ? 'Save correction' : 'Save shift'} action={form => {
  const minutes = Number(form.get('minutes')), break_minutes = Number(form.get('break_minutes'))
  if (break_minutes >= minutes) throw new FieldError('The unpaid break must be shorter than the shift.', 'break_minutes')
  return save({
   dated_on: form.get('dated_on'), cost_code: form.get('cost_code'), activity: form.get('activity'),
   minutes, break_minutes, classification: form.get('classification'), reason: form.get('reason'),
  })
 }}>
  <div className="fields">
   <Field label="Work date" name="dated_on" type="date" defaultValue={revision?.dated_on ?? today}/>
   <label><span id={codeLabel}>Cost code</span><select name="cost_code" aria-labelledby={codeLabel} required defaultValue={revision?.cost_code ?? ''}>
    <option value="" disabled>Choose a cost code</option>
    {revision && !codes.includes(revision.cost_code) && <option value={revision.cost_code} disabled>{revision.cost_code} (retired)</option>}
    {codes.map(code => <option key={code}>{code}</option>)}
   </select></label>
   <Field label="Shift length (minutes)" name="minutes" type="number" inputMode="numeric" min={1} max={1440} defaultValue={revision?.minutes}/>
   <Field label="Unpaid break (minutes)" name="break_minutes" type="number" inputMode="numeric" min={0} max={1439} defaultValue={revision?.break_minutes ?? 0}/>
  </div>
  <Field label="Activity" name="activity" maxLength={500} defaultValue={revision?.activity}/>
  <label><span id={classificationLabel}>Classification</span><select name="classification" aria-labelledby={classificationLabel} defaultValue={revision?.classification ?? 'regular'}>
   <option value="regular">Regular</option><option value="overtime">Overtime</option>
  </select></label>
  <Field label={revision ? 'Correction reason' : 'Entry reason'} name="reason" maxLength={1000}/>
 </Form>
}

function ReviewedRate({ employees, save }: { employees: NonNullable<TimeSheet['office']>['employees']; save: SaveTime }) {
 const employeeLabel = useId()
 return <details className="record"><summary>Set a reviewed pay rate</summary>
  <Form submit="Save reviewed rate" action={f => save('/rates', {
   employee_id: f.get('employee_id'), hour_cents: cents(f.get('hourly'), 'hourly'), burden_bps: cents(f.get('burden'), 'burden'),
   overtime_bps: cents(f.get('overtime'), 'overtime'), reference: f.get('reference'), human_reviewed: f.has('reviewed'),
  })}>
   <label><span id={employeeLabel}>Employee</span><select name="employee_id" aria-labelledby={employeeLabel} required defaultValue=""><option value="" disabled>Choose an employee</option>
    {employees.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
   </select></label>
   <div className="fields">
    <Field label="Hourly pay (USD)" name="hourly" inputMode="decimal"/>
    <Field label="Labor burden (%)" name="burden" inputMode="decimal" defaultValue="0"/>
    <Field label="Overtime rate (% of hourly pay)" name="overtime" inputMode="decimal" defaultValue="150"/>
   </div>
   <Field label="Rate evidence" name="reference" maxLength={1000}/>
   <label><input name="reviewed" type="checkbox" required/> I reviewed this rate and overtime classification.</label>
  </Form>
 </details>
}

export function FieldTime({ job, refresh, today }: Pick<JobProps, 'job' | 'refresh'> & { today: string }) {
 const [sheet, setSheet] = useState<TimeSheet>(), [error, setError] = useState(''), [retry, setRetry] = useState(0)
 const [reading, setReading] = useState(true), [denied, setDenied] = useState(false)
 const [editing, setEditing] = useState<string>()
 const path = `/jobs/${job.id}/time`
 useEffect(() => {
  let current = true
  setReading(true)
  api(path).then((result: TimeSheet) => {
   if (current) { setSheet(result); setDenied(false); setError('') }
  }).catch(cause => {
   if (!current) return
   if (cause instanceof ApiError && [401, 403, 404].includes(cause.status)) {
    setSheet(undefined)
    setDenied(cause.status === 403)
   }
   setError(cause.message)
  }).finally(() => { if (current) setReading(false) })
  return () => { current = false }
 }, [path, job.version, retry])

 const reload = () => { setReading(true); setError(''); setRetry(n => n + 1) }
 const save: SaveTime = async (suffix, body) => {
  if (!sheet || reading || error) throw new Error('Refresh job time before saving.')
  try {
   return await api(path + suffix, { ...body, expected_version: sheet.version })
  } finally {
   reload()
   void refresh().catch(() => {})
  }
 }
 if (denied) return null
 return <section aria-labelledby="field-time-heading">
  <h3 id="field-time-heading">{sheet?.office ? 'Crew time' : 'Time on this job'}</h3>
  {(reading || error) && <ReadState label="Reading time" loading={reading} error={error} retry={async () => reload()}/>}
  <fieldset aria-label="Job time entries" disabled={reading || !!error} aria-busy={reading}>
  {sheet?.can_enter && (sheet.cost_codes.length
   ? <details className="record"><summary>Enter a shift</summary><ShiftForm codes={sheet.cost_codes} today={today} save={body => save('', body)}/></details>
   : <p>Time entry needs a cost code from the accepted job budget.</p>)}
  {sheet?.office && <p><a href={'/api/plinth' + path + '/payroll.csv'}>Download payroll allocations (CSV)</a></p>}
  {sheet?.office?.can_configure_rates && sheet.office.employees.length > 0 && <ReviewedRate employees={sheet.office.employees} save={save}/>}
  {sheet && !sheet.entries.length && <p>No shifts recorded on this job.</p>}
  {sheet?.entries.map(row => {
   const revision = row.revisions.at(-1)!, approval = row.approval
   const employee = sheet.office?.employees.find(person => person.id === row.employee_id)?.name
    ?? (row.entered_by.id === row.employee_id ? row.entered_by.name : row.employee_id)
   return <article className="record" key={row.id}>
    <div className="record-head"><h4>{revision.activity}</h4><Badge>{approval ? 'Approved' : 'Awaiting approval'}</Badge></div>
    {sheet.office && <p>{employee}</p>}
    <p>{revision.dated_on} · {revision.cost_code} · {revision.classification}</p>
    <p>{revision.minutes} min shift · {revision.break_minutes} min unpaid break · {revision.minutes - revision.break_minutes} min paid</p>
    {approval && <p>Approved by {approval.by.name}</p>}
    {sheet.office && approval?.base_cents !== undefined && <p>Labor {money(approval.base_cents)} · Burden {money(approval.burden_cents)} · Total {money(approval.amount_cents)}</p>}
    <details><summary>Entry history</summary><ul>{row.revisions.map((version, index) => <li key={index}>
     {version.dated_on} · {version.cost_code} · {version.activity} · {version.classification} · {version.minutes} min shift, {version.break_minutes} min break
     <br/>{version.by.name} · {version.reason}
    </li>)}</ul></details>
    {row.can_approve && <Action action={() => save(`/${row.id}/approve`, {})}>Approve shift</Action>}
    {!approval && sheet.can_correct && sheet.cost_codes.length > 0 && (editing === row.id
     ? <>
       <ShiftForm codes={sheet.cost_codes} today={today} revision={revision} save={async body => {
        await save(`/${row.id}/correct`, body)
        setEditing(undefined)
       }}/>
       <button type="button" className="secondary" onClick={() => setEditing(undefined)}>Cancel correction</button>
      </>
     : <button type="button" className="secondary" onClick={() => setEditing(row.id)}>Correct shift</button>)}
   </article>
  })}
  </fieldset>
 </section>
}
