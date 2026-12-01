import { useEffect, useState } from 'react'
import type { RecoveryEvidenceCase, RecoveryOwnerReview } from '../plinth/agent-recovery-evidence'
import type { Approval, Schedule } from '../plinth/model'
import type { JobProps } from './job'
import { jobZone, scheduleInstant } from './schedule-views'
import { Action, Badge, Field, Form, api, dateTime, money } from './shared'

const states = { open: 'Open', closed: 'Closed', reopened: 'Reopened', revoked: 'Revoked' }
type CaseOption = Pick<RecoveryEvidenceCase, 'id' | 'title' | 'criteria'>
type Publication = Approval & { snapshot: { completion_after: string; after: { tasks: Schedule[] } } }

export function ScheduleRecovery({ job, mutate, refresh }: Pick<JobProps, 'job' | 'mutate' | 'refresh'>) {
  const root = '/jobs/' + job.id + '/recovery-evidence'
  const [cases, setCases] = useState<CaseOption[]>()
  const [picked, setPicked] = useState('')
  const [error, setError] = useState('')
  const selected = cases?.find(row => row.id === picked) ?? cases?.at(-1)
  useEffect(() => {
    let active = true
    api(root + '/summaries').then(result => {
      if (active) { setCases(result.cases); setError('') }
    }).catch(cause => { if (active) setError(cause.message) })
    return () => { active = false }
  }, [root, job.version])

  return <section className="card" aria-labelledby="recovery-title">
    <h3 id="recovery-title">Recovery review</h3>
    {error && <p role="alert">{error}</p>}
    {cases?.length === 0 && <p className="empty">No recovery cases on this job.</p>}
    <OpenCase job={job} mutate={mutate} onOpen={id => setPicked(id)} />
    {selected && <>
      <label>Recovery case<select value={selected.id} onChange={event => setPicked(event.target.value)}>
        {cases?.map(row => <option key={row.id} value={row.id}>{row.title}</option>)}
      </select></label>
      <CaseReview key={selected.id} job={job} mutate={mutate} refresh={refresh} row={selected} root={root} />
    </>}
  </section>
}

function OpenCase({ job, mutate, onOpen }: Pick<JobProps, 'job' | 'mutate'> & { onOpen: (id: string) => void }) {
  const publications = (job.approvals.filter(approval => approval.kind === 'schedule.publish') as Publication[])
    .filter(({ snapshot }) => snapshot.completion_after && snapshot.after.tasks.some(task => task.status === 'booked'))
  const budgets = job.budgets?.filter(budget => budget.codes.every(code => code.cost_cents !== null)) ?? []
  const orders = job.orders.filter(order => order.status !== 'cancelled' && order.issued_by && order.lines?.length)
  const [publicationId, setPublicationId] = useState('')
  const [budgetId, setBudgetId] = useState('')
  const publication = publications.find(row => row.id === publicationId) ?? publications.at(-1)
  const budget = budgets.find(row => row.id === budgetId) ?? budgets.at(-1)
  if (!publication || !budget || !orders.length) return <p className="muted">To open a recovery case, publish the schedule, approve a budget with known costs, and issue a purchase order with line items.</p>

  const zone = jobZone(job)
  const tasks = publication.snapshot.after.tasks.filter(task => task.status === 'booked' && job.schedules.some(current => current.id === task.id))
  const minimumMargin = budget.contract_cents - budget.codes.reduce((total, code) => total + code.cost_cents!, 0)
  return <details>
    <summary>Open a recovery case</summary>
    <Form submit="Open recovery case" action={async form => {
      const criteria = {
        schedule_approval_id: publication.id, budget_id: budget.id, promised_finish: publication.snapshot.completion_after, minimum_margin_cents: minimumMargin,
        tasks: tasks.filter(task => form.has('task-' + task.id)).map(task => ({
          task_id: task.id, quantity: form.get('quantity-' + task.id), unit: form.get('unit-' + task.id), cost_code: form.get('code-' + task.id),
        })),
        order_ids: form.getAll('order'),
      }
      const path = '/jobs/' + job.id + '/recovery-evidence'
      const { digest } = await api(path + '/preview', { criteria, expected_version: job.version })
      const { record } = await mutate('/recovery-evidence', { title: form.get('title'), criteria, digest, confirm: true, share_with_agent: false })
      onOpen(record.id)
    }}>
      <Field label="Case title" name="title" maxLength={200} />
      <label>Published schedule<select value={publication.id} onChange={event => setPublicationId(event.target.value)}>
        {publications.map(row => <option key={row.id} value={row.id}>{scheduleInstant(row.snapshot.completion_after, zone)} · Published {dateTime(row.approved_by.at)}</option>)}
      </select></label>
      <label>Approved budget<select value={budget.id} onChange={event => setBudgetId(event.target.value)}>
        {budgets.map(row => <option key={row.id} value={row.id}>Revision {row.revision}</option>)}
      </select></label>
      <p>Promised margin {money(minimumMargin, job.currency)}</p>
      {tasks.map(task => <fieldset key={task.id}>
        <legend>{task.description}</legend>
        <label><input type="checkbox" name={'task-' + task.id} />Require {task.description}</label>
        <div className="fields">
          <Field label={'Required quantity for ' + task.description} name={'quantity-' + task.id} inputMode="decimal" required={false} />
          <Field label={'Unit for ' + task.description} name={'unit-' + task.id} maxLength={20} required={false} />
          <label>Cost code for {task.description}<select name={'code-' + task.id} key={budget.id}>
            {budget.codes.map(code => <option key={code.cost_code} value={code.cost_code}>{code.cost_code}</option>)}
          </select></label>
        </div>
      </fieldset>)}
      <fieldset><legend>Required deliveries</legend>
        {orders.map(order => <label key={order.id}><input type="checkbox" name="order" value={order.id} />{order.description}</label>)}
      </fieldset>
    </Form>
  </details>
}

