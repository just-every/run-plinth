import {PortalAccess} from './portal-access'
import type { Approval, Job, Reconciliation } from '../plinth/model'
import { api, Action, money } from './shared'
import { jobZone, scheduleInstant } from './schedule-views'
import type { JobProps } from './job'
import { JobHolds } from './holds'

const kinds: Record<string, string> = { 'cost.period.close': 'recorded a period close as owner', 'schedule.publish': 'published reviewed schedule dates', 'schedule.baseline': 'approved a schedule baseline', 'schedule.revision': 'approved a named schedule revision', 'schedule.template': 'applied an approved schedule template', 'client.contacts': 'updated authorized job contacts', quote: 'recorded the client’s quote acceptance', schedule: 'approved a trade booking', 'schedule.move': 'approved new booking dates', 'schedule.cancel': 'cancelled a trade booking', diary: 'published a daily log', variation: 'approved a change order', 'variation.pricing': 'reviewed the price of a proposed change', sov: 'approved a schedule of values', purchase_order: 'issued a purchase order', receipt: 'recorded a supplier receipt', claim: 'approved a pay app' }
function subject(a: Approval) {
  const s = a.snapshot as Record<string, any>
  if (a.kind === 'schedule.baseline' || a.kind === 'schedule.revision') return s?.name
  if (a.kind === 'sov') return `Schedule of values ${a.revision}`
  return s?.after?.description ?? s?.description ?? s?.trade ?? s?.supplier ?? s?.reference ?? (s?.revision ? `Quote ${s.revision}` : '')
}

/** Read the values as decided, including the contract at that point in time. */
function decisionDetail(a: Approval, job: Job) {
  const s = a.snapshot as { total_cents?: number; amount_cents?: number; reason?: string; reconciliation?: Reconciliation }
  if (a.kind === 'schedule.baseline' || a.kind === 'schedule.revision') return s?.reason
  if (a.kind === 'quote' && s?.total_cents !== undefined) return `Accepted quote · ${money(s.total_cents, job.currency)}`
  if (a.kind === 'variation.pricing' && s?.amount_cents !== undefined) return `Proposed amount · ${money(s.amount_cents, job.currency)}. A pricing review leaves the contract unchanged.`
  if (a.kind === 'variation' && s?.amount_cents !== undefined) return `Contract change · ${money(s.amount_cents, job.currency)}`
  if (a.kind === 'claim' && s?.reconciliation) {
    const r = s.reconciliation, amount = (value: number) => money(value, r.currency ?? job.currency)
    return `Previously billed ${amount(r.previous_cents)} · this pay app ${amount(r.current_cents)} · billed to date ${amount(r.cumulative_cents)} of ${amount(r.contract_cents)} · balance then ${amount(r.remaining_cents)}`
  }
}
/** Newest first by the time of the decision, not by when the record was stored. */
export const newest = (approvals: Approval[]) => [...approvals].sort((a, b) => Date.parse(b.approved_by.at) - Date.parse(a.approved_by.at))
export const logLine = (a: Approval) => { const carried = (a.snapshot as Record<string, any>)?.carried_over; return carried ? `Change order carried over, ${carried}` : `${a.approved_by.name} ${kinds[a.kind] ?? a.kind.replaceAll('_', ' ') + ' approved'}` }

/** The latest approvals, newest first: the job's own worklog. */
export function JobLog({ job, go, limit }: Pick<JobProps, 'job' | 'go'> & { limit: number }) {
  const rows = newest(job.approvals).slice(0, limit)
  return <section className="card job-log"><div className="card-head"><h3>Job log</h3><button className="link-button" onClick={() => go('History')}>All history</button></div>
    {rows.length === 0 ? <p className="muted">No approvals yet.</p> : <ol className="log">{rows.map(a => <li key={a.id}><time dateTime={a.approved_by.at}>{scheduleInstant(a.approved_by.at, jobZone(job))}</time><span>{logLine(a)}{subject(a) && <> · {subject(a)}</>}</span></li>)}</ol>}
  </section>
}

export function History({ job, manager, role, mutate, go, onErased }: JobProps & { onErased: () => void }) {
  return <div className="split">
    <section className="card"><div className="card-head"><h2>Approval history</h2><span className="muted">{job.approvals.length} {job.approvals.length === 1 ? 'approval' : 'approvals'}</span></div><p className="card-lead">Each approval records the prepared version, the person and the decision.</p>
      {manager && job.status === 'active' && <p>Use <button className="link-button" onClick={() => go('Schedule')}>Schedule</button> for field corrections, <button className="link-button" onClick={() => go('Changes')}>Changes</button> for proposals and <button className="link-button" onClick={() => go('Billing')}>Billing</button> for unapproved drafts. Values here reflect each decision at the time.</p>}
      {job.approvals.length === 0 && <p className="empty">No approvals yet.</p>}
      <ol className="rows">{newest(job.approvals).map(a => {
        const detail = manager && decisionDetail(a, job)
        return <li className="row" key={a.id}><div className="row-main">
          <strong>{logLine(a)}</strong>
          {subject(a) && <span className="muted">{subject(a)}</span>}
          {detail && <span>{detail}</span>}
          <span className="muted">{scheduleInstant(a.approved_by.at, jobZone(job))} · prepared by {a.prepared_by.name} · revision {a.revision}</span>
          <details><summary>Approved record</summary>
            {a.kind === 'quote' && (a.snapshot as { status?: string })?.status === 'draft' &&
              <p>The snapshot keeps the prepared quote’s draft status. This decision records acceptance of that revision.</p>}
            <pre>{JSON.stringify(a.snapshot, null, 2)}</pre>
          </details>
        </div></li>
      })}</ol>
    </section>
    {role === 'owner' && <aside className="side"><PortalAccess job={job} role={role} mutate={mutate}/><JobHolds jobId={job.id}/><section className="card danger-zone"><details><summary>Erase this job</summary><p>Permanently removes the job, photos and imported source custody. Export your records first if retention is required. Later erasure journals prevent restoring older archives.</p><Action className="danger-button" action={async () => { if (!window.confirm('Permanently erase this job and its photos?')) return; await api('/jobs/' + job.id, { expected_version: job.version }, 'DELETE'); onErased() }}>Erase job permanently</Action></details></section></aside>}
  </div>
}
