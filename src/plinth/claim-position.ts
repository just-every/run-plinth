import { sum, type Claim, type Job } from './model'

/** The highest approved cumulative position is already reserved, even before export.
 * Drafts can overlap, including another attempt at the same milestone. */
export function claimPosition(job: Job) {
  const quote = job.quotes.find(q => q.status === 'accepted')
  if (!quote) return
  const approved = job.variations.filter(v => v.status === 'approved')
  const variation_cents = sum(approved.map(v => v.amount_cents))
  const previous = job.claims.reduce<Claim | undefined>((top, claim) =>
    claim.status !== 'draft' && claim.cumulative_cents > (top?.cumulative_cents ?? 0) ? claim : top, undefined)
  return {
    quote, approved, previous, variation_cents,
    contract_cents: sum([quote.total_cents, variation_cents]),
    previous_cents: previous?.cumulative_cents ?? 0,
  }
}

export type ClaimPosition = NonNullable<ReturnType<typeof claimPosition>>

/** The same gross amounts drive the local arithmetic and the saved reconciliation. */
export function claimAmounts({ previous_cents, contract_cents }: Pick<ClaimPosition, 'previous_cents' | 'contract_cents'>, cumulative_cents: number) {
  return { previous_cents, cumulative_cents, current_cents: cumulative_cents - previous_cents, remaining_cents: contract_cents - cumulative_cents }
}

export function claimOrders(job: Job) {
  return job.orders.filter(o => o.status !== 'draft').map(o => ({
    id: o.id, amount_cents: o.amount_cents,
    received_cents: sum([...o.receipts.map(r => r.amount_cents), ...(o.returns ?? []).map(r => -r.amount_cents)]),
  }))
}