function CaseReview({ job, mutate, refresh: refreshJob, row, root }: Pick<JobProps, 'job' | 'mutate' | 'refresh'> & { row: CaseOption; root: string }) {
  const [review, setReview] = useState<RecoveryOwnerReview>()
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const path = root + '/' + row.id + '/owner-review'
  useEffect(() => {
    let active = true
    api(path).then(result => {
      if (active) { setReview(result); setError('') }
    }).catch(cause => { if (active) { setReview(undefined); setError(cause.message) } })
    return () => { active = false }
  }, [path, job.version, refresh])

  const current = review?.version === job.version ? review : undefined
  return <article className="record" aria-label={row.title}>
    <h3>{row.title}</h3>
    <Action className="secondary" action={async () => {
      await refreshJob()
      setRefresh(value => value + 1)
    }}>Refresh evidence</Action>
    {error && <p role="alert">{error}</p>}
    {!current && !error && <p role="status">Loading recovery evidence…</p>}
    {current && <>
      <p role="status"><Badge>{states[current.status]}</Badge></p>
      {current.status === 'reopened' && <p>Evidence changed after sign-off. Review the current sources.</p>}
      <EvidenceComparison snapshot={current.snapshot} row={row} zone={jobZone(job)} />
      {!!current.risks.length && <><h4>Assigned residual risks</h4><ul>{current.risks.map(risk => <li key={JSON.stringify(risk)}>{risk.description} · Owner follow-up due {risk.due_on}</li>)}</ul></>}
      {current.can_sign_off && <Form key={current.digest} submit="Sign off and close case" action={async form => {
        try {
          await mutate('/recovery-evidence/' + row.id + '/sign-off', { digest: current.digest, confirm: form.has('confirm'), reason: form.get('reason') })
        } finally { setRefresh(value => value + 1) }
      }}>
        <Field label="Sign-off note" name="reason" maxLength={2000} />
        <label><input type="checkbox" name="confirm" required />I reviewed this evidence and confirm the promised finish and margin.</label>
      </Form>}
      {!!current.sign_offs.length && <SignOffHistory signOffs={current.sign_offs} path={root + '/' + row.id} row={row} zone={jobZone(job)} />}
    </>}
  </article>
}

type ReviewSnapshot = RecoveryOwnerReview['snapshot']

