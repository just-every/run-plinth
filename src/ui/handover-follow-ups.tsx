import { useEffect, useState } from 'react'
import type { CloseoutTracking } from '../plinth/agent-closeout-tracking'
import type { TodoPerson } from './todo-compose'
import { api, Field, Form, ReadState } from './shared'

type FollowUp = CloseoutTracking['follow_ups'][number]
type EvidenceRequirement = FollowUp['requirements'][number]

function ReviewEvidence({ requirement, save }: {
 requirement: EvidenceRequirement
 save: (input: Record<string, unknown>) => Promise<void>
}) {
 const [key, setKey] = useState('')
 const selected = requirement.choices.find(source => source.key === key)
 return <Form submit="Record evidence review" action={f => save({
  requirement_id: requirement.id, source_key: selected?.key, source_revision_id: selected?.revision_id, confirm: f.get('confirm') === 'on',
 })}>
  <label>Exact evidence for {requirement.title}<select name="source" required value={selected?.key ?? ''} onChange={event => setKey(event.target.value)}><option value="">Choose an evidence revision</option>{requirement.choices.map(source => <option key={source.key} value={source.key}>{source.reference}</option>)}</select></label>
  {selected?.original_path && <p><a href={selected.original_path}>Open original evidence</a></p>}
  <label><input type="checkbox" name="confirm" required key={selected && selected.key + ':' + selected.revision_id}/> I reviewed this exact evidence for the requirement.</label>
 </Form>
}

export function HandoverFollowUps({ jobId, version, zone, changed }: {
 jobId: string; version: number; zone: string; changed: () => Promise<void>
}) {
 const [tracking, setTracking] = useState<CloseoutTracking>()
 const [people, setPeople] = useState<TodoPerson[]>([])
 const [error, setError] = useState('')
 const [retry, setRetry] = useState(0)
 const path = `/jobs/${jobId}/agent-closeout`

 useEffect(() => {
  let current = true
  setError('')
  async function load() {
   const result: CloseoutTracking = await api(path + '/tracking')
   const people = result.follow_ups.some(row => row.can_assign)
    ? (await api(`/jobs/${jobId}/todos/people`)).people as TodoPerson[]
    : []
   if (current) {
    setTracking(result)
    setPeople(people.filter(person => person.assignee.kind === 'office'))
   }
  }
  load().catch(error => { if (current) setError(error.message) })
  return () => { current = false }
 }, [jobId, path, version, retry])

 async function save(row: FollowUp, action: string, input: Record<string, unknown>) {
  try {
   await api(`${path}/${row.packet_id}/${row.draft.id}/${action}`, {
    expected_version: tracking?.version, digest: row.digest, ...input,
   })
  } finally {
   await changed()
  }
 }

 return <section className="card">
  <h2>Handover follow-ups</h2>
  {error || !tracking ? <ReadState label="Opening handover follow-ups" error={error} loading={!error} retry={async () => setRetry(value => value + 1)}/>
   : tracking.follow_ups.length === 0 ? <p className="empty">No closeout follow-up proposals for this job. The project coordinator can draft one from an owner-reviewed closeout packet.</p>
   : tracking.follow_ups.map(row => <article className="record" key={row.draft.id}>
    <h3>{row.packet_title}</h3>
    <p>{row.draft.message}</p>
    <p>Proposed by {row.draft.by.name} for {row.draft.proposed_owner}{row.draft.proposed_window && ` · ${row.draft.proposed_window}`}</p>
    {row.todo ? <>
     <p role="status" className="notice">{row.closed ? 'Handover follow-up closed' : 'Handover follow-up open'}</p>
     <p><a href={`/app?job=${encodeURIComponent(jobId)}&tab=To-dos#todo-${row.todo.id}`}>Open assigned job to-do</a> · {row.todo.assignees.join(', ')}</p>
     <p>Due {new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: zone }).format(new Date(row.todo.due_at))} {zone}</p>
    </> : row.can_assign ? <Form submit="Create assigned job to-do" action={f => save(row, 'assign', { assignee_email: f.get('assignee'), due_at: f.get('due_at') })}>
     <p>The proposed message and checklist will be saved on the job to-do for job managers.</p>
     <label>Office assignee<select name="assignee" required><option value="">Choose an assignee</option>{people.map(person => <option key={person.assignee.email} value={person.assignee.email}>{person.label}</option>)}</select></label>
     <Field label={`Due date and time (${zone})`} name="due_at" type="datetime-local"/>
    </Form> : <p>Prepare and review a current closeout packet to assign a follow-up.</p>}
    <h4>Required evidence</h4>
    {row.requirements.map(requirement => <div key={requirement.id}>
     <p><strong>{requirement.title}</strong> · {requirement.reviewed_by ? `Evidence reviewed by ${requirement.reviewed_by.name}` : requirement.choices.length ? 'Evidence review due' : 'Evidence missing'}</p>
     {!!requirement.evidence.length && <ul>{requirement.evidence.map(source => <li key={source.key}>{source.original_path ? <a href={source.original_path}>{source.reference}</a> : source.reference}</li>)}</ul>}
     {row.todo && !!requirement.choices.length && <ReviewEvidence requirement={requirement} save={input => save(row, 'review-evidence', input)}/>}
    </div>)}
    {!!row.punch.length && <><h4>Repair acceptance</h4><ul>{row.punch.map(issue => <li key={issue.id}>{issue.title} · {issue.status === 'accepted' ? 'Repair accepted by builder' : `Builder repair acceptance due (${issue.status})`}</li>)}</ul><a href={`/app?job=${encodeURIComponent(jobId)}&tab=Punch`}>Open punch list</a></>}
    {!!row.service.length && <><h4>Warranty service</h4><ul>{row.service.map(item => <li key={item.id}>{item.description} · {item.status === 'closed' ? 'Case closed' : `Case closure due (${item.status})`}</li>)}</ul></>}
    <h4>Handover sign-off</h4>
    {row.handover
     ? <p><a href={'#handover-package-' + row.handover.id}>{row.handover.title}</a> · {row.handover.acknowledged ? 'Client acknowledged handover' : row.handover.completed ? 'Builder completion recorded' : 'Builder completion due'}</p>
     : <p>Builder completion due for a package with the reviewed evidence and accepted repairs.</p>}
    {!row.handover?.acknowledged && <p>Client acknowledgment due</p>}
   </article>)}
 </section>
}
