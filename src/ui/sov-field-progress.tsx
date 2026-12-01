import { useState } from 'react'
import { currentFieldProgress, fieldProgressCandidates, fieldProgressReviews, matchesFieldProgress, needsStoredReview, type SovFieldProgress, type SovRevision } from '../plinth/sov-model'
import type { JobProps } from './job'
import { cents, dateTime, Field, Form, money } from './shared'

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
 const previous = job.claims.filter(claim => claim.status !== 'draft').reduce<(typeof job.claims)[number] | undefined>((latest, claim) => !latest || claim.cumulative_cents > latest.cumulative_cents ? claim : latest, undefined)
 const storedReviews = previous?.sov?.lines.filter(line => needsStoredReview(line, current.get(line.id))) ?? []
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
  {current.size > 0 && <Form key={previous?.id} submit="Prepare field progress draft" action={async f => mutate('/claims',{
   description:f.get('description'),field_progress:true,
   stored_materials:Object.fromEntries(storedReviews.map(line => [line.id,cents(f.get(line.id),line.id)])),
  })}>
   <p>The draft applies the approved retainage terms.</p>
   {storedReviews.length > 0 && <p>Enter the value that remains stored. Include any materials moved into completed work only in the installation quantity.</p>}
   {storedReviews.map(line => <div key={line.id}><p>Previously stored {money(line.stored_cents)}</p><Field label={`Still stored in USD: ${line.description}`} name={line.id} inputMode="decimal"/></div>)}
   <Field label="Field progress pay app description" name="description"/>
  </Form>}
 </section>
}
