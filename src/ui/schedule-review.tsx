import { useState } from 'react'
import type { Job } from '../plinth/model'
import { fulfillment } from '../plinth/purchase-order-model'
import type { SchedulePreview } from '../plinth/schedule-model'
import type { RecoveryComparison } from '../plinth/schedule-recovery'
import type { JobProps } from './job'
import { Action, cents, Field, Form, money } from './shared'
import { jobZone, scheduleInstant } from './schedule-views'

export function ScheduleReview({ preview, publish, discard, requiresRevision = false, zone }: { zone: string; preview: SchedulePreview; publish: (revision: {revision_name?: string; reason?: string}) => Promise<unknown>; discard: () => void; requiresRevision?: boolean }) {
  const [name, setName] = useState(''), [reason, setReason] = useState('')
  return <section className="card" aria-labelledby="schedule-review-title"><h3 id="schedule-review-title">Review schedule before publishing</h3>
    <p>The Gantt, calendar and list show these proposed dates. Published dates and calendar subscriptions change when you publish.</p>
    <dl className="facts"><div><dt>Current client completion</dt><dd>{scheduleInstant(preview.completion_before, zone)}</dd></div><div><dt>Proposed client completion</dt><dd>{scheduleInstant(preview.completion_after, zone)}</dd></div><div><dt>Critical path</dt><dd>{preview.critical_path.map(id => preview.tasks.find(task => task.id === id)?.description ?? id).join(' → ') || 'No active tasks'}</dd></div></dl>
    <h4>{preview.changes.length} task changes</h4>
    {!preview.changes.length && <p>No task date or status changes.</p>}
    <ol className="rows">{preview.changes.map(change => <li className="row" key={change.id}><div className="row-main"><strong>{change.description}</strong><span>Before: {change.before ? `${scheduleInstant(change.before.start, zone)} – ${scheduleInstant(change.before.end, zone)} · ${change.before.status}` : 'New task'}</span><span>After: {scheduleInstant(change.after.start, zone)} – {scheduleInstant(change.after.end, zone)} · {change.after.status}</span></div></li>)}</ol>
    {!!preview.blockers?.length && <><h4>Inspection and site holds</h4><ul role="alert">{preview.blockers.map(b => <li key={b.constraint_id + b.task_id}>{b.task} · {b.title} · {b.status} · {b.accountable}</li>)}</ul><p>Clear the requirements with human evidence before publishing affected work.</p></>}
    <h4>Trade conflicts</h4>
    {preview.conflicts.length ? <><p role="alert">Resolve these conflicts before publishing.</p><ul>{preview.conflicts.map((conflict, i) => <li key={i}>{conflict.trade} · {conflict.job_name} · {scheduleInstant(conflict.start, zone)} – {scheduleInstant(conflict.end, zone)}</li>)}</ul></> : <p>No overlapping trade bookings.</p>}
    {requiresRevision && <div><Field label="Schedule revision name" name="revision_name" value={name} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)} /><label>Schedule revision reason<textarea name="reason" required value={reason} onChange={e => setReason(e.target.value)} /></label></div>}
    <div className="button-row">{!preview.conflicts.length && !preview.blockers?.length && <Action className="primary" action={() => publish(requiresRevision ? {revision_name:name,reason} : {})}>Publish reviewed schedule</Action>}<button type="button" className="secondary" onClick={discard}>Return to editing</button></div>
  </section>
}

const recoveryName = { wait: 'Wait for delivery', pull_forward: 'Pull forward an independent trade' }
type RecoveryInputs = {
  order_id: string
  delayed_task_id: string
  pull_task_id: string
  wait_cost_cents: number
  pull_cost_cents: number
  cost_reference: string
  remaining_uncommitted_cents?: number
}
type RecoveryOption = RecoveryComparison['options'][number]
const canPublish = (option: RecoveryOption) => option.window_fits && !option.plan.conflicts.length && !option.plan.blockers.length

