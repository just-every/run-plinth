import { useState } from 'react'
import { currentFieldProgress, fieldProgressCandidates, fieldProgressReviews, matchesFieldProgress, type SovFieldProgress, type SovRevision } from '../plinth/sov-model'
import type { JobProps } from './job'
import { dateTime, Field, Form, money } from './shared'

export function FieldProgressSource({ review }: { review: SovFieldProgress }) {
 const { source } = review
 return <>
  <p>{source.installed?.quantity} of {review.total_quantity} {source.installed?.unit} installed · {money(review.completed_cents)} completed to date</p>
  <p>Approved for billing by {review.reviewed_by.name} · {dateTime(review.reviewed_by.at)}</p>
  <p style={{overflowWrap:'anywhere'}}>Field source revision {review.source_revision}</p>
 </>
}

export function SovFieldProgressBilling({ job, mutate, revision }: Pick<JobProps, 'job' | 'mutate'> & { revision: SovRevision }) {
 const [lineId, setLineId] = useState(''), [actualId, setActualId] = useState('')
 const reviews = fieldProgressReviews(job), current = currentFieldProgress(job, revision)
 const candidates = fieldProgressCandidates(job)
 const options = revision.lines.flatMap(line => {
  const matches = candidates.filter(candidate => matchesFieldProgress(line, candidate, reviews))
  return matches.length ? [{ line, matches }] : []
 })
 const selected = options.find(option => option.line.id === lineId) ?? options[0]
 const candidate = selected?.matches.find(row => row.actual.id === actualId) ?? selected?.matches[0]
 return <section className="side-section" aria-label="Field progress for billing">
  <h3>Field progress for billing</h3>
  <p>Match one published schedule task to each billing line. Review the measured quantity and enter the full line quantity in the same unit. Daily logs are ineligible.</p>
  {selected && candidate ? <Form reset={false} submit="Approve installed quantity" action={async f => mutate('/sov/'+candidate.actual.id+'/approve',{
   line_id: selected.line.id, sov_revision_id: revision.id, total_quantity: f.get('total_quantity'),
  })}>
   <label>Schedule of values line<select value={selected.line.id} onChange={e => { setLineId(e.target.value); setActualId('') }}>
    {options.map(({line}) => <option key={line.id} value={line.id}>{line.cost_code} · {line.description}</option>)}
   </select></label>
   <label>Installed quantity source<select value={candidate.actual.id} onChange={e => setActualId(e.target.value)}>
    {selected.matches.map(({task, actual, installed}) => <option key={actual.id} value={actual.id}>{task.description} · {installed.quantity} {installed.unit}</option>)}
   </select></label>
   <p>{candidate.actual.evidence} · {candidate.actual.recorded_by.name} · {dateTime(candidate.actual.recorded_by.at)}</p>
   <Field key={candidate.actual.id+selected.line.id} label={`Full line quantity (${candidate.installed.unit})`} name="total_quantity" inputMode="decimal" defaultValue={current.get(selected.line.id)?.total_quantity}/>
  </Form> : <p>No matching installed quantities are available from the published schedule.</p>}
  {revision.lines.map(line => {
   const review = current.get(line.id)
   if (review) return <section className="record" key={line.id}><h4>{line.description}</h4><FieldProgressSource review={review}/></section>
   if (reviews.some(row => row.line_id === line.id)) return <p key={line.id}>{line.description} needs a fresh field review.</p>
   return null
  })}
  {current.size > 0 && <Form submit="Prepare field progress draft" action={async f => mutate('/claims',{description:f.get('description'),field_progress:true})}>
   <p>The draft carries forward prior stored-material allocations and applies the approved retainage terms.</p>
   <Field label="Field progress pay app description" name="description"/>
  </Form>}
 </section>
}
