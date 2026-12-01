import type { Claim, Job, Line, Quote, Stamp } from './model'
import type { PricingSnapshot } from './pricing-model'
import type { ScheduleActual } from './schedule-baseline-model'

/** Commercial progress billing data, not a licensed AIA form or certification. */
export interface SovSource {
 kind: 'quote' | 'variation'
 id: string
 revision: number
 line_id?: string
}
export interface SovLine {
 id: string
 cost_code: string
 description: string
 scheduled_cents: number
 source: SovSource
}
export interface SovSources {
 quote: { id: string; revision: number; total_cents: number; lines: Line[]; pricing: PricingSnapshot; acceptance?: Quote['acceptance'] }
 variations: { signed_document?: Pick<import('./signed-change-model').SignedChange,'id'|'document'|'digest'|'signatures'>; id: string; revision: number; description: string; amount_cents: number; cost_code?: string; pricing: PricingSnapshot; pricing_direction: 'charge' | 'credit'; approved_by: Stamp }[]
}
export interface SovRevision {
 id: string
 revision: number
 currency: 'USD'
 prepared_by: Stamp
 approved_by: Stamp
 source_digest: string
 sources: SovSources
 lines: SovLine[]
 contract_cents: number
}
export interface SovStoredOrder {
 id: string
 received_cents: number
 allocated_cents: number
 receipts: { id: string; amount_cents: number; reference: string }[]
 returns: { id: string; amount_cents: number; reference: string }[]
}
export interface SovFieldProgress {
 id: string
 line_id: string
 sov_revision_id: string
 total_quantity: string
 completed_cents: number
 source: ScheduleActual
 source_revision: string
 reviewed_by: Stamp
}
export interface SovApplicationLine extends SovLine {
 field_progress?: SovFieldProgress
 previous_cents: number
 completed_cents: number
 stored_cents: number
 current_cents: number
 total_cents: number
 completion_percent: number
 balance_cents: number
 evidence: string
 order_ids: string[]
 stored_orders: SovStoredOrder[]
}
export interface SovApplication {
 retainage?: import('./retainage-model').RetainageSnapshot
 format: 'plinth-sov-application-v1'
 purpose: string
 currency: 'USD'
 job_id: string
 job_name: string
 prepared_by: Stamp
 sov_revision: SovRevision
 previous_claim_id?: string
 lines: SovApplicationLine[]
 scheduled_cents: number
 previous_cents: number
 completed_cents: number
 stored_cents: number
 current_cents: number
 total_cents: number
 completion_percent: number
 balance_cents: number
}
export type SovJob = Job & { sov?: SovRevision[] }
export type SovClaim = Claim & { sov?: SovApplication }

export const fieldProgressApproval = 'sov.field-progress'

export function fieldProgressReviews(job: Job): SovFieldProgress[] {
 return job.approvals.filter(approval => approval.kind === fieldProgressApproval).map(approval => approval.snapshot as SovFieldProgress)
}

export function fieldProgressCandidates(job: Job) {
 const latest = new Map((job.schedule_actuals ?? []).map(actual => [actual.task_id, actual]))
 return job.schedules.flatMap(task => {
  const actual = latest.get(task.id)
  return task.status === 'booked' && actual?.installed ? [{ task, actual, installed: actual.installed }] : []
 })
}

export function matchesFieldProgress(line: SovLine, candidate: ReturnType<typeof fieldProgressCandidates>[number], reviews: SovFieldProgress[]) {
 const { task, installed } = candidate
 return line.scheduled_cents > 0 && (!installed.cost_code || line.cost_code === installed.cost_code) &&
  reviews.every(review => (review.line_id === line.id) === (review.source.task_id === task.id))
}

export function currentFieldProgress(job: Job, revision: SovRevision): Map<string, SovFieldProgress> {
 const latest = new Map(fieldProgressReviews(job).map(review => [review.line_id, review]))
 const candidates = new Set(fieldProgressCandidates(job).map(candidate => candidate.actual.id))
 return new Map([...latest].filter(([, review]) => review.sov_revision_id === revision.id && candidates.has(review.source.id)))
}

export function needsStoredReview(prior: SovApplicationLine | undefined, review: SovFieldProgress | undefined) {
 return !!(prior && review && prior.stored_cents > 0 && review.completed_cents > prior.completed_cents)
}