export function ScheduleRecoveryReview({ job, mutate }: { job: Job; mutate: JobProps['mutate'] }) {
  const [review, setReview] = useState<{ input: RecoveryInputs; comparison: RecoveryComparison }>()
  const [selected, setSelected] = useState<RecoveryOption['kind']>()
  const zone = jobZone(job)
  const orders = job.orders.filter(order => order.status === 'issued' && order.promised_on && fulfillment(order).outstanding_cents > 0)
  const started = new Set(job.schedule_actuals?.map(actual => actual.task_id))
  const tasks = job.schedules.filter(task => task.status === 'booked' && !task.milestone && !started.has(task.id))
  const option = review?.comparison.options.find(option => option.kind === selected)
  return <section className="card" aria-labelledby="schedule-recovery-title">
    <h3 id="schedule-recovery-title">Late-delivery recovery planner</h3>
    <p>Compare doing the independent work after the delivery-dependent task with moving it into the delay window.</p>
    {orders.length === 0 || tasks.length < 2 ? <p className="empty">Record a supplier promise in Purchasing and publish at least two work tasks that have yet to start.</p> :
      <div hidden={!!review}>
        <Form submit="Compare recovery options" reset={false} action={async form => {
          const remaining = form.get('remaining_cost')
          const input = {
            order_id: String(form.get('order_id')),
            delayed_task_id: String(form.get('delayed_task_id')),
            pull_task_id: String(form.get('pull_task_id')),
            wait_cost_cents: cents(form.get('wait_cost'), 'wait_cost'),
            pull_cost_cents: cents(form.get('pull_cost'), 'pull_cost'),
            cost_reference: String(form.get('cost_reference')),
            ...(remaining ? { remaining_uncommitted_cents: cents(remaining, 'remaining_cost') } : {}),
          }
          const { comparison } = await mutate('/schedule-recovery/preview', input)
          setReview({ input, comparison })
          setSelected(undefined)
        }}>
          <label>Late delivery<select name="order_id" required><option value="">Select a purchase order</option>{orders.map(order => <option key={order.id} value={order.id}>{order.supplier} · {order.description} · {order.promised_on}</option>)}</select></label>
          {([['delayed_task_id', 'Task waiting for the delivery'], ['pull_task_id', 'Independent trade task']] as const).map(([name, label]) => <label key={name}>{label}<select name={name} required><option value="">Select a booked task</option>{tasks.map(task => <option key={task.id} value={task.id}>{task.description}</option>)}</select></label>)}
          <Field label={`Added cost to wait (${job.currency ?? 'USD'})`} name="wait_cost" inputMode="decimal" />
          <Field label={`Added cost to pull forward (${job.currency ?? 'USD'})`} name="pull_cost" inputMode="decimal" />
          <Field label="Added cost estimate reference" name="cost_reference" maxLength={1000} />
          <Field label={`Remaining uncommitted cost estimate (${job.currency ?? 'USD'})`} name="remaining_cost" inputMode="decimal" required={false} />
          <p className="muted">Enter only remaining costs without a commitment. Plinth adds recorded actuals and open commitments. Leave blank to use a current approved-scope cost forecast.</p>
        </Form>
      </div>}
    {review && <>
      <p>Supplier promise {review.comparison.order.promised_on}. The plan assumes materials are ready by {scheduleInstant(review.comparison.delivery_start, zone)}.</p>
      <p>Published handover {scheduleInstant(review.comparison.options[0].plan.completion_before, zone)} · {review.comparison.forecast.kind === 'forecast' ? `Cost forecast as of ${review.comparison.forecast.as_of}` : 'Recorded costs plus your remaining estimate'}</p>
      {review.comparison.options.map(candidate => <article className="record" key={candidate.kind}>
        <h4>{recoveryName[candidate.kind]}</h4>
        <dl className="facts">
          <div><dt>Projected handover</dt><dd>{scheduleInstant(candidate.plan.completion_after, zone)}</dd></div>
          <div><dt>Added cost</dt><dd>{money(candidate.added_cost_cents, job.currency)}</dd></div>
          <div><dt>Projected margin</dt><dd>{money(candidate.projected_margin_cents, job.currency)}</dd></div>
        </dl>
        <ul>{candidate.plan.changes.filter(change => change.before?.start !== change.after.start || change.before?.end !== change.after.end).map(change => <li key={change.id}>{change.description} · {scheduleInstant(change.after.start, zone)} – {scheduleInstant(change.after.end, zone)}</li>)}</ul>
        <h5>Confirmations needed</h5>
        <ul>{candidate.confirmations.map(item => <li key={item.id}>{item.label}</li>)}</ul>
        {!candidate.window_fits && <p role="alert">The independent trade cannot move earlier and finish in this delivery window.</p>}
        {!!candidate.plan.conflicts.length && <ul role="alert">{candidate.plan.conflicts.map((conflict, index) => <li key={index}>{conflict.reason.replace('_', ' ')} · {conflict.trade} · {conflict.job_name} · {scheduleInstant(conflict.start, zone)} – {scheduleInstant(conflict.end, zone)}</li>)}</ul>}
        {!!candidate.plan.blockers.length && <ul role="alert">{candidate.plan.blockers.map(blocker => <li key={blocker.constraint_id + blocker.task_id}>{blocker.task} · {blocker.title} · {blocker.status}</li>)}</ul>}
        {canPublish(candidate) && <button type="button" className="secondary" aria-pressed={selected === candidate.kind} onClick={() => setSelected(candidate.kind)}>Select {recoveryName[candidate.kind].toLowerCase()}</button>}
      </article>)}
      {option && <div key={option.kind}>
        <h4>Confirm {recoveryName[option.kind].toLowerCase()}</h4>
        <p>Enter a reference for each actual confirmation, such as the email or call record. Publishing updates the job schedule and calendar.</p>
        <Form submit="Publish recovery schedule" action={form => mutate('/schedule-recovery/publish', {
          ...review.input, option: option.kind, digest: option.digest,
          confirmations: Object.fromEntries(option.confirmations.map(item => [item.id, form.get(item.id)])),
          ...(job.schedule_baselines?.length ? { revision_name: form.get('revision_name'), reason: form.get('reason') } : {}),
        })}>
          {option.confirmations.map(item => <Field key={item.id} label={item.label + ' reference'} name={item.id} maxLength={1000} />)}
          {!!job.schedule_baselines?.length && <>
            <Field label="Schedule revision name" name="revision_name" maxLength={200} />
            <label>Schedule revision reason<textarea name="reason" required maxLength={4000} /></label>
          </>}
        </Form>
      </div>}
      <button type="button" className="secondary" onClick={() => { setReview(undefined); setSelected(undefined) }}>Edit recovery inputs</button>
    </>}
  </section>
}