function SignOffHistory({ signOffs, path, row, zone }: { signOffs: RecoveryOwnerReview['sign_offs']; path: string; row: CaseOption; zone: string }) {
  const [viewed, setViewed] = useState<{ id: string; snapshot: ReviewSnapshot }>()
  return <details><summary>Sign-off history</summary>
    {signOffs.map(({ id, by, reason }) => <div key={id}>
      <p>{by.name} · {dateTime(by.at)} · {reason}</p>
      <Action className="secondary" action={async () => {
        const { sign_off } = await api(path + '/sign-offs/' + id)
        setViewed(sign_off)
      }}>View signed evidence</Action>
      {viewed?.id === id && <section className="record" aria-label="Signed evidence">
        <h4>Signed evidence</h4>
        <EvidenceComparison snapshot={viewed.snapshot} row={row} zone={zone} />
      </section>}
    </div>)}
  </details>
}

function EvidenceComparison({ snapshot, row, zone }: { snapshot: ReviewSnapshot; row: CaseOption; zone: string }) {
  const { source, comparison, accounting, blockers, deliveryDates } = snapshot
  const amount = (value: number | null) => value === null ? 'Unverified' : money(value, source.currency)
  return <>
    <dl className="facts">
      <div><dt>Promised finish</dt><dd>{scheduleInstant(row.criteria.promised_finish, zone)}</dd></div>
      <div><dt>Promised margin</dt><dd>{amount(row.criteria.minimum_margin_cents)}</dd></div>
      <div><dt>Posted native costs</dt><dd>{amount(comparison.posted_actual_cents)}</dd></div>
      <div><dt>Margin on posted costs</dt><dd>{amount(comparison.observed_margin_cents)}</dd></div>
      <div><dt>Current forecast margin</dt><dd>{amount(comparison.forecast_margin_cents)}</dd></div>
    </dl>
    <h4>Trade confirmations and installed work</h4>
    <ul className="rows">{source.tasks.map(({ task, required, actual }, index) => {
      const observed = comparison.tasks[index]!
      return <li className="row" key={task.id}><div className="row-main"><strong>{task.description}</strong>
        <span>Trade {observed.confirmed ? 'confirmed' : 'confirmation pending'} · Finish {observed.observed_finish ? scheduleInstant(observed.observed_finish, zone) : 'unrecorded'}</span>
        <span>Required {required.quantity} {required.unit} ({required.cost_code}) · Installed {observed.installed ? observed.installed.quantity + ' ' + observed.installed.unit + ' (' + observed.installed.cost_code + ')' : 'unrecorded'}</span>
        {actual?.evidence && <span>{actual.evidence}</span>}
      </div></li>
    })}</ul>
    <h4>Deliveries</h4>
    <ul className="rows">{source.orders.map(({ order, fulfillment }, index) => {
      const dates = deliveryDates?.[index]
      const complete = dates?.complete ?? comparison.deliveries[index]!.state === 'supported'
      return <li className="row" key={order.id}><div className="row-main">
        <strong>{order.description}</strong>
        <span>{!complete ? 'Delivery pending or incomplete' : dates?.on_time === false ? 'Delivered after the promised finish date' : 'Delivery verified'}{order.promised_on && ' · Due ' + order.promised_on}</span>
        {fulfillment.lines.map(line => <span key={line.line_id}>{order.lines?.find(ordered => ordered.id === line.line_id)?.description} · {line.received} received · {line.outstanding} outstanding</span>)}
        {order.receipts.map((receipt, receiptIndex) => <span key={receipt.id}>{dates?.receipts[receiptIndex]?.on ?? receipt.received_on ?? receipt.recorded_by.at.slice(0, 10)} · {receipt.reference}</span>)}
      </div></li>
    })}</ul>
    <h4>Native cost reconciliation</h4>
    {accounting.length ? <ul>{accounting.map(({ period, review: entry, differences }) => <li key={period}>
      {period} · {entry && !differences.length ? 'Balances match' : 'Unreconciled'}{entry && ' · ' + entry.reference}
      {!!entry?.balances.length && <ul>{entry.balances.map(balance => <li key={balance.cost_code}>{balance.cost_code} · Reviewed {amount(balance.amount_cents)}</li>)}</ul>}
      {!!differences.length && <ul>{differences.map(({ code, actual, reviewed }) => <li key={code}>{code} · Posted {amount(actual)} · Reviewed {amount(reviewed)}</li>)}</ul>}
    </li>)}</ul> : <p>No reconciliation recorded.</p>}
    {!!blockers.length && <><h4>Before sign-off</h4><ul>{blockers.map((blocker, index) => <li key={index}>{blocker}</li>)}</ul></>}
  </>
}
