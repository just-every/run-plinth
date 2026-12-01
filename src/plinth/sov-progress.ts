import { digest } from './cost-model'
import { decimal } from './estimate-math'
import { need, recordApproval, stamp, text, type Actor, type Input, type Job } from './model'
import { fieldProgressApproval, fieldProgressCandidates, fieldProgressReviews, matchesFieldProgress, type SovFieldProgress, type SovRevision } from './sov-model'

export async function recordFieldProgress(job: Job, actor: Actor, input: Input, revision: SovRevision, priorCompleted: number) {
 const line = revision.lines.find(row => row.id === input.line_id)
 const candidate = fieldProgressCandidates(job).find(row => row.actual.id === input.actual_id)
 need(input.sov_revision_id === revision.id && candidate && line, 'Choose a current installed quantity and schedule of values line', 409, 'field_progress_source')
 const reviews = fieldProgressReviews(job)
 need(matchesFieldProgress(line, candidate, reviews), 'Choose a positive billing line with a matching cost code and a one-to-one task match', 409, 'field_progress_match')
 const total_quantity = text(input.total_quantity, 'Quantity for the full billing line', 38)
 const total = decimal(total_quantity, 'Quantity for the full billing line')
 const previous = reviews.findLast(review => review.line_id === line.id)
 if (previous?.source.id === candidate.actual.id && previous.sov_revision_id === revision.id) {
  const before = decimal(previous.total_quantity, 'Previously approved full line quantity')
  need(before.numerator * total.denominator !== total.numerator * before.denominator, 'This quantity and line total are already approved', 409, 'field_progress_reviewed')
 }
 const installed = decimal(candidate.installed.quantity, 'Installed quantity')
 const numerator = installed.numerator * total.denominator
 const denominator = installed.denominator * total.numerator
 need(numerator <= denominator, 'Installed quantity cannot exceed the full billing line quantity')
 const completed_cents = Number((2n * numerator * BigInt(line.scheduled_cents) + denominator) / (2n * denominator))
 need(completed_cents >= priorCompleted, 'Reviewed progress cannot reduce previously approved completed work', 409, 'sov_progress')
 const review: SovFieldProgress = {
  id: crypto.randomUUID(), line_id: line.id, sov_revision_id: revision.id, total_quantity, completed_cents,
  source: structuredClone(candidate.actual), source_revision: await digest(candidate.actual), reviewed_by: stamp(actor),
 }
 recordApproval(job, actor, fieldProgressApproval, { id: review.id, prepared_by: review.source.recorded_by }, review)
 return review
}
