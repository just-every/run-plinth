import type { Continuity as Workflow } from '../plinth/continuity-model'
import type { JobProps } from './job'
import { Action, Field, Form, money } from './shared'

/** The saved link follows the first matching application, even when a newer draft exists. */
function ApplicationLink({ job, workflow, go }: Pick<JobProps, 'job' | 'go'> & { workflow: Workflow }) {
 const { source, billing } = workflow
 if (!billing) return null
 return <>
  <p>{source.kind === 'quote' ? 'Original contract' : 'Contract adjustment'} · {money(billing.adjustment_cents, job.currency)}. This sets scope. Check the linked pay app for earned work.</p>
  {!billing.claim_ids.length && <p>No pay app linked yet.</p>}
  {billing.claim_ids.map(id => {
   const claim = job.claims.find(c => c.id === id)
   if (!claim) return <p key={id}>Linked pay app unavailable in this view.</p>
   const line = claim.sov?.lines.find(l => l.source.kind === 'variation' && l.source.id === source.id)
   return <p key={id}>Linked pay app · {claim.description} ({claim.status}).
    {source.kind === 'variation' && (line ? <> This change contributed {money(line.current_cents, claim.reconciliation.currency)} in that period.</> : ' No separate amount assigned to this change.')}
   </p>
  })}
  <button className="link-button" onClick={() => go('Billing')}>Review billing</button>
 </>
}

/** Uses the existing job record/forms; source drafts stay with their approved event. */
export function Continuity({ job, role, mutate, go }: JobProps) {
 if (!job.continuity?.length) return null
 return <details><summary>Sale and change follow-through · {job.continuity.filter(w => w.stage !== 'complete').length} to prepare</summary>
  <p>Each step saves one linked draft. Resume after interruption. Review and approve schedules, orders and progress separately.</p>
  {job.continuity.map(w => <article className="record" key={w.id}>
   <h3>{w.source.kind === 'quote' ? 'Accepted sale' : 'Approved change'} · revision {w.source.revision}</h3>
   {w.source.kind === 'variation' && <p>{job.variations.find(v => v.id === w.source.id)?.description}</p>}
   <p>Budget revision {w.billing?.budget.revision ?? job.budgets?.find(b => b.id === w.budget_id)?.revision ?? 'unavailable'} · {w.stage === 'complete' ? 'Draft preparation complete' : `Next: ${w.stage}`}</p>
   {w.schedule && <p>Schedule proposal: {w.schedule.calendar_day_impact === null ? 'Date impact needs review' : `${w.schedule.calendar_day_impact} calendar days`} · {w.schedule.reference}. {w.schedule.tasks.length} source tasks retained for review. <button onClick={() => go('Schedule')}>Review schedule</button></p>}
   {w.purchasing && <p>{w.purchasing.label}. <button onClick={() => go('Purchasing')}>Review purchasing</button></p>}
   <ApplicationLink job={job} workflow={w} go={go}/>
   {w.stage !== 'complete' && <Action action={() => mutate(`/continuity/${w.id}/resume`)}>Prepare next linked draft</Action>}
   {(w.notices ?? []).map(n => <p key={n.id}>{n.email}: {n.label}</p>)}
   {role === 'owner' && <details><summary>Approve an email notice</summary><p>No notice is sent by draft preparation. Choose a current person with access to this job. One attempt per event and recipient; unknown outcomes require separate reconciliation.</p><Form submit="Approve email notice" action={f => mutate(`/continuity/${w.id}/notify`, { email: f.get('email'), channel: 'email', confirm: f.get('confirm') === 'on' })}><Field label="Current job recipient email" name="email" type="email" /><label><input type="checkbox" name="confirm" required />I approve this recipient and the email channel for this event</label></Form></details>}
  </article>)}
 </details>
}
